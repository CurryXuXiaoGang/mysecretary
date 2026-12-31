import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { cutText } from '../../common/text.util';
import type { Language } from '../../i18n/language';
import { t } from '../../i18n/messages';
import { RECIPE_LIMITS } from './recipe-package';

export const RECIPE_CHAT_MODEL = Symbol('RECIPE_CHAT_MODEL');

export type RecipeModel = Pick<BaseChatModel, 'invoke' | 'stream'>;

export interface AuthorPromptInput {
  mode: 'write' | 'suggest';
  prompt: string;
  material: string;
  /** 今天，YYYY-MM-DD，按用户时区；不告诉模型今天几号，它算不出"周五前" */
  today: string;
  /** 记过的内容，data 按字段名放（不用 f1 这样的内部编号） */
  records?: Array<{ day: string; data: Record<string, unknown> }>;
  /** 每日卡片前几天写过的内容，要求换一条 */
  recent?: Array<{ day: string; text: string }>;
}

/** text："写"的结果最多 RECIPE_LIMITS.writeOutput 个字符，太长时末尾写明后面的没放下 */
export interface AuthorPromptOutput { text: string; outputTokens: number }

/** 单独调用模型的超时：比插件框架的 30 秒短。超时先在这里取消请求，超时后才拿到的回复一律不算数、不扣点 */
export const RECIPE_MODEL_TIMEOUT_MS = 25_000;

/** 写出来是空的。有自己的名字，日志里只记种类时才和别的出错分得开 */
export class EmptyOutputError extends Error {}

export interface RecipeSuggestion {
  title: string;
  date?: string;
  startTime?: string;
  durationMin?: number;
}

export const RECIPE_WRAPPER: Record<Language, { write: string; suggest: string }> = {
  zh: {
    write: '你在执行用户自建插件里的一段提示词。只按提示词处理下面的材料，只输出结果文字，不要解释你在做什么。',
    suggest:
      '你在执行用户自建插件里的一段提示词。按提示词把下面的材料整理成建议任务，只输出一个 JSON 数组，每项形如 {"title":"不超过20个字","date":"YYYY-MM-DD（可选）","startTime":"HH:MM（可选）","durationMin":分钟数（可选）}，没有的键就不写。最多 10 项，先给最急的；不要输出别的文字。',
  },
  en: {
    write: 'You are running a prompt from a user-built plugin. Process the material below only as the prompt says, and output only the result text without explaining what you are doing.',
    suggest:
      'You are running a prompt from a user-built plugin. Following the prompt, turn the material below into suggested tasks. Output only a JSON array whose items look like {"title":"at most 60 characters","date":"YYYY-MM-DD (optional)","startTime":"HH:MM (optional)","durationMin":minutes (optional)}. Leave out keys you have no value for. At most 10 items, the most urgent first; output nothing else.',
  },
};

const WEEKDAYS: Record<Language, readonly string[]> = {
  zh: ['日', '一', '二', '三', '四', '五', '六'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};

/** 日期加星期：zh `2026-12-24 星期四`，en `Thursday, 2026-12-24` */
export function dayWithWeekday(day: string, language: Language): string {
  const weekday = WEEKDAYS[language][new Date(`${day}T00:00:00Z`).getUTCDay()];
  return language === 'zh' ? `${day} 星期${weekday}` : `${weekday}, ${day}`;
}

const SECTIONS: Record<Language, { today: string; material: string; records: string; recent: string; colon: string }> = {
  zh: {
    today: '今天是 ', material: '—— 材料 ——', records: '—— 记过的内容 ——',
    recent: '—— 前几天写过的，今天换一条，不要重复 ——', colon: '：',
  },
  en: {
    today: 'Today is ', material: '—— Material ——', records: '—— Saved records ——',
    recent: "—— Written on earlier days. Write something new today; don't repeat these ——", colon: ': ',
  },
};

// "写"的结果是空的当作没写出来，抛错：调用方按失败处理，不扣点。
// 作者提示词单独运行：不 bindTools，不带秘书的系统提示词、聊天记录和任务
export async function runAuthorPrompt(
  model: RecipeModel,
  input: AuthorPromptInput,
  language: Language,
  timeoutMs: number = RECIPE_MODEL_TIMEOUT_MS,
): Promise<AuthorPromptOutput> {
  const { mode, prompt, material, today, records, recent } = input;
  const s = SECTIONS[language];
  let human = `${s.today}${dayWithWeekday(today, language)}\n\n${prompt}\n\n${s.material}\n${material}`;
  if (records && records.length > 0) {
    human += `\n\n${s.records}\n${JSON.stringify(records)}`;
  }
  if (recent && recent.length > 0) {
    const lines = recent.map(r => `${r.day.slice(5)}${s.colon}${r.text.replace(/\s+/g, ' ')}`);
    human += `\n\n${s.recent}\n${lines.join('\n')}`;
  }

  // 超时了一律抛超时：取消不一定让调用抛错（Claude 流式读到一半时会把半截回复当成功返回），抛的也可能是模型库自己的 AbortError
  const signal = AbortSignal.timeout(timeoutMs);
  const response = await model.invoke(
    [new SystemMessage(RECIPE_WRAPPER[language][mode]), new HumanMessage(human)],
    { signal },
  ).finally(() => signal.throwIfAborted());

  const raw =
    typeof response.content === 'string'
      ? response.content
      : JSON.stringify(response.content);
  // 卡片上显示的、点"复制"拿到的都是这一份，截掉了就得写明，不能让人以为是全文
  const tail = t('recipe.write.cut', {}, language);
  const text = mode === 'write' && raw.length > RECIPE_LIMITS.writeOutput
    ? cutText(raw, RECIPE_LIMITS.writeOutput - tail.length) + tail : raw;

  if (mode === 'write' && !raw.trim()) throw new EmptyOutputError('写出来的是空的');

  const outputTokens =
    (response as { usage_metadata?: { output_tokens?: number } }).usage_metadata
      ?.output_tokens ?? Math.ceil(raw.length / 2);

  return { text, outputTokens };
}

/** 模型给的建议，有几条给几条。标题在就留下；日期、时间、时长写得不对（或者写成 null）只去掉那一项，不然整条会悄悄没了 */
export function parseSuggestions(text: string, today: string): RecipeSuggestion[] {
  const stripped = text.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
  const match = stripped.match(/\[[\s\S]*\]/);
  if (!match) return [];

  let raw: unknown;
  try {
    raw = JSON.parse(match[0]);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];

  return (raw as unknown[]).flatMap((item): RecipeSuggestion[] => {
    const { title, date, startTime, durationMin } = (item ?? {}) as Record<string, unknown>;
    const name = typeof title === 'string' ? cutText(title.trim(), RECIPE_LIMITS.suggestionTitle) : '';
    if (!name) return [];
    const time = typeof startTime === 'string' ? /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(startTime.trim()) : null;
    const minutes = Number(durationMin ?? NaN);
    const minutesOk = Number.isInteger(minutes) && minutes >= RECIPE_LIMITS.durationMin && minutes <= RECIPE_LIMITS.durationMax;
    return [{
      title: name,
      ...(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today ? { date } : {}),
      ...(time ? { startTime: `${time[1].padStart(2, '0')}:${time[2]}` } : {}),
      ...(minutesOk ? { durationMin: minutes } : {}),
    }];
  });
}
