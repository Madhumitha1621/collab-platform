import { BadRequestException, Injectable, Logger, OnApplicationShutdown, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { IsNull, MoreThan, Repository } from 'typeorm';
import type { AuthUser } from '../common/gql-context';
import { isUniqueViolation } from '../common/db-errors';
import { appConfig } from '../config';
import { EventsService } from '../events/events.service';
import { User } from '../users/user.entity';
import { LoginThrottle } from './login-throttle.service';
import { Session } from './session.entity';

interface TokenClaims {
  sub: string;
  sid: string;
}

const BCRYPT_ROUNDS = 10;
/** Compared against when the account doesn't exist, so response time doesn't reveal which emails do. */
const DUMMY_HASH = bcrypt.hashSync('no-such-account', BCRYPT_ROUNDS);

@Injectable()
export class AuthService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(AuthService.name);
  private sweepTimer?: NodeJS.Timeout;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    private readonly jwt: JwtService,
    private readonly events: EventsService,
    private readonly throttle: LoginThrottle,
  ) {}

  onModuleInit() {
    this.sweepTimer = setInterval(() => {
      this.sweepSessions().catch((err) => this.logger.error(`session sweep failed: ${err.message}`));
    }, appConfig().sessionSweepSeconds * 1000);
    this.sweepTimer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.sweepTimer);
  }

  async register(name: string, email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    const taken = () => new BadRequestException('An account with this email already exists');
    if (await this.users.exist({ where: { email: normalized } })) throw taken();
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await this.users.save(this.users.create({ name: name.trim(), email: normalized, passwordHash })).catch((err) => {
      // Another sign-up with the same address finished while this one was hashing.
      throw isUniqueViolation(err) ? taken() : err;
    });
    return { user, token: await this.issueToken(user) };
  }

  async login(email: string, password: string, ip: string) {
    const normalized = email.trim().toLowerCase();
    this.throttle.beginAttempt(ip, normalized);
    const user = await this.users.findOne({ where: { email: normalized } });
    const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !passwordMatches) throw new UnauthorizedException('Invalid email or password');
    this.throttle.attemptSucceeded(ip, normalized);
    return { user, token: await this.issueToken(user) };
  }

  async logout(sessionId: string) {
    await this.sessions.update({ id: sessionId }, { revokedAt: new Date() });
    this.events.emitAccess({ type: 'session-revoked', sessionId });
  }

  /** For long-lived connections, which authenticate once but must stop when the session ends. */
  isSessionActive(sessionId: string): Promise<boolean> {
    return this.sessions.exist({ where: { id: sessionId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) } });
  }

  /**
   * Deletes ended sessions. Expired ones also close their open collaboration connections, which
   * otherwise outlive the token they were opened with.
   */
  async sweepSessions(): Promise<void> {
    const [removed]: [Array<{ id: string; revoked_at: Date | null }>, number] = await this.sessions.query(
      'DELETE FROM sessions WHERE expires_at <= now() OR revoked_at IS NOT NULL RETURNING id, revoked_at',
    );
    for (const { id, revoked_at } of removed) {
      if (!revoked_at) this.events.emitAccess({ type: 'session-revoked', sessionId: id });
    }
  }

  /** Validates a bearer token for GraphQL, subscriptions and collaboration connections alike. */
  async validateToken(token: string | undefined | null): Promise<AuthUser> {
    if (!token) throw new UnauthorizedException('Missing credentials');
    let claims: TokenClaims;
    try {
      claims = await this.jwt.verifyAsync<TokenClaims>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    const session = await this.sessions.findOne({
      where: { id: claims.sid, userId: claims.sub, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
    });
    if (!session) throw new UnauthorizedException('Session expired or revoked');
    const user = await this.users.findOne({ where: { id: claims.sub } });
    if (!user) throw new UnauthorizedException('Unknown user');
    return { id: user.id, name: user.name, email: user.email, sessionId: session.id };
  }

  private async issueToken(user: User): Promise<string> {
    const ttl = appConfig().jwtExpiresInSeconds;
    const session = await this.sessions.save(
      this.sessions.create({ userId: user.id, expiresAt: new Date(Date.now() + ttl * 1000) }),
    );
    this.logger.log(`session created user=${user.id} session=${session.id}`);
    return this.jwt.signAsync({ sub: user.id, sid: session.id } satisfies TokenClaims, { expiresIn: ttl });
  }
}
