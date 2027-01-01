import { BadGatewayException, BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { CreditService } from '../billing/credit.service';
import { errorKind } from '../common/error.util';
import type { Language } from '../i18n/language';
import { t } from '../i18n/messages';
import type { AdviceModel } from '../review-advice/advice-prompt';
import { Task } from '../tasks/entities/task.entity';
import { GOAL_LEVELS } from '../tasks/goal-levels';
import { parentsOf } from '../tasks/goal-links';
import { requirePeriod, type Period } from '../tasks/review-period';
import { taskNotFound } from '../tasks/task-errors';
import { TasksService } from '../tasks/tasks.service';
import type { User } from '../users/entities/user.entity';
import { customMajorsOf, entriesOf, growthsOf, hashOf, nameOf, planBatches, subsForModel, subsOf, viewOf, type CategoryView, type Entry } from './category-view';
import { askModel, parseReply, REVIEW_CATEGORIES_CHAT_MODEL, type ClassifyInput, type GoalLevelName, type ParsedItem } from './classify-prompt';
import { ReviewLabel } from './entities/review-label.entity';
import { canonicalMajor, NAME_MAX, oneLine, SUBS_PER_MAJOR, type Major } from './majors';

const MAX_TASK_IDS = 3000;
const ID = /^\d{1,18}$/;
const LEVEL_NAMES: Record<number, GoalLevelName> = { 1: 'year', 5: 'quarter', 2: 'month', 3: 'week' };

const noCredits = () => new HttpException({ message: t('categories.noCredits'), code: 'INSUFFICIENT_CREDITS' }, HttpStatus.PAYMENT_REQUIRED);
const failed = () => new BadGatewayException({ message: t('categories.failed') });
const badRequest = () => new BadRequestException(t('categories.badRequest'));

interface Loaded {
  entries: Entry[];
  labels: ReviewLabel[];
  majors: string[];
  /** 名字摘要对历来打过勾的件数 */
  sameName: Map<string, number>;
}

/** 发出去的一个名字：序号对回它的摘要；asked 是盖得住它的全部目标 */
interface Sent {
  hash: string;
  asked: string[];
}

/** 要存的一个名字 */
interface Result {
  hash: string;
  major: Major;
  sub: string | null;
  grown: boolean;
  asked: string[];
  guessed: string[];
}

@Injectable()
export class ReviewCategoriesService {
  private readonly logger = new Logger(ReviewCategoriesService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly tasks: TasksService,
    private readonly credits: CreditService,
    @Inject(REVIEW_CATEGORIES_CHAT_MODEL) private readonly model: AdviceModel,
  ) {}

  async get(userId: string, periodKey: unknown): Promise<CategoryView> {
    const period = requirePeriod(periodKey);
    const { entries, labels, majors } = await this.load(userId, period);
    return viewOf(period.key, entries, labels, majors);
  }

  /** 归一批（见 planBatches）。归成了才扣点 */
  async classify(user: User, periodKey: unknown, language: Language): Promise<CategoryView> {
    const period = requirePeriod(periodKey);
    let loaded = await this.load(user.id, period);
    const view = () => viewOf(period.key, loaded.entries, loaded.labels, loaded.majors);
    if (!loaded.entries.some((entry) => entry.pending)) return view();
    // 一批最少扣 1 点：不够 1 点的调了模型也扣不成
    if (!(await this.credits.hasBalance(user.id, 1000))) throw noCredits();
    const claimedAt = await this.claim(user.id);
    if (!claimedAt) throw new ConflictException({ message: t('categories.busy') });

    let saved = false;
    try {
      // 两下点得很近：上面读的时候前一次还在归，占上的时候刚归完
      loaded = await this.load(user.id, period);
      if (!loaded.entries.some((entry) => entry.pending)) return view();
      const { results, outputTokens } = await this.ask(user.id, this.batchOf(loaded), loaded, language);
      // 拖过 2 分钟的，占位可能已经是下一次的了；账号也可能刚被清掉。这批不要了，不扣点
      if (!(await this.holds(user.id, claimedAt))) {
        this.logger.warn(`归完时占位已经不在了，没扣点 user=${user.id}`);
        throw failed();
      }
      await this.charge(user.id, outputTokens);
      saved = await this.save(user.id, claimedAt, results);
      loaded = await this.load(user.id, period);
      return view();
    } finally {
      if (!saved) await this.release(user.id, claimedAt);
    }
  }

  /** 改一件事的分类，同名的事都跟着变。大类可以是自己写的新名字，马上生效，不占长出来的名额 */
  async setLabel(userId: string, taskId: unknown, major: unknown, sub: unknown): Promise<void> {
    const clean = (value: unknown) => {
      const text = typeof value === 'string' ? oneLine(value) : null;
      return text !== null && Array.from(text).length <= NAME_MAX ? text : null;
    };
    const name = clean(major);
    const subName = sub == null ? '' : clean(sub);
    if (typeof taskId !== 'string' || !ID.test(taskId) || !name || subName === null) throw badRequest();
    const task = await this.dataSource.getRepository(Task).findOne({ select: { id: true, title: true }, where: { id: taskId, userId, level: 4 } });
    if (!task) throw taskNotFound();
    // 归进一个长出来的大类的，也记成长出来的：不然改掉里面唯一那一行，名额就凭空多出一个
    await this.dataSource.query(
      `INSERT INTO review_labels (user_id, title_hash, major, sub, by_user, grown)
       VALUES ($1::bigint, $2, $3::varchar, $4, true, EXISTS (SELECT 1 FROM review_labels WHERE user_id = $1::bigint AND major = $3::varchar AND grown))
       ON CONFLICT (user_id, title_hash) DO UPDATE SET major = EXCLUDED.major, sub = EXCLUDED.sub, by_user = true, grown = EXCLUDED.grown, updated_at = now()`,
      [userId, hashOf(nameOf(task.title)), canonicalMajor(name), subName || null],
    );
  }

  /** 认可或否掉猜的目标。认可是给任务加上这个目标；否掉只记在名字上 */
  async judgeGoal(user: User, taskIds: unknown, goalId: unknown, accept: unknown): Promise<void> {
    const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
    if (!Array.isArray(taskIds) || taskIds.length === 0 || taskIds.length > MAX_TASK_IDS || !taskIds.every(isId) || !isId(goalId) || typeof accept !== 'boolean') {
      throw badRequest();
    }
    const ids = [...new Set(taskIds)];
    if (accept) return this.tasks.addGoalToTasks(ids, user.id, goalId);
    const titles = await this.tasks.checkTasksGoal(ids, user.id, goalId);
    await this.dataSource.query(
      `UPDATE review_labels SET rejected_goal_ids = rejected_goal_ids || to_jsonb($3::text), updated_at = now()
       WHERE user_id = $1 AND title_hash = ANY($2) AND NOT rejected_goal_ids ? $3`,
      [user.id, titles.map((title) => hashOf(nameOf(title))), goalId],
    );
  }

  // 做完的事和复盘总数同一批：日级、打了勾、最初安排在这一期里。历来做完的都读出来，是为了数同名的件数
  private async load(userId: string, period: Period): Promise<Loaded> {
    const repo = this.dataSource.getRepository(Task);
    const [done, goals, labels] = await Promise.all([
      repo.find({
        select: { id: true, title: true, parentId: true, goalId: true, goalIds: true, droppedGoalIds: true, periodStart: true, originalDate: true, startTime: true, endTime: true, estimatedDurationMin: true },
        where: { userId, level: 4, status: 2 },
        order: { id: 'ASC' },
      }),
      repo.find({ where: { userId, level: In(GOAL_LEVELS) }, order: { periodStart: 'ASC', id: 'ASC' } }),
      this.dataSource.getRepository(ReviewLabel).findBy({ userId }),
    ]);
    const sameName = new Map<string, number>();
    for (const task of done) {
      const hash = hashOf(nameOf(task.title));
      sameName.set(hash, (sameName.get(hash) ?? 0) + 1);
    }
    const dateOf = (task: Task) => task.originalDate ?? task.periodStart;
    const inPeriod = done
      .filter((task) => dateOf(task) >= period.start && dateOf(task) <= period.end)
      // 排序是稳定的：同一天的还按编号
      .sort((a, b) => dateOf(a).localeCompare(dateOf(b)));
    await this.grow(userId, labels, sameName);
    const parents = await parentsOf(
      this.dataSource.manager, userId, inPeriod.flatMap((task) => task.parentId ?? []), new Set(goals.map((goal) => goal.id)),
    );
    return { entries: entriesOf(inPeriod, goals, labels, period.view, sameName, parents), labels, majors: customMajorsOf(labels, sameName), sameName };
  }

  // 「其他」下攒够 5 件的小类换成大类，读的时候写一次就定住。只改还在「其他」这个小类下的行，重复执行没有副作用
  private async grow(userId: string, labels: ReviewLabel[], sameName: Map<string, number>): Promise<void> {
    for (const { sub, major, grown } of growthsOf(labels, sameName)) {
      await this.dataSource.query(
        `UPDATE review_labels SET major = $3, sub = NULL, grown = $4, updated_at = now() WHERE user_id = $1 AND major = 'other' AND sub = $2 AND NOT by_user`,
        [userId, sub, major, grown],
      );
      for (const label of labels) {
        if (label.major === 'other' && label.sub === sub && !label.byUser) Object.assign(label, { major, sub: null, grown });
      }
    }
  }

  // 取第一批。给模型的只有序号和标题；batch 记着序号对回哪个名字、哪些目标
  private batchOf({ entries, labels, majors, sameName }: Loaded): { input: ClassifyInput; batch: Sent[]; goalIds: string[] } {
    const { goals, names } = planBatches(entries)[0];
    const numberOf = new Map(goals.map((goal, index) => [goal, index + 1]));
    const batch = names.map(({ hash, covering }) => ({ hash, asked: covering.map((goal) => goal.id) }));
    const input: ClassifyInput = {
      goals: goals.map((goal, index) => ({ g: index + 1, title: goal.title, level: LEVEL_NAMES[goal.level] })),
      items: names.map(({ title, offered }, index) => ({ n: index + 1, title, goals: offered.map((goal) => numberOf.get(goal)!).sort((a, b) => a - b) })),
      subs: subsForModel(labels, sameName),
      majors,
    };
    return { input, batch, goalIds: goals.map((goal) => goal.id) };
  }

  private async ask(
    userId: string,
    { input, batch, goalIds }: { input: ClassifyInput; batch: Sent[]; goalIds: string[] },
    { labels, majors }: Loaded,
    language: Language,
  ): Promise<{ results: Result[]; outputTokens: number }> {
    let parsed: ParsedItem[];
    let outputTokens: number;
    try {
      const reply = await askModel(this.model, input, language);
      parsed = parseReply(reply.text, input);
      outputTokens = reply.outputTokens;
    } catch (err) {
      this.logger.warn(`归类失败 user=${userId}：${errorKind(err)}`);
      throw failed();
    }
    if (parsed.length === 0) {
      this.logger.warn(`归类失败 user=${userId}：回复里没有能用的项`);
      throw failed();
    }

    const known = new Set(labels.map((label) => label.titleHash));
    const grown = new Set(labels.filter((label) => label.grown).map((label) => label.major));
    const subs = new Map(Object.entries(subsOf(labels)));
    const results = parsed.map(({ n, major, sub, goals }) => {
      const { hash, asked } = batch[n - 1];
      // 归到「其他」、小类名就是已有大类的，直接归进那个大类
      let [kept, under] = major === 'other' && sub && majors.includes(sub) ? [null, sub] : [sub, major];
      // 归过的名字大类小类都不改，它这次给的小类也不占名额
      if (kept && under !== 'other' && !known.has(hash)) {
        const list = subs.get(under) ?? [];
        if (!list.includes(kept)) {
          if (list.length >= SUBS_PER_MAJOR) kept = null;
          else subs.set(under, [...list, kept]);
        }
      }
      return { hash, major: under, sub: kept, grown: grown.has(under), asked, guessed: goals.map((g) => goalIds[g - 1]) };
    });
    return { results, outputTokens };
  }

  private async charge(userId: string, outputTokens: number): Promise<void> {
    try {
      await this.credits.consume(userId, outputTokens, 'review');
    } catch (err) {
      if ((err as Error).message === 'INSUFFICIENT_CREDITS') throw noCredits();
      throw err;
    }
  }

  // FOR SHARE 和注销时改 users 的那一行互相等，所以注销以后不会再冒出一行。占不上返回空
  private async claim(userId: string): Promise<string | null> {
    const [row] = await this.dataSource.query(
      `INSERT INTO review_label_claims (user_id, claimed_at)
       SELECT id, now() FROM users WHERE id = $1 AND status <> 2 FOR SHARE
       ON CONFLICT (user_id) DO UPDATE SET claimed_at = now()
       WHERE review_label_claims.claimed_at < now() - interval '2 minutes'
       RETURNING claimed_at::text AS "claimedAt"`,
      [userId],
    );
    return row?.claimedAt ?? null;
  }

  private async holds(userId: string, claimedAt: string): Promise<boolean> {
    const rows = await this.dataSource.query('SELECT 1 FROM review_label_claims WHERE user_id = $1 AND claimed_at = $2', [userId, claimedAt]);
    return rows.length > 0;
  }

  // 锁住占位行再存，同时放掉它：清空账号先删占位，会等这里提交后再删分类，不会又冒出来。
  // 已有的记录只并进问过的和猜的目标，分类不覆盖。点已经扣了，存不上只记日志，返回假
  private async save(userId: string, claimedAt: string, results: Result[]): Promise<boolean> {
    const union = (column: string) =>
      `(SELECT COALESCE(jsonb_agg(DISTINCT v), '[]') FROM jsonb_array_elements(review_labels.${column} || EXCLUDED.${column}) AS v)`;
    try {
      return await this.dataSource.transaction(async (em) => {
        const held = await em.query('SELECT 1 FROM review_label_claims WHERE user_id = $1 AND claimed_at = $2 FOR UPDATE', [userId, claimedAt]);
        if (held.length === 0) {
          this.logger.error(`扣了点，分类没存上 user=${userId}：占位已经不在了`);
          return false;
        }
        for (const { hash, major, sub, grown, asked, guessed } of results) {
          await em.query(
            `INSERT INTO review_labels (user_id, title_hash, major, sub, asked_goal_ids, goal_ids, grown) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
             ON CONFLICT (user_id, title_hash) DO UPDATE SET asked_goal_ids = ${union('asked_goal_ids')}, goal_ids = ${union('goal_ids')}, updated_at = now()`,
            [userId, hash, major, sub, JSON.stringify(asked), JSON.stringify(guessed), grown],
          );
        }
        await em.query('DELETE FROM review_label_claims WHERE user_id = $1', [userId]);
        return true;
      });
    } catch (err) {
      this.logger.error(`扣了点，分类没存上 user=${userId}：${errorKind(err)}`);
      return false;
    }
  }

  // 这里出错只记日志，不盖掉原来的错误；2 分钟后占位自己失效
  private async release(userId: string, claimedAt: string): Promise<void> {
    try {
      await this.dataSource.query('DELETE FROM review_label_claims WHERE user_id = $1 AND claimed_at = $2', [userId, claimedAt]);
    } catch (err) {
      this.logger.warn(`清占位失败 user=${userId}：${errorKind(err)}`);
    }
  }
}
