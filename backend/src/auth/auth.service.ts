import { BadRequestException, ConflictException, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { User } from '../users/entities/user.entity';
import { CreditService } from '../billing/credit.service';
import { VerificationPurpose } from './entities/verification-code.entity';
import { INVALID_CODE_MESSAGE, VerificationCodeService } from './verification-code.service';
import { assertValidPassword } from './password-rules';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.util';
import { isUniqueViolation, normalizeEmail } from './email.util';
import { isSessionRevoked } from './session.util';
import { currentLanguage } from '../i18n/language-context';
import { t } from '../i18n/messages';
import { parseProfileName } from '../users/profile-name';

const MAX_FAILED_LOGINS = 5;
const LOCK_MS = 15 * 60 * 1000;

type AuthResult = { accessToken: string; refreshToken: string; user: User; isNew: boolean };

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly creditService: CreditService,
    private readonly verificationCodes: VerificationCodeService,
  ) {}

  async sendCode(rawEmail: string, purpose: VerificationPurpose): Promise<{ resendAfterSeconds: number }> {
    const email = normalizeEmail(rawEmail);
    const user = await this.userRepo.findOne({ where: { email } });

    if (purpose === 'register') {
      if (user) throw new ConflictException(t('auth.emailTaken'));
      return this.verificationCodes.issue(email, purpose);
    }

    // 重置密码：邮箱未注册 / 已注销时同样走限流并返回成功，只是不发邮件
    return this.verificationCodes.issue(email, purpose, { deliver: !!user && user.status === 1 });
  }

  async register(rawEmail: string, code: string, password: string, rawNickname: string): Promise<AuthResult> {
    const email = normalizeEmail(rawEmail);
    assertValidPassword(password);
    const nickname = parseProfileName(rawNickname);
    if (!nickname) throw new BadRequestException(t('user.nameInvalid'));
    await this.verificationCodes.verify(email, 'register', code);

    const passwordHash = await hashPassword(password);
    let user: User;
    try {
      user = await this.userRepo.save(
        this.userRepo.create({
          email,
          passwordHash,
          nickname,
          language: currentLanguage(),
        }),
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException(t('auth.emailTaken'));
      throw err;
    }
    await this.creditService.initNewUser(user.id);

    return { ...this.generateTokens(user), user, isNew: true };
  }

  async login(rawEmail: string, password: string): Promise<AuthResult> {
    const email = this.tryNormalizeEmail(rawEmail);
    const user = email ? await this.userRepo.findOne({ where: { email } }) : null;

    if (user?.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const seconds = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000);
      throw new HttpException(
        {
          statusCode: 429,
          message: t('auth.locked', { minutes: Math.ceil(seconds / 60) }),
          retryAfterSeconds: seconds,
        },
        429,
      );
    }

    const plain = String(password ?? '');
    if (!user || !user.passwordHash || user.status !== 1) {
      await burnPasswordCheck(plain);
      throw new UnauthorizedException(t('auth.loginFailed'));
    }

    if (!(await verifyPassword(plain, user.passwordHash))) {
      await this.recordLoginFailure(user.id);
      throw new UnauthorizedException(t('auth.loginFailed'));
    }

    if (user.failedLoginCount > 0 || user.lockedUntil) {
      await this.userRepo.update(user.id, { failedLoginCount: 0, lockedUntil: null });
    }
    return { ...this.generateTokens(user), user, isNew: false };
  }

  async resetPassword(rawEmail: string, code: string, newPassword: string): Promise<void> {
    const email = normalizeEmail(rawEmail);
    assertValidPassword(newPassword);
    await this.verificationCodes.verify(email, 'reset_password', code);

    const user = await this.userRepo.findOne({ where: { email } });
    if (!user || user.status !== 1) {
      throw new HttpException({ statusCode: 400, message: INVALID_CODE_MESSAGE }, 400);
    }

    await this.userRepo.update(user.id, {
      passwordHash: await hashPassword(newPassword),
      passwordUpdatedAt: new Date(),
      failedLoginCount: 0,
      lockedUntil: null,
    });
  }

  generateTokens(user: User) {
    const payload = { sub: user.id };
    const accessToken = this.jwtService.sign(payload, {
      expiresIn: this.configService.get('jwt.access_token_expires_in', '2h'),
    });
    const refreshToken = this.jwtService.sign(payload, {
      expiresIn: this.configService.get('jwt.refresh_token_expires_in', '30d'),
    });
    return { accessToken, refreshToken };
  }

  async refreshTokens(refreshToken: string) {
    try {
      const payload = this.jwtService.verify<{ sub: string; iat?: number }>(refreshToken);
      const user = await this.userRepo.findOne({ where: { id: payload.sub } });
      if (!user || isSessionRevoked(user, payload.iat)) throw new UnauthorizedException();
      return this.generateTokens(user);
    } catch {
      throw new UnauthorizedException(t('auth.refreshExpired'));
    }
  }

  private tryNormalizeEmail(raw: unknown): string | null {
    try {
      return normalizeEmail(raw);
    } catch {
      return null;
    }
  }

  // 原子加一；到第 5 次时写入锁定截止时间并把计数清零
  private async recordLoginFailure(userId: string): Promise<void> {
    await this.userRepo.query(
      `UPDATE users SET
         locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN $3::timestamptz ELSE locked_until END,
         failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END
       WHERE id = $1`,
      [userId, MAX_FAILED_LOGINS, new Date(Date.now() + LOCK_MS)],
    );
  }
}
