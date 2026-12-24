import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { Language } from '../../i18n/language';
import { RECIPE_LIMITS } from './recipe-package';

export const RECIPE_CHAT_MODEL = Symbol('RECIPE_CHAT_MODEL');

export type RecipeModel = Pick<BaseChatModel, 'invoke'>;

export interface AuthorPromptInput {
  mode: 'write' | 'suggest';
  prompt: string;
  material: string;
  records?: Array<{ day: string; data: Record<string, unknown> }>;
}

export interface AuthorPromptOutput { text: string; outputTokens: number }

/** 单独调用模型的超时：比插件框架的 30 秒短。超时先在这里取消请求，晚到的回复就不会再被扣点 */
export const RECIPE_MODEL_TIMEOUT_MS = 25_000;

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
      '你在执行用户自建插件里的一段提示词。按提示词把下面的材料整理成建议任务，只输出一个 JSON 数组，每项形如 {"title":"不超过20个字","date":"YYYY-MM-DD（可选）","startTime":"HH:MM（可选）","durationMin":分钟数（可选）}，不要输出别的文字。',
  },
  en: {
    write: 'You are running a prompt from a user-built plugin. Process the material below only as the prompt says, and output only the result text without explaining what you are doing.',
    suggest:
      'You are running a prompt from a user-built plugin. Following the prompt, turn the material below into suggested tasks. Output only a JSON array whose items look like {"title":"at most 20 characters","date":"YYYY-MM-DD (optional)","startTime":"HH:MM (optional)","durationMin":minutes (optional)}, and nothing else.',
  },
};

// 作者提示词单独运行：不 bindTools，不带秘书的系统提示词、聊天记录和任务
export async function runAuthorPrompt(
  model: RecipeModel,
  input: AuthorPromptInput,
  language: Language,
  timeoutMs: number = RECIPE_MODEL_TIMEOUT_MS,
): Promise<AuthorPromptOutput> {
  const { mode, prompt, material, records } = input;
  const sep = language === 'zh'
    ? { material: '—— 材料 ——', records: '—— 最近的记录 ——' }
    : { material: '—— Material ——', records: '—— Recent records ——' };

  let human = `${prompt}\n\n${sep.material}\n${material}`;
  if (records && records.length > 0) {
    human += `\n\n${sep.records}\n${JSON.stringify(records)}`;
  }

  const response = await model.invoke(
    [new SystemMessage(RECIPE_WRAPPER[language][mode]), new HumanMessage(human)],
    { signal: AbortSignal.timeout(timeoutMs) },
  );

  const text =
    typeof response.content === 'string'
      ? response.content
      : JSON.stringify(response.content);

  const outputTokens =
    (response as { usage_metadata?: { output_tokens?: number } }).usage_metadata
      ?.output_tokens ?? Math.ceil(text.length / 2);

  return { text, outputTokens };
}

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

  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const timeRe = /^\d{2}:\d{2}$/;
  const result: RecipeSuggestion[] = [];

  for (const item of raw as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;

    const title = typeof obj['title'] === 'string' ? obj['title'].trim() : '';
    if (!title || title.length > RECIPE_LIMITS.suggestionTitle) continue;

    if (obj['date'] !== undefined) {
      if (typeof obj['date'] !== 'string' || !dateRe.test(obj['date'])) continue;
      if (obj['date'] < today) continue;
    }

    if (obj['startTime'] !== undefined) {
      if (typeof obj['startTime'] !== 'string' || !timeRe.test(obj['startTime'])) continue;
    }

    if (obj['durationMin'] !== undefined) {
      const dur = Number(obj['durationMin']);
      if (!Number.isInteger(dur) || dur < RECIPE_LIMITS.durationMin || dur > RECIPE_LIMITS.durationMax) continue;
    }

    const suggestion: RecipeSuggestion = { title };
    if (typeof obj['date'] === 'string') suggestion.date = obj['date'];
    if (typeof obj['startTime'] === 'string') suggestion.startTime = obj['startTime'];
    if (obj['durationMin'] !== undefined) suggestion.durationMin = Number(obj['durationMin']);

    result.push(suggestion);
    if (result.length >= RECIPE_LIMITS.suggestions) break;
  }

  return result;
}
