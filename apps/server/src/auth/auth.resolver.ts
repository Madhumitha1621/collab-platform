import { UseGuards } from '@nestjs/common';
import { Args, Context, Field, InputType, Mutation, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import type { AuthUser, GqlContext } from '../common/gql-context';
import { Trim } from '../common/trim';
import { User } from '../users/user.entity';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { GqlAuthGuard } from './gql-auth.guard';

@InputType()
export class RegisterInput {
  @Field()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @Field()
  @Trim()
  @IsEmail()
  @MaxLength(320)
  email: string;

  @Field()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;
}

@InputType()
export class LoginInput {
  @Field()
  @Trim()
  @IsEmail()
  email: string;

  @Field()
  @IsString()
  @MaxLength(128)
  password: string;
}

@ObjectType()
export class AuthPayload {
  @Field()
  token: string;

  @Field(() => User)
  user: User;
}

@ObjectType()
export class Me {
  @Field()
  id: string;

  @Field()
  name: string;

  @Field()
  email: string;
}

@Resolver()
export class AuthResolver {
  constructor(private readonly auth: AuthService) {}

  @Mutation(() => AuthPayload)
  register(@Args('input') input: RegisterInput) {
    return this.auth.register(input.name, input.email, input.password);
  }

  @Mutation(() => AuthPayload)
  login(@Args('input') input: LoginInput, @Context() context: GqlContext) {
    return this.auth.login(input.email, input.password, context.req?.ip ?? 'unknown');
  }

  @Mutation(() => Boolean)
  @UseGuards(GqlAuthGuard)
  async logout(@CurrentUser() user: AuthUser) {
    await this.auth.logout(user.sessionId);
    return true;
  }

  @Query(() => Me)
  @UseGuards(GqlAuthGuard)
  me(@CurrentUser() user: AuthUser): Me {
    return { id: user.id, name: user.name, email: user.email };
  }
}
