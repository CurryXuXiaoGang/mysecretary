import { BadGatewayException, BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { DataSource } from 'typeorm';
import { CreditService } from '../billing/credit.service';
import { todayCN } from '../common/date.util';
import { errorKind } from '../common/error.util';
import type { Language } from '../i18n/language';
import { t } from '../i18n/messages';
import type { MonthlyReview, ReviewGoals } from '../tasks/monthly-review';
import { requirePeriod, shiftPeriod, type ReviewView } from '../tasks/review-period';
import { TasksService } from '../tasks/tasks.service';
import type { User } from '../users/entities/user.entity';
import { REVIEW_ADVICE_CHAT_MODEL, writeAdvice, type AdviceInput, type AdviceModel } from './advice-prompt';
import { ReviewAdvice } from './entities/review-advice.entity';

export interface StoredAdvice {
  text: string;
  writtenAt: Date;
  /** 写完以后这一期的数字、目标或结果变了 */
  outdated: boolean;
}

/** 占上的那一行和占上的时刻。时刻用库里的文本，换成 Date 会丢掉微秒，就认不出是不是自己占的 */
type Claim = [userId: string, month: string, claimedAt: string];

type Stored = Pick<ReviewAdvice, 'body' | 'dataHash' | 'writtenAt'>;

const noCredits = () => new HttpException({ message: t('review.noCredits'), code: 'INSUFFICIENT_CREDITS' }, HttpStatus.PAYMENT_REQUIRED);
const failed = () => new BadGatewayException({ message: t('review.failed') });

const NOTHING = { week: 'review.nothingWeek', month: 'review.nothing', quarter: 'review.nothingQuarter', year: 'review.nothingYear' } as const satisfies Record<ReviewView, string>;

// 键排好序再算：代码里字段换个先后，不能当成数字变了
function digestOf({ planned, done, percent, periods, postponed, goals, goalCounts }: MonthlyReview & ReviewGoals): string {
  const sortKeys = (_key: string, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value;
  // 目标只取这几项：后来加的字段算进去，以前写好的建议就全成了按以前的数据写的
  const listed = goals.map(({ id, title, level, periodStart, periodEnd, outcome, note }) => ({ id, title, level, periodStart, periodEnd, outcome, note }));
  return createHash('sha256').update(JSON.stringify({ planned, done, percent, periods, postponed, goals: listed, goalCounts }, sortKeys)).digest('hex');
}

const toAdvice = (row: Stored, review: MonthlyReview & ReviewGoals): StoredAdvice => ({
  text: row.body,
  writtenAt: row.writtenAt,
  outdated: row.dataHash !== digestOf(review),
});

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

// 存着的那份是不是用户还没看到的。seen 是页面上那份的 writtenAt；没带、不是有效时间，都当成一份也没看过：最多是不重写，不会多扣点。
// 按毫秒比：库里到微秒，给页面的只到毫秒，直接拿库里的比，同一份永远算更晚
function isUnseen(row: Stored | null, seen: unknown): boolean {
  if (!row?.body) return false;
  const seenAt = typeof seen === 'string' && ISO_TIME.test(seen) ? Date.parse(seen) || 0 : 0;
  return row.writtenAt.getTime() > seenAt;
}

@Injectable()
export class ReviewAdviceService {
  private readonly logger = new Logger(ReviewAdviceService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly tasks: TasksService,
    private readonly credits: CreditService,
    @Inject(REVIEW_ADVICE_CHAT_MODEL) private readonly model: AdviceModel,
  ) {}

  /** 存着的建议；没写过时为空。month 是周期编号（周、月、季、年），库里和这个类里沿用原来的列名 */
  async get(user: User, month: string): Promise<{ advice: StoredAdvice | null }> {
    const row = await this.rowOf(user.id, month);
    if (!row?.body) return { advice: null };
    return { advice: toAdvice(row, await this.tasks.getMonthlyReview(user.id, month, todayCN(user.timezone))) };
  }

  /** 存着的正文，给复盘页的聊天用；没写过时为空 */
  async textOf(userId: string, month: string): Promise<string | null> {
    return (await this.rowOf(userId, month))?.body ?? null;
  }

  /** 写一份并存下来，换掉旧的。写成了才扣点；没写成时旧的还在。
   *  已经写好、用户还没看到的（没等写完就离开、断了网），直接给那一份，不再写、不再扣点 */
  async write(user: User, month: string, seen: unknown, language: Language): Promise<{ advice: StoredAdvice }> {
    const today = todayCN(user.timezone);
    const period = requirePeriod(month);
    const review = await this.tasks.getMonthlyReview(user.id, month, today);
    if (review.planned === 0 && review.goalCounts.total === 0) throw new BadRequestException({ message: t(NOTHING[period.view]) });
    const stored = await this.rowOf(user.id, month);
    if (isUnseen(stored, seen)) return { advice: toAdvice(stored, review) };
    if (!(await this.credits.hasBalance(user.id))) throw noCredits();
    const claimed = await this.claim(user.id, month);
    if (!claimed) throw new ConflictException({ message: t('review.busy') });

    const { claim, row } = claimed;
    let saved = false;
    try {
      // 两下点得很近：上面查的时候第一次还在写，占上的时候刚写完
      if (isUnseen(row, seen)) return { advice: toAdvice(row, review) };
      const previous = await this.tasks.getMonthlyReview(user.id, shiftPeriod(period, -1).key, today);
      const { text, outputTokens } = await this.ask(user.id, {
        today,
        period,
        sleep: [user.sleepStartTime, user.sleepEndTime],
        work: [user.workStartTime, user.workEndTime],
        review,
        previous,
      }, language);
      // 拖过 2 分钟的，占位可能已经是下一次的了；账号也可能刚被清掉。这份不要了，不扣点
      if (!(await this.holds(claim))) {
        this.logger.warn(`写完时占位已经不在了，没扣点 user=${user.id} month=${month}`);
        throw failed();
      }
      await this.charge(user.id, outputTokens);
      const writtenAt = await this.save(claim, text, digestOf(review));
      saved = writtenAt !== null;
      return { advice: { text, writtenAt: writtenAt ?? new Date(), outdated: false } };
    } finally {
      if (!saved) await this.release(claim);
    }
  }

  private rowOf(userId: string, month: string): Promise<ReviewAdvice | null> {
    return this.dataSource.getRepository(ReviewAdvice).findOneBy({ userId, month });
  }

  private async ask(userId: string, input: AdviceInput, language: Language) {
    try {
      return await writeAdvice(this.model, input, language);
    } catch (err) {
      this.logger.warn(`写建议失败 user=${userId} month=${input.period.key}：${errorKind(err)}`);
      throw failed();
    }
  }

  private async charge(userId: string, outputTokens: number): Promise<void> {
    try {
      await this.credits.consume(userId, outputTokens, 'review');
    } catch (err) {
      // 前面只查了余额大于 0：不到 1 点，或者写的时候被别处用掉，扣点时才知道不够
      if ((err as Error).message === 'INSUFFICIENT_CREDITS') throw noCredits();
      throw err;
    }
  }

  // 没人在写，或者上一次占了超过 2 分钟（进程中途没了）才占得上；占不上返回空。占上时带回这一行现在存着的那份。
  // FOR SHARE 和注销时改 users 的那一行互相等，所以注销以后不会再冒出一行
  private async claim(userId: string, month: string): Promise<{ claim: Claim; row: Stored } | null> {
    const [row] = await this.dataSource.query(
      `INSERT INTO review_advices (user_id, month, claimed_at)
       SELECT id, $2, now() FROM users WHERE id = $1 AND status <> 2 FOR SHARE
       ON CONFLICT (user_id, month) DO UPDATE SET claimed_at = now()
       WHERE review_advices.claimed_at IS NULL OR review_advices.claimed_at < now() - interval '2 minutes'
       RETURNING claimed_at::text AS "claimedAt", body, data_hash AS "dataHash", written_at AS "writtenAt"`,
      [userId, month],
    );
    return row ? { claim: [userId, month, row.claimedAt], row } : null;
  }

  private async holds(claim: Claim): Promise<boolean> {
    const rows = await this.dataSource.query('SELECT 1 FROM review_advices WHERE user_id = $1 AND month = $2 AND claimed_at = $3', claim);
    return rows.length > 0;
  }

  // 只更新不插入：写的时候账号被清掉，建议不会又冒出来。
  // 点已经扣了，存不上也不能抛错，写好的照样要给用户；存不上返回空
  private async save(claim: Claim, text: string, dataHash: string): Promise<Date | null> {
    const [userId, month] = claim;
    let reason = '占位已经不在了';
    try {
      const [rows] = await this.dataSource.query(
        `UPDATE review_advices SET body = $4, data_hash = $5, written_at = now(), claimed_at = NULL
         WHERE user_id = $1 AND month = $2 AND claimed_at = $3 RETURNING written_at`,
        [...claim, text, dataHash],
      );
      if (rows.length > 0) return rows[0].written_at;
    } catch (err) {
      reason = errorKind(err);
    }
    this.logger.error(`扣了点，建议没存上 user=${userId} month=${month}：${reason}`);
    return null;
  }

  // 没写成：清掉占位，旧的正文不动。这里出错只记日志，不盖掉原来的错误；2 分钟后占位自己失效
  private async release(claim: Claim): Promise<void> {
    try {
      await this.dataSource.query('UPDATE review_advices SET claimed_at = NULL WHERE user_id = $1 AND month = $2 AND claimed_at = $3', claim);
    } catch (err) {
      const [userId, month] = claim;
      this.logger.warn(`清占位失败 user=${userId} month=${month}：${errorKind(err)}`);
    }
  }
}
