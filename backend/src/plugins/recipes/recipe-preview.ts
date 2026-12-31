// backend/src/plugins/recipes/recipe-preview.ts
// 新建插件最后一步"建好以后是这样"：用真的 RecipeProvider 生成，只是记录本在内存里、AI 写的地方是占位文字，
// 所以样子和保存后一样，又不调模型、不扣点、不写库
import { AIMessage } from '@langchain/core/messages';
import { addDays, clockIn, clockText } from '../../common/clock.util';
import { dateToCN } from '../../common/date.util';
import { cardTitle, dayWhen } from '../../common/task-line.util';
import { t } from '../../i18n/messages';
import { planStageCards } from '../goal-plans/plan-pages';
import { defaultDays, layOut, pickTime, type DailyHours, type PlanWindow } from '../goal-plans/plan-schedule';
import { doneSay, planCard, planSay, type PlanOutline } from '../goal-plans/plan-summary';
import type { PracticePlan } from '../goal-plans/practice-plan';
import { validateChatCard, type PluginBlock, type PluginChatCard } from '../plugin-output';
import type { PluginUserContext } from '../plugin.types';
import { chartKind } from './recipe-chart';
import type { RecipeAction, RecipePackage } from './recipe-package';
import type { RecipeModel } from './recipe-model';
import type { RecipeRecord, RecipeRecordBook, RecipeRecordsService } from './recipe-records.service';
import { RecipeProvider } from './recipe.provider';
import { scheduleText } from './recipe-remind';
import { sampleValues, samplesBefore } from './recipe-sample';
import { subDays } from './recipe-stats';

/**
 * 用户会遇到的场合，按顺序排；没有的不出现。App 不认识的 type 跳过。
 * ai：卡片里的文字该由 AI 写，App 有试写结果就换上去；say 没有时表示这项本事没写例句（以前建的插件）
 */
export type RecipeScene =
  /** 想开始练的时候：秘书给看怎么排、用户同意、排好了；task 是回复下面列的第一次练习 */
  | { type: 'plan'; say: string; reply: string; card: PluginChatCard; agree: string; done: string; task: { title: string; time: string } }
  | { type: 'chat'; say?: string; reply: string; card: PluginChatCard; ai: boolean; alsoAsk?: string }
  | { type: 'daily'; card: PluginChatCard; ai: boolean }
  /** 到点提醒：schedule 是哪几天几点。能记一条的，后面三样是点开以后的一问一答 */
  | { type: 'remind'; schedule: string; text: string; answer?: string; reply?: string; card?: PluginChatCard }
  | { type: 'page'; blocks: PluginBlock[] }
  /** 整理成任务的一段对话：秘书列出来、用户同意、建好、从这里拿走 */
  | { type: 'organize'; say?: string; list: string; agree: string; done: string; card?: PluginChatCard };

/** 最后一步里点开插件的那一块，记录只列这么多条 */
const PAGE_RECORDS = 3;

/** 放在内存里的记录本，只有预览用得到的几样；records 新的在前 */
function memoryBook(records: RecipeRecord[]): Partial<RecipeRecordBook> {
  return {
    async add(day, data) {
      const record = { id: `${records.length + 1}`, day, data, createdAt: new Date() };
      records.unshift(record);
      return record;
    },
    recent: async (fromDay, limit) => records.filter(r => r.day >= fromDay).slice(0, limit),
    removeMany: async ids => ids.flatMap(id => records.filter(r => r.id === id)),
    // 每日内容：从来没出过，也不存
    dailyContent: async () => null,
    saveDailyContent: async () => {},
    dailyTexts: async () => [],
    lastPoolContent: async () => null,
    savePoolContent: async () => {},
  };
}

/** "周五前交报销单"整理成任务是"交报销单，周五"；认不出日子的原样列 */
function asTask(item: string): string {
  const zh = /^([这下]?(?:周|星期)[一二三四五六日天]|今天|明天|后天)(?:之前|前(?![台往面后]))?[，,、\s]*(.+)$/.exec(item);
  if (zh) return `${zh[2]}，${zh[1]}`;
  const en = /^(.+) (?:by|on|before) ((?:mon|tues|wednes|thurs|fri|satur|sun|to)day|tomorrow)$/i.exec(item);
  return en ? `${en[1]}, ${en[2]}` : item;
}

/** 和聊天里第一次给看怎么排是同一套算法、同样的字，只是日程当作空的：这里看的是样子，不看用户真的任务 */
function planScene(plan: PracticePlan, { now, timezone, language }: PluginUserContext, hours: DailyHours): RecipeScene {
  const today = dateToCN(now, timezone);
  const window: PlanWindow = { from: today, to: addDays(today, 29), today, clock: clockIn(now, timezone), busy: new Map(), hours };
  const which = { days: defaultDays(plan.stages[0]), byUser: false };
  // 作息里没有合适的钟点时，真的开始时秘书会问几点；这里画成晚上八点
  const agreed = { ...which, time: pickTime(plan.stages, which, window) ?? '20:00' };
  // 日程是空的，30 天里一定有第一次
  const outline: PlanOutline = { plan, startStage: 1, agreed, layout: layOut(plan, 1, agreed, null, window), today, kind: 'start' };
  const [first] = outline.layout.sessions;
  return {
    type: 'plan', say: plan.start, reply: planSay(outline, language), card: validateChatCard(planCard(outline, language)),
    agree: t('recipe.scene.planAgree', {}, language), done: doneSay(first, today, false, language),
    task: { title: cardTitle(first.practice.title), time: dayWhen(first.date, `${clockText(first.start)}-${clockText(first.end)}`, today, language) },
  };
}

/** hours 是用户的作息：练习计划没说几点时照它挑 */
export async function previewScenes(pkg: RecipePackage, ctx: PluginUserContext, hours: DailyHours): Promise<RecipeScene[]> {
  const text = (key: Parameters<typeof t>[0], params = {}) => t(key, params, ctx.language);
  const abilityOf = (action: RecipeAction) => pkg.abilities.find(a => a.action === action);
  const today = dateToCN(ctx.now, ctx.timezone);
  const fields = pkg.record?.fields ?? [];
  const saves = abilityOf('add_record');
  const organizes = abilityOf('suggest_tasks');

  const sampleOf = (example = '') =>
    sampleValues(fields, example, text(organizes ? 'recipe.scene.firstItem' : 'recipe.preview.sampleText'));
  const sample = sampleOf(saves?.example);
  // 前几天的示例：能画图的给两周，看得出图的样子；不能画图的，收集箱给一条、别的给两条。收集箱里的文字换成另一件事
  const secondItem = Object.fromEntries(fields.filter(f => organizes && f.type === 'text').map(f => [f.key, text('recipe.scene.secondItem')]));
  const earlier = samplesBefore(fields, sample).slice(0, fields.some(f => chartKind(f) !== null) ? undefined : organizes ? 1 : 2);
  const seed = (n: number, data: Record<string, unknown>): RecipeRecord =>
    ({ id: `${100 + n}`, day: subDays(today, n), data, createdAt: ctx.now });
  const book = memoryBook(fields.length === 0 ? [] : [
    ...(organizes && !saves ? [seed(0, sample)] : []),
    ...earlier.flatMap((data, i) => (data ? [seed(i + 1, { ...data, ...secondItem })] : [])),
  ]);

  const provider = new RecipeProvider('u-preview0', ctx.userId, pkg, {
    records: { bookFor: () => book } as unknown as RecipeRecordsService,
    credits: { hasBalance: async () => true, consume: async () => {} },
    model: { invoke: async () => new AIMessage(text('recipe.preview.modelPlaceholder')) } as unknown as RecipeModel,
  });

  // 每日卡片出现在早上，那时今天还没记，所以在下面"记一条"之前生成
  const daily = provider.dailyCard ? await provider.dailyCard(ctx) : null;

  // 记东西只有一项、是个数时，回那个数就够；别的照例句说
  const [only, ...more] = fields;
  // 没写过例句的，不编一问一答：answer 只在有例句时才有
  const answer = saves?.example ? (only?.type === 'number' && more.length === 0 ? `${sample[only.key]}` : saves.example) : undefined;

  const plan = provider.practicePlan;
  const scenes: RecipeScene[] = plan ? [planScene(plan, ctx, hours)] : [];
  let answered: { answer: string; reply: string; card: PluginChatCard } | undefined;
  for (const [i, { action, example }] of pkg.abilities.entries()) {
    // 能记的插件，"看最近"只在记的那一段后面写一行"也可以问"；"建议任务"在最后单独一段
    if (action === 'suggest_tasks' || (action === 'show_recent' && saves)) continue;
    const args = action === 'add_record' ? sampleOf(example) : action === 'ask_model' ? { material: '' } : {};
    const { card } = await provider.capabilities[i].invoke(ctx, args);
    const reply = {
      add_record: organizes ? 'recipe.scene.savedForLater' : 'recipe.scene.saved',
      show_recent: 'recipe.scene.recent',
      ask_model: 'recipe.scene.written',
    } as const;
    const alsoAsk = action === 'add_record' ? abilityOf('show_recent')?.example : undefined;
    const shown = { reply: text(reply[action]), card: validateChatCard(card) };
    if (action === 'add_record' && answer) answered ??= { answer, ...shown };
    scenes.push({
      type: 'chat', ...(example ? { say: example } : {}), ...shown,
      ai: action === 'ask_model', ...(alsoAsk ? { alsoAsk } : {}),
    });
  }

  if (daily) scenes.push({ type: 'daily', card: daily, ai: pkg.daily?.source === 'model' });
  if (pkg.remind) scenes.push({ type: 'remind', schedule: scheduleText(pkg.remind, ctx.language), text: pkg.remind.text, ...answered });

  if (pkg.page || plan) {
    // 这里只是看样子：去掉"点一条就问要不要删"的动作，记录只列几条，自己写好的内容还是全列
    const most = pkg.page?.show === 'records' ? PAGE_RECORDS : undefined;
    const blocks = (await provider.pageBody(ctx)).map((block): PluginBlock => (block.type === 'card_list'
      ? { ...block, items: block.items.slice(0, most).map(({ action: _action, ...item }) => item) }
      : block));
    scenes.push({ type: 'page', blocks: [...(plan ? [{ type: 'card_list' as const, items: planStageCards(plan, true) }] : []), ...blocks] });
  }

  if (organizes) {
    const textKey = fields.find(f => f.type === 'text')?.key;
    const first = (textKey && (sample[textKey] as string)) || text('recipe.scene.firstItem');
    // 带着存着的内容一起整理，说一句就行，建好还会拿走；没带的（或者不记东西的）要用户自己说出是哪些事
    const stored = fields.length > 0 && !!organizes.recentDays;
    const say = organizes.example && !stored
      ? text('recipe.scene.sayWith', { say: organizes.example.replace(/\s*[：:]$/, ''), first, second: text('recipe.scene.secondItem') })
      : organizes.example;
    // 只记文字的才像待办，建好会拿走；喝水、花销这类历史记录要留着，给秘书的说明也是这么写的
    const remove = stored && fields.every(f => f.type === 'text')
      ? provider.capabilities.find(c => c.name === 'remove_records') : undefined;
    const ids = remove ? (await book.recent!('1970-01-01', 2)).map(r => r.id) : [];
    scenes.push({
      type: 'organize',
      ...(say ? { say } : {}),
      list: text('recipe.scene.list', { first: asTask(first), second: text('recipe.scene.secondTask') }),
      agree: text('recipe.scene.agree'),
      done: remove ? text('recipe.scene.doneAndRemoved', { name: pkg.name }) : text('recipe.scene.done'),
      ...(remove ? { card: validateChatCard((await remove.invoke(ctx, { ids })).card) } : {}),
    });
  }
  return scenes;
}
