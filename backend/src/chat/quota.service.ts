import { Injectable, HttpException, HttpStatus, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CreditService } from '../billing/credit.service';
import { currentHourCN } from '../common/date.util';
import { t } from '../i18n/messages';

@Injectable()
export class QuotaService {
  constructor(
    private readonly creditService: CreditService,
    private readonly configService: ConfigService,
  ) {}

  async preCheck(userId: string, tz = 'Asia/Shanghai'): Promise<void> {
    const hour = currentHourCN(tz);
    const windowStart = this.configService.get<number>('batch_compute.window_start_hour', 2);
    const windowEnd = this.configService.get<number>('batch_compute.window_end_hour', 5);
    if (hour >= windowStart && hour < windowEnd) {
      throw new ForbiddenException(t('chat.planningInProgress'));
    }

    const has = await this.creditService.hasBalance(userId);
    if (!has) {
      throw new HttpException({ message: 'INSUFFICIENT_CREDITS', code: 'INSUFFICIENT_CREDITS' }, HttpStatus.PAYMENT_REQUIRED);
    }
  }

  async consumeAfterReply(userId: string, outputTokens: number): Promise<void> {
    if (outputTokens <= 0) return;
    await this.creditService.consume(userId, outputTokens, 'chat');
  }
}
