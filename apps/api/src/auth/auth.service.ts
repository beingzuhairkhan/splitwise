import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { Model } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from './user.schema';

export const RegisterSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(10).max(128),
});

export const LoginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly jwt: JwtService,
  ) {}

  async register(input: z.infer<typeof RegisterSchema>) {
    const parsed = RegisterSchema.parse(input);
    const email = parsed.email.toLowerCase();
    if (await this.users.exists({ email })) throw new ConflictException('Email is already registered');
    const passwordHash = await bcrypt.hash(parsed.password, 12);
    let user: User;
    try {
      user = await this.users.create({ name: parsed.name, email, passwordHash });
    } catch (error: any) {
      if (error?.code === 11000) throw new ConflictException('Email is already registered');
      throw error;
    }
    return this.issueTokens(user);
  }

  async login(input: z.infer<typeof LoginSchema>) {
    const parsed = LoginSchema.parse(input);
    const user = await this.users.findOne({ email: parsed.email.toLowerCase() }).select('+passwordHash +refreshTokenHash');
    if (!user || !(await bcrypt.compare(parsed.password, user.passwordHash))) {
      throw new UnauthorizedException('Email or password is incorrect');
    }
    return this.issueTokens(user);
  }

  async refresh(refreshToken: string) {
    let payload: { sub: string; type: string };
    try {
      payload = await this.jwt.verifyAsync(refreshToken, {
        secret: process.env.JWT_REFRESH_SECRET || 'development-refresh-secret-change-me',
      });
    } catch {
      throw new UnauthorizedException('Refresh token is invalid or expired');
    }
    if (payload.type !== 'refresh') throw new UnauthorizedException('Refresh token is invalid');

    const user = await this.users.findById(payload.sub).select('+refreshTokenHash');
    if (!user?.refreshTokenHash || !(await bcrypt.compare(refreshToken, user.refreshTokenHash))) {
      throw new UnauthorizedException('Refresh token has already been rotated or revoked');
    }
    return this.issueTokens(user, user.refreshTokenHash);
  }

  async logout(userId: string, refreshToken?: string) {
    const user = await this.users.findById(userId).select('+refreshTokenHash');
    if (user?.refreshTokenHash && (!refreshToken || await bcrypt.compare(refreshToken, user.refreshTokenHash))) {
      user.refreshTokenHash = null;
      await user.save();
    }
    return { success: true };
  }

  async profile(userId: string) {
    const user = await this.users.findById(userId).select('email name').lean();
    if (!user) throw new UnauthorizedException();
    return user;
  }

  private async issueTokens(user: User, expectedRefreshHash?: string) {
    const accessSecret = process.env.JWT_ACCESS_SECRET || 'development-access-secret-change-me';
    const refreshSecret = process.env.JWT_REFRESH_SECRET || 'development-refresh-secret-change-me';
    if (process.env.NODE_ENV === 'production' &&
      (!process.env.JWT_ACCESS_SECRET || !process.env.JWT_REFRESH_SECRET)) {
      throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be configured in production');
    }

    const accessToken = await this.jwt.signAsync(
      { sub: user.id, type: 'access' },
      { secret: accessSecret, expiresIn: '15m' },
    );
    const refreshToken = await this.jwt.signAsync(
      { sub: user.id, type: 'refresh' },
      { secret: refreshSecret, expiresIn: '30d' },
    );
    const nextHash = await bcrypt.hash(refreshToken, 12);
    const filter: Record<string, unknown> = { _id: user._id };
    if (expectedRefreshHash) filter.refreshTokenHash = expectedRefreshHash;
    const updated = await this.users.findOneAndUpdate(
      filter,
      { $set: { refreshTokenHash: nextHash } },
      { new: true },
    );
    if (!updated) throw new UnauthorizedException('Refresh token was rotated by another request');

    return {
      accessToken,
      refreshToken,
      user: { id: user.id, name: user.name, email: user.email },
    };
  }
}
