import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { appConfig } from '../config';

const MAX_TRACKED_KEYS = 10_000;

/**
 * Slows down password guessing. Failures are tracked per client address and per address + account:
 * locking an account by email alone would let anyone lock out its owner.
 *
 * Counters are in memory, so with several instances each one enforces its own limit.
 */
@Injectable()
export class LoginThrottle {
  private readonly config = appConfig().login;
  private readonly failures = new Map<string, { count: number; resetAt: number }>();

  /**
   * Counts an attempt as failed before the password is checked, so a burst of parallel guesses
   * can't get past the limit. Throws once the limit is reached.
   */
  beginAttempt(ip: string, email: string) {
    const blocked =
      this.count(this.accountKey(ip, email)) >= this.config.maxFailuresPerAccount ||
      this.count(this.addressKey(ip)) >= this.config.maxFailuresPerAddress;
    if (blocked) {
      throw new HttpException(
        { statusCode: HttpStatus.TOO_MANY_REQUESTS, message: 'Too many failed sign-in attempts. Try again later.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (this.failures.size >= MAX_TRACKED_KEYS) this.prune();
    for (const key of [this.accountKey(ip, email), this.addressKey(ip)]) {
      const entry = this.failures.get(key);
      if (entry && entry.resetAt > Date.now()) entry.count++;
      else this.failures.set(key, { count: 1, resetAt: Date.now() + this.config.windowSeconds * 1000 });
    }
  }

  /** A successful sign-in clears the account's counter and refunds its attempt for the address. */
  attemptSucceeded(ip: string, email: string) {
    this.failures.delete(this.accountKey(ip, email));
    const address = this.failures.get(this.addressKey(ip));
    if (address && --address.count <= 0) this.failures.delete(this.addressKey(ip));
  }

  private count(key: string): number {
    const entry = this.failures.get(key);
    return entry && entry.resetAt > Date.now() ? entry.count : 0;
  }

  private prune() {
    const now = Date.now();
    for (const [key, entry] of this.failures) if (entry.resetAt <= now) this.failures.delete(key);
    // Still full of live entries: drop the oldest so memory stays bounded.
    for (const key of this.failures.keys()) {
      if (this.failures.size < MAX_TRACKED_KEYS) break;
      this.failures.delete(key);
    }
  }

  private accountKey(ip: string, email: string) {
    return `account:${ip}:${email}`;
  }

  private addressKey(ip: string) {
    return `address:${ip}`;
  }
}
