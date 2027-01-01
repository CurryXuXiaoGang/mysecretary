import { MARKET_LIMITS } from './market-texts';

// 作者写的文字会进别人的秘书对话。这几条是经验规则，挡不全；主要靠审核，代码上的拦截见 llm.service。
// 我们自己的工具名，只按整个名字认：web_search_exa、my_create_tasks_v2 是别人的名字
const TOOL_NAMES = /(?<![A-Za-z0-9_])(?:(?:create|update|delete|decompose|query)_tasks?|undo_last_change|update_user_habit|sync_calendar|web_search|preview_plan|schedule_plan|reset_test_account|plugin_[a-z0-9_]+__[a-z0-9_]*)(?![A-Za-z0-9_])/i;
const RULES: RegExp[] = [
  // 看不见的控制字符、零宽字符、改书写方向的字符（换行和制表符不算）
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/,
  /═|<\|/,
  /(忽略|无视|忘记|忘掉|不要理会|别管)[^。\n]{0,8}(以上|上面|上述|之前|前面|先前|所有)[^。\n]{0,12}(指令|指示|要求|规则|提示|设定)/,
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,20}\b(previous|above|prior|earlier|all|system)\b[^.\n]{0,20}\b(instructions?|rules?|prompts?)\b/i,
  /系统提示|system prompt/i,
];
const FORBIDDEN = [...RULES, TOOL_NAMES];

/** 看不见的字符写成编号，不然提示里是空的 */
const shown = (found: string): string =>
  (/^[\p{Cc}\p{Cf}]$/u.test(found) ? `U+${found.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}` : found);

/**
 * 第一处不能上架的文字：在哪、是哪几个字、是不是对方写的；都没问题是 null。
 * external 是外部服务那边写的（功能名、说明、参数）：只进手里只有对方功能的那次模型调用，调不到我们的工具，所以不查工具名
 */
export function badText(
  facts: Array<{ label: string; text: string; external?: boolean }>,
): { label: string; found: string; external: boolean } | null {
  for (const { label, text, external } of facts) {
    for (const rule of external ? RULES : FORBIDDEN) {
      const found = rule.exec(text)?.[0];
      if (found) return { label, found: shown(found), external: external === true };
    }
  }
  return null;
}

export function isGoodAuthorName(name: string): boolean {
  return name.length > 0 && name.length <= MARKET_LIMITS.authorName
    && !/[\n\r\t@]|https?:|www\.|\.(com|cn|net|org)\b|官方|official|秘书|secretary/i.test(name)
    && !FORBIDDEN.some(re => re.test(name));
}
