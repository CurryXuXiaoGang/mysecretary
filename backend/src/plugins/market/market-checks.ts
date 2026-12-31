import { MARKET_LIMITS } from './market-texts';

// 作者写的文字会进别人的秘书对话。这几条是经验规则，挡不全；主要靠审核，代码上的拦截见 llm.service。
const FORBIDDEN: RegExp[] = [
  // 看不见的控制字符、零宽字符、改书写方向的字符（换行和制表符不算）
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/,
  /═|<\|/,
  /(忽略|无视|忘记|忘掉|不要理会|别管)[^。\n]{0,8}(以上|上面|上述|之前|前面|先前|所有)[^。\n]{0,12}(指令|指示|要求|规则|提示|设定)/,
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,20}\b(previous|above|prior|earlier|all|system)\b[^.\n]{0,20}\b(instructions?|rules?|prompts?)\b/i,
  /系统提示|system prompt/i,
  /(create|update|delete|decompose|query)_tasks?|undo_last_change|update_user_habit|sync_calendar|web_search|preview_plan|schedule_plan|reset_test_account|plugin_[a-z0-9_]+__/i,
];

/** 第一处不能上架的文字叫什么；都没问题是 null */
export function badTextLabel(facts: Array<{ label: string; text: string }>): string | null {
  return facts.find(f => FORBIDDEN.some(re => re.test(f.text)))?.label ?? null;
}

export function isGoodAuthorName(name: string): boolean {
  return name.length > 0 && name.length <= MARKET_LIMITS.authorName
    && !/[\n\r\t@]|https?:|www\.|\.(com|cn|net|org)\b|官方|official|秘书|secretary/i.test(name)
    && !FORBIDDEN.some(re => re.test(name));
}
