import { BadRequestException, HttpException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { IsNull, LessThan, Repository } from 'typeorm';
import { EmailSender } from '../email/email-sender';
import { VerificationCode, VerificationPurpose } from './entities/verification-code.entity';

const CODE_TTL_MS = 10 * 60 * 1000;
const COOLDOWN_MS = 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const HOURLY_LIMIT = 5;
const MAX_ATTEMPTS = 5;
const RETENTION_MS = 24 * HOUR_MS;

export const INVALID_CODE_MESSAGE = '验证码错误或已过期';

const PURPOSE_TEXT: Record<VerificationPurpose, string> = {
  register: '注册「我的秘书」账号',
  reset_password: '重置「我的秘书」账号密码',
};

@Injectable()
export class VerificationCodeService {
  private readonly logger = new Logger(VerificationCodeService.name);

  constructor(
    @InjectRepository(VerificationCode)
    private readonly repo: Repository<VerificationCode>,
    private readonly emailSender: EmailSender,
    private readonly config: ConfigService,
  ) {}

  // deliver=false：走完全相同的冷却 / 次数检查并落库，但不发邮件。用于重置密码时邮箱未注册的情况，
  // 让"请求过于频繁"的响应不泄露该邮箱是否存在。
  async issue(
    email: string,
    purpose: VerificationPurpose,
    options: { deliver?: boolean } = {},
  ): Promise<{ resendAfterSeconds: number }> {
    const deliver = options.deliver ?? true;
    const now = new Date();
    const recent = await this.repo.find({
      where: { email, purpose },
      order: { createdAt: 'DESC' },
      take: HOURLY_LIMIT,
    });

    if (recent[0]) {
      const waitMs = recent[0].createdAt.getTime() + COOLDOWN_MS - now.getTime();
      if (waitMs > 0) {
        const seconds = Math.ceil(waitMs / 1000);
        throw this.tooManyRequests(`发送太频繁，请 ${seconds} 秒后再试`, seconds);
      }
    }
    if (recent.length >= HOURLY_LIMIT) {
      const oldest = recent[HOURLY_LIMIT - 1];
      const waitMs = oldest.createdAt.getTime() + HOUR_MS - now.getTime();
      if (waitMs > 0) {
        throw this.tooManyRequests('该邮箱发送验证码次数过多，请稍后再试', Math.ceil(waitMs / 1000));
      }
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');

    // 先发邮件，成功后再落库：发送失败既不占用冷却和次数，也不会让上一条验证码失效
    if (deliver) {
      try {
        await this.emailSender.send({
          to: email,
          subject: '【我的秘书】验证码',
          text: `您正在${PURPOSE_TEXT[purpose]}，验证码是 ${code}，10 分钟内有效。\n如非本人操作，请忽略这封邮件。`,
        });
      } catch (err) {
        this.logger.error(`验证码邮件发送失败 to=${email}: ${(err as Error).message}`);
        throw new ServiceUnavailableException('邮件发送失败，请稍后重试');
      }
    }

    await this.repo.manager.transaction(async (manager) => {
      await manager.update(VerificationCode, { email, purpose, consumedAt: IsNull() }, { consumedAt: now });
      await manager.insert(VerificationCode, {
        email,
        purpose,
        codeHash: this.hash(email, purpose, code),
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
        createdAt: now,
      });
    });

    return { resendAfterSeconds: COOLDOWN_MS / 1000 };
  }

  // 校验并消耗验证码；任何失败都抛同一条提示，不区分原因
  async verify(email: string, purpose: VerificationPurpose, code: string): Promise<void> {
    const now = new Date();
    const row = await this.repo.findOne({ where: { email, purpose }, order: { createdAt: 'DESC' } });
    if (!row) throw this.invalid();

    // 先原子地占用一次尝试机会，再比对：并发猜测也最多只会比对 MAX_ATTEMPTS 次
    const claim = await this.repo
      .createQueryBuilder()
      .update(VerificationCode)
      .set({ attempts: () => 'attempts + 1' })
      .where('id = :id AND consumed_at IS NULL AND expires_at > :now AND attempts < :max', {
        id: row.id,
        now,
        max: MAX_ATTEMPTS,
      })
      .execute();
    if (!claim.affected) throw this.invalid();

    if (!this.matches(row.codeHash, this.hash(email, purpose, String(code ?? '')))) throw this.invalid();

    const consumed = await this.repo.update({ id: row.id, consumedAt: IsNull() }, { consumedAt: now });
    if (!consumed.affected) throw this.invalid();
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async purgeOld(now: Date = new Date()): Promise<number> {
    const result = await this.repo.delete({ createdAt: LessThan(new Date(now.getTime() - RETENTION_MS)) });
    return result.affected ?? 0;
  }

  private hash(email: string, purpose: VerificationPurpose, code: string): string {
    const secret = this.config.get<string>('jwt.secret', 'default-secret');
    return createHmac('sha256', secret).update(`${email}:${purpose}:${code}`).digest('hex');
  }

  private matches(expectedHex: string, actualHex: string): boolean {
    const a = Buffer.from(expectedHex);
    const b = Buffer.from(actualHex);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private invalid(): BadRequestException {
    return new BadRequestException(INVALID_CODE_MESSAGE);
  }

  private tooManyRequests(message: string, retryAfterSeconds: number): HttpException {
    return new HttpException({ statusCode: 429, message, retryAfterSeconds }, 429);
  }
}
