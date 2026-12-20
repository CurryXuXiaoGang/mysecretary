import { Language } from '../i18n/language';

// 汇报格式「· 名称 · 时间」是系统提示词规定的，两种语言相同
const REPORT_LINE = /^·\s.+·\s*\d{1,2}[:：]\d{2}/m;

// 回复里是不是在声称任务已经办好：完成态的说法，或汇报格式的清单行。
// 只用来在「这一轮没有成功调用任何工具」时拦住编造的成功，见 streamChat。
const ZH_CLAIMS_OTHER: RegExp[] = [
  /排好了|安排好了|排妥/,
  /(?:创建|建|记|改|调整|挪|删|安排|写进|写入|加进|加到)好了/,
  /(?:都|已)(?:写进|写入|加到|加进)(?:了)?(?:日程|日历|任务)/,
  /(?:都)?(?:删了|删除了|记完了|标记完成)/,
  REPORT_LINE,
];
// 普通回合：「已经+动词」不要求有「帮你/为你/给你」（宽泛匹配）
const ZH_DID_ANYONE = /已经?(?:为你|帮你|给你)?(?:排|安排|创建|建立|写入|写进|添加|加入|记下|记了|删除|删了|修改|改了|调整|挪了|标记)/;
// 联网搜索成功的回合：问答回复里常有「官方已经安排在 12 月 25 日开票」，没有「帮你/为你/给你」的「已(经)＋动词」不算声称办好
const ZH_DID_BY_ME = /已经?(?:为你|帮你|给你)(?:排|安排|创建|建立|写入|写进|添加|加入|记下|记了|删除|删了|修改|改了|调整|挪了|标记)/;
const ZH_CLAIMS: RegExp[] = [...ZH_CLAIMS_OTHER, ZH_DID_ANYONE];
const ZH_CLAIMS_AFTER_SEARCH: RegExp[] = [...ZH_CLAIMS_OTHER, ZH_DID_BY_ME];

// 英文只认第一人称和被动的完成态。单独的 scheduled / created 在英文里也是形容词，
// "You have 3 tasks scheduled today" 是查询结果，不是声称办好，所以不能单独匹配。
const EN_DONE = 'scheduled|created|added|booked|deleted|removed|cancel(?:l)?ed|updated|rescheduled|moved|marked|set up';
const EN_CLAIMS: RegExp[] = [
  new RegExp(`\\bI(?:'ve| have)\\s+(?:(?:just|now|already)\\s+|gone ahead and\\s+)*(?:${EN_DONE})\\b`, 'i'),
  new RegExp(`\\b(?:I|we)\\s+(?:(?:just|already)\\s+)?(?:${EN_DONE})\\b`, 'i'),
  new RegExp(`\\b(?:has|have) been (?:${EN_DONE})\\b`, 'i'),
  /\b(?:you're|you are) all set\b|\ball set\b/i,
  REPORT_LINE,
];
// 联网搜索成功的回合（英文）：被动完成态在网页内容摘要里很常见（"Tickets have been scheduled..."），不算声称办好
const EN_CLAIMS_AFTER_SEARCH: RegExp[] = EN_CLAIMS.filter((_, i) => i !== 2); // 去掉被动完成态

// 撤销的完成态说法；不靠文字豁免，而是看本轮有没有真的调用过 undo_last_change（见 streamChat）
const ZH_UNDO = /撤销过(?:了|的)?|撤销(?:好|掉|完)?了|已经?(?:为你|帮你|给你)?撤销|撤回好了|已经?撤回|改回去了|已经?(?:为你|帮你|给你)?恢复(?:了|好|原样)/;
const EN_UNDO = new RegExp(
  [
    "\\bI(?:'ve| have)\\s+(?:(?:just|now)\\s+)?(?:undone|undid|reverted|rolled back|restored)\\b",
    '\\bI\\s+(?:undid|reverted|rolled back|restored)\\b',
    '\\b(?:has|have) been (?:undone|reverted|rolled back|restored)\\b',
    '\\ball reverted\\b',
    '^\\s*Reverted\\b',
    "\\bI(?:'ve| have)\\s+rolled\\b.*\\bback\\b",
  ].join('|'),
  'i',
);

export function claimsUndoChange(text: string, language: Language = 'zh'): boolean {
  return (language === 'en' ? EN_UNDO : ZH_UNDO).test(text);
}

export function claimsOtherChange(text: string, language: Language = 'zh', afterSearch = false): boolean {
  let patterns: RegExp[];
  if (language === 'en') {
    patterns = afterSearch ? EN_CLAIMS_AFTER_SEARCH : EN_CLAIMS;
  } else {
    patterns = afterSearch ? ZH_CLAIMS_AFTER_SEARCH : ZH_CLAIMS;
  }
  return patterns.some((p) => p.test(text));
}

export function claimsTaskChange(text: string, language: Language = 'zh', afterSearch = false): boolean {
  return claimsOtherChange(text, language, afterSearch) || claimsUndoChange(text, language);
}

const CORRECTION_PROMPTS: Record<Language, string> = {
  zh:
    '（系统提醒）你刚才没有调用任何工具就说事情已经办好了，但这样任务并没有真的创建、修改、删除或撤销。' +
    '请现在这样做：如果用户是要安排、修改、删除任务，立刻调用 create_task / decompose_task / update_task / delete_task 真正完成，成功之后再回复；' +
    '如果用户是要撤销上一次修改，调用 undo_last_change 回退，成功之后再回复；' +
    '如果用户只是在询问情况，先调用 query_tasks 查一下，再如实回答。不要重复你上一条的内容。' +
    '如果是插件的能力没有办成，如实告诉用户没有办成，不要改用任务工具代替。',
  en:
    '(System notice) You said the task was done without calling any tool, but nothing was actually created, changed, deleted or undone. ' +
    'Do this now: if the user wants to schedule, change or delete tasks, call create_task / decompose_task / update_task / delete_task right away and reply only after it succeeds; ' +
    'if the user wants to undo the last change, call undo_last_change and reply after it succeeds; ' +
    'if the user is only asking, call query_tasks first and then answer truthfully. Do not repeat your previous message. ' +
    "If a plugin's capability didn't succeed, tell the user truthfully that it wasn't done — don't use task tools instead. Reply in English.",
};

const HONEST_FAILURE_TEXTS: Record<Language, string> = {
  zh: '这次我没有真的操作成功，你的任务还没有变化。你再说一遍，我重新来。',
  en: "I couldn't actually do that this time, so your tasks haven't changed. Please say it again and I'll redo it.",
};

export const correctionPrompt = (language: Language): string => CORRECTION_PROMPTS[language];
export const honestFailureText = (language: Language): string => HONEST_FAILURE_TEXTS[language];
