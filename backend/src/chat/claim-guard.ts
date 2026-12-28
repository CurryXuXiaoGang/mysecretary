import { Language } from '../i18n/language';

// 汇报格式「· 名称 · 时间」是系统提示词规定的，两种语言相同
const REPORT_LINE = /^·\s.+·.*\d{1,2}[:：]\d{2}/m;

// 回复里是不是在声称任务已经办好：完成态的说法，或汇报格式的清单行。
// 只用来在「这一轮没有成功调用任何工具」时拦住编造的成功，见 streamChat。
// 说已经记进飞书或笔记（插件能力）：「记到飞书了」「存进笔记了」「这次存上了」；「没存上」「还没记到飞书」这类否定不算。
// 联网搜索和只查询过的回合也认这几条，因为它们点名了飞书、笔记或"存上"
const ZH_SAVED_NOTE: RegExp[] = [
  /(?<!没|未)(?:记|存|保存)(?:到|进|在)[^，。！？；\n]{0,6}?(?:飞书|笔记)[^，。！？；\n]{0,4}?了/,
  /(?<!没|未)存上了/,
  /保存好了/,
];
// 普通回合（没有任何工具调用成功）才认的宽泛说法：「记在日历上了」「已保存」。
// 查询之后说「你的会已经记在日历上了」是在说现状，不能拦
const ZH_SAVED_ANY: RegExp[] = [/(?<!没|未)(?:记|存|保存)(?:到|进|在)[^，。！？；\n]{0,12}?了/, /已经?保存/];
// 说已经清理、清空、清除、重置了数据（测试账户的 reset_test_account）；「没清空」这类否定不算
const ZH_RESET_CLAIMS: RegExp[] = [
  /(?<!没|未|不)(?:清理|清空|清除|清掉|重置)(?:好|完|干净)?了/,
  /已经?(?:为你|帮你|给你)?(?:清理|清空|清除|重置)/,
];
// 补记类说法：「补上了」「补好了」；「还没补上了」这类否定不算
const ZH_BACKFILLED = /(?<!没|未|没有)补(?:上|好|录好|记好)了/;
// 「删掉了」「挪到19点了」：同一小句里前面有「没、未、能、可以」的是否定或教用法
const ZH_NEGATION = '没|未|能|可以';
// 查询之后再排除说现状、说用户自己做过的话：「之前就删掉了」「你昨天删掉了」（「帮你删掉了」不算）
const ZH_STATUS = `${ZH_NEGATION}|已经|之前|上次|早就|(?<![帮为给])你`;
const zhNotAfter = (excluded: string): string => `(?<!(?:${excluded})[^，。！？；,\\n]{0,8})`;
const zhDeleted = (excluded: string): RegExp => new RegExp(`${zhNotAfter(excluded)}删掉了(?!的)`);
const ZH_MOVED_TO = '(?:挪|移)(?:到|至)[^，。！？；,\\n]{1,12}了(?!的)';
// 查询之后，「挪到」「排好了」要读得出是秘书自己做的：带「帮你」，或回复开头就是「已挪到」「好的，挪到」
const ZH_FOR_YOU = `${zhNotAfter(ZH_NEGATION)}(?:帮你|为你|给你)[^，。！？；\\n]{0,16}`;
// 回复开头的「已挪到…」（可以没有「了」）
const ZH_MOVED_AT_START = /^\s*(?:好的?[，,!！\s]*)?已经?(?:挪|移)(?:到|至)/;
const ZH_MOVED_BY_ME: RegExp[] = [
  new RegExp(`${ZH_FOR_YOU}${ZH_MOVED_TO}`),
  ZH_MOVED_AT_START,
  new RegExp(`^\\s*(?:好的?[，,!！\\s]*)?${ZH_MOVED_TO}`),
  new RegExp(`${ZH_FOR_YOU}排好了`),
  /(?:排好了|挪好了)\s*[✓✔☑✅]/,
];
const ZH_CLAIMS_OTHER: RegExp[] = [
  ZH_BACKFILLED,
  zhDeleted(ZH_NEGATION),
  ZH_MOVED_AT_START,
  new RegExp(`${zhNotAfter(ZH_NEGATION)}${ZH_MOVED_TO}`),
  // 必须带「已」或「都」，问句和「目标完成」不算；「已标完成的」是在指那些任务
  /(?<!没|未|没有)(?:已经?|都)标(?:记)?(?:成|为)?(?:了)?(?:已)?完成(?!的)/,
  /排好了|安排好了|排妥/,
  ...ZH_RESET_CLAIMS,
  ...ZH_SAVED_NOTE,
  /(?:创建|建|记|改|调整|挪|删|安排|写进|写入|加进|加到)好了/,
  /(?:都|已)(?:写进|写入|加到|加进)(?:了)?(?:日程|日历|任务)/,
  // "点那一条就能删了"是在教用户怎么删，不算说已经删了
  /(?<!能|可以)(?:删了|删除了)|记完了|标记完成/,
  REPORT_LINE,
];
// 普通回合：「已经+动词」不要求有「帮你/为你/给你」（宽泛匹配）
const ZH_DID_ANYONE = /已经?(?:为你|帮你|给你)?(?:排|安排|创建|建立|写入|写进|添加|加入|记下|记了|删除|删了|修改|改了|调整|挪了|标记)/;
// 联网搜索成功的回合：问答回复里常有「官方已经安排在 12 月 25 日开票」，没有「帮你/为你/给你」的「已(经)＋动词」不算声称办好
const ZH_DID_BY_ME = /已经?(?:为你|帮你|给你)(?:排|安排|创建|建立|写入|写进|添加|加入|记下|记了|删除|删了|删掉|修改|改了|调整|挪了|挪到|标记)/;
const ZH_CLAIMS: RegExp[] = [...ZH_CLAIMS_OTHER, ...ZH_SAVED_ANY, ZH_DID_ANYONE];
const ZH_CLAIMS_AFTER_SEARCH: RegExp[] = [...ZH_CLAIMS_OTHER, ZH_DID_BY_ME];

// 英文：第一人称的完成态最可靠；被动的完成态和一两个词的简短回复也算（模型发短信式回复常常只写 "Deleted ✓"）。
// 单独的 scheduled / created 在英文里也是形容词，"You have 3 tasks scheduled today" 是查询结果，不能单独匹配。
const EN_DONE = 'saved|scheduled|created|added|booked|deleted|removed|cancel(?:l)?ed|updated|rescheduled|moved|marked|set up|cleared|wiped|reset';
// 第一人称的完成态：最可靠，联网搜索之后和只查询过的回合也只认这几条
const EN_FIRST_PERSON: RegExp[] = [
  new RegExp(`\\bI(?:'ve| have)\\s+(?:(?:just|now|already)\\s+|gone ahead and\\s+)*(?:${EN_DONE})\\b`, 'i'),
  new RegExp(`\\b(?:I|we)\\s+(?:(?:just|already)\\s+)?(?:${EN_DONE})\\b`, 'i'),
  /\b(?:you're|you are) all set\b|\ball set\b/i,
];
// 联网搜索成功的回合：网页摘要里常有被动句（"Tickets have been scheduled..."）和简短说法，只认第一人称和清单行
const EN_CLAIMS_AFTER_SEARCH: RegExp[] = [...EN_FIRST_PERSON, REPORT_LINE];
const EN_DONE_WORD = 'saved|done|deleted|removed|cleared|gone|cancel(?:l)?ed|undone|reverted|completed|rescheduled|moved|updated|added|created|scheduled|wiped|reset';
const EN_ACTION_VERB = 'delete|remove|cancel|undo|revert|roll back|schedule|add|create|move|reschedule|update|mark';
const EN_ACTION_ING = 'deleting|removing|cancel(?:l)?ing|undoing|reverting|rolling back|scheduling|adding|creating|moving|rescheduling|updating';
const EN_SUBJECT = 'task|meeting|event|appointment|reminder';
// 带条件的许诺（"I'll add it once you confirm the time"）是在等用户补信息，不是答应了却没动手
const EN_NOT_CONDITIONAL = "(?![^.!?\\n]*\\b(?:once|if|when|whenever|after|as soon as|unless|until|before)\\b)";
// 一两个词的简短回复（模型发短信式回复常常只写 "Deleted ✓"）；这几条本身就是明确的完成说法
const EN_TERSE: RegExp[] = [
  // 一句话开头的完成词，后面是标点、破折号、对勾或结束："Done!"、"Done — ..."、"Deleted ✓"、"Got it, removed."
  // 后面直接接别的词的不算（"Scheduled for 3pm"、"Cancelled tasks are hidden"）
  new RegExp(`^\\s*(?:(?:got it|ok(?:ay)?|sure|alright|all right|yep|yes)[,!.:]?\\s+)?(?:${EN_DONE_WORD})(?=\\s*(?:[!.,:;—–]|-\\s|$)|\\s+[✓✔☑✅])`, 'im'),
  /[✓✔☑✅]/,
  // 句首的「Deleted <名称>」；"Deleted tasks can be restored" 这类说明不算
  /^\s*(?:(?:got it|ok(?:ay)?|sure|done)[,!.:]?\s+)?deleted\s+(?!(?:tasks?|items?|events?|ones?|by)\b)\S/im,
  /^\s*(?:deleted|removed|cleared|cancel(?:l)?ed|reverted)\s+(?:the|your|that|it|all|those|this)\b/im,
  // 「Saved to Feishu.」「Saved it to your notes」：说已经存进插件
  /^\s*(?:(?:got it|ok(?:ay)?|sure|done)[,!.:]?\s+)?saved\s+(?:it\s+|this\s+|that\s+)?(?:to|in|into)\b/im,
];
const EN_CLAIMS: RegExp[] = [
  ...EN_CLAIMS_AFTER_SEARCH,
  new RegExp(`\\b(?:has|have) been (?:${EN_DONE})\\b`, 'i'),
  ...EN_TERSE,
  // 「2 meetings are set」：查询回合里是现状，只在没调工具时认
  /^\s*\d+\s+[a-z]+(?:\s+in\s+[a-z]+)?\s+(?:are|is)\s+set\b/im,
  /\b(?:it|that|they|everything)(?:'s|\s+is|\s+are)\s+(?:now\s+)?(?:gone|removed|deleted|cleared|undone|reverted)\b/i,
  new RegExp(`\\b(?:${EN_SUBJECT})s?\\s+(?:(?:is|are|was|were)\\s+(?:now\\s+)?(?:gone|removed|deleted|cleared|cancel(?:l)?ed)|deleted|removed|cancel(?:l)?ed)\\b`, 'i'),
  // 说了要办、要查，却没有调用工具：这一轮就结束了，用户什么也等不到
  new RegExp(`\\b(?:I'll|I will|I'm going to|I am going to|going to)\\s+(?:go ahead and\\s+)?(?:${EN_ACTION_VERB})\\b${EN_NOT_CONDITIONAL}`, 'i'),
  new RegExp(`^\\s*(?:(?:ok(?:ay)?|sure|alright|got it),?\\s+)?(?:${EN_ACTION_ING})\\b${EN_NOT_CONDITIONAL}`, 'im'),
  new RegExp(`\\blet me\\s+(?:check|look(?:\\s+up)?|pull up|see|find|${EN_ACTION_VERB})\\b${EN_NOT_CONDITIONAL}`, 'i'),
];

// 撤销的完成态说法；不靠文字豁免，而是看本轮有没有真的调用过 undo_last_change（见 streamChat）
const ZH_UNDO = /撤销过(?:了|的)?|撤销(?:好|掉|完)?了|已经?(?:为你|帮你|给你)?撤销|撤回好了|已经?撤回|改回去了|已经?(?:为你|帮你|给你)?恢复(?:了|好|原样)/;
const EN_UNDO = new RegExp(
  [
    "\\bI(?:'ve| have)\\s+(?:(?:just|now)\\s+)?(?:undone|undid|reverted|rolled back|restored)\\b",
    '\\bI\\s+(?:undid|reverted|rolled back|restored)\\b',
    '\\b(?:has|have) been (?:undone|reverted|rolled back|restored)\\b',
    '\\ball reverted\\b',
    '^\\s*(?:Reverted|Undone|Rolled back)\\b',
    '\\bundo (?:complete|completed|done|successful)\\b',
    "\\b(?:that|it|everything)(?:'s|\\s+is|\\s+has been|'s been)\\s+(?:undone|reverted|rolled back)\\b",
    '\\bchanges?\\s+(?:(?:have been|were|are|is)\\s+)?(?:reverted|undone|rolled back)\\b',
    "\\bI(?:'ve| have)\\s+rolled\\b.*\\bback\\b",
  ].join('|'),
  'im',
);

// "插件里的内容没法撤销了"：上一次只动了插件里的内容时，规则要秘书这样如实说、不去调用撤销工具（系统提示词第 12 条）。
// 去掉这样的半句再判断；不说是插件的"不能撤销了"照旧要先调用工具问过才算数
const ZH_PLUGIN_CANNOT_UNDO = /插件[^，。！？\n撤]*(?:不能|没法|无法|没办法)撤(?:销|回)(?:了|的)?/g;

export function claimsUndoChange(text: string, language: Language = 'zh'): boolean {
  return language === 'en' ? EN_UNDO.test(text) : ZH_UNDO.test(text.replace(ZH_PLUGIN_CANNOT_UNDO, ''));
}

// 问句不算声称办好（「要都标完成吗？」），判断前去掉。句子按标点、对勾、波浪号、破折号切开
const SENTENCE_END = /(?<=[。！!？?；;\n✓✔☑✅～~—–]|\.\s)/;
const IS_QUESTION = /[？?]\s*$|吗[。！!，,\s]*$/;
// 整句都在问：开头是「要…」「should I…」，或句中有「要不要」
const ASKING = /^\s*(?:(?:好的?|那|got it|ok(?:ay)?)[，,!！\s]*)?(?:要|需要|是否|用不用|should\b|shall\b|do you\b|would you\b|want\b)|要不要|是否/i;
// 「……，可以吗？」这种尾巴问的是前半句；前半句有「了」的是先说办好了再客气一句
const TAG = /^\s*(?:(?:可以|行|好|对)(?:吗|不)|好不好|(?:ok|okay|right)\b|is that ok)/i;

function withoutQuestions(text: string): string {
  return text
    .split(SENTENCE_END)
    .map((sentence) => {
      if (!IS_QUESTION.test(sentence)) return sentence;
      if (ASKING.test(sentence)) return '';
      // 只去掉问的那一段（逗号或中文后的空白之后）
      const parts = sentence.split(/(?<=[，,]|[\u4e00-\u9fff](?=\s))/);
      const question = parts.pop()!;
      const said = parts.join('');
      return TAG.test(question) && !said.includes('了') ? '' : said;
    })
    .join('');
}

export function claimsOtherChange(text: string, language: Language = 'zh', afterSearch = false): boolean {
  let patterns: RegExp[];
  if (language === 'en') {
    patterns = afterSearch ? EN_CLAIMS_AFTER_SEARCH : EN_CLAIMS;
  } else {
    patterns = afterSearch ? ZH_CLAIMS_AFTER_SEARCH : ZH_CLAIMS;
  }
  const said = withoutQuestions(text);
  return patterns.some((p) => p.test(said));
}

// 这一轮只调用过查询之类的只读工具、没有成功调用任何修改任务的工具时，回复里还说办好了，同样不可信：
// 删除、撤销都要先查到任务，模型常常查完就直接回一句「Deleted ✓」。
// 但查询结果本来就可以贴「· 名称 · 时间」清单，也会说起已经不在的任务，所以这里只认明确的“我办好了”：
// 第一人称、一两个词的完成说法、对勾；不看清单行、被动句、状态句和“我这就去办”。
const ZH_AFTER_LOOKUP: RegExp[] = [
  ZH_DID_BY_ME,
  ZH_BACKFILLED,
  zhDeleted(ZH_STATUS),
  ...ZH_MOVED_BY_ME,
  /记完了/,
  // 只认句首、没有主语的「已标完成」；查询后说「会议已标完成」「晨跑 09:00，已标完成」「状态：已标记为完成」是在说现状
  /(?:^|[。；\n])\s*(?:都)?已经?标(?:记)?(?:成|为)?(?:已)?完成(?!的)/,
  ...ZH_RESET_CLAIMS,
  ...ZH_SAVED_NOTE,
  /(?:创建|建|记|改|调整|挪|删|写进|写入|加进|加到)好了/,
  /^\s*(?:好的?[，,]?\s*)?(?:删了|删除了)/m,
];

export function claimsChangeAfterLookup(text: string, language: Language = 'zh', afterSearch = false): boolean {
  let patterns: RegExp[];
  if (language === 'en') patterns = afterSearch ? EN_FIRST_PERSON : [...EN_FIRST_PERSON, ...EN_TERSE];
  else patterns = ZH_AFTER_LOOKUP;
  const said = withoutQuestions(text);
  return patterns.some((p) => p.test(said));
}

export function claimsTaskChange(text: string, language: Language = 'zh', afterSearch = false): boolean {
  return claimsOtherChange(text, language, afterSearch) || claimsUndoChange(text, language);
}

// 记住习惯之后回「记好了」「Noted」说的是习惯，不是任务
export function withoutHabitAck(text: string): string {
  return text.replace(/记(?:好|下|住)了/g, '').replace(/\b(?:saved|noted)\b/gi, '');
}

const EMPTY_REPLY_TEXTS: Record<Language, string> = {
  zh: '我这次没回出内容，你可以去日历看一下，或者再说一遍。',
  en: "I didn't manage to reply this time. Check your calendar, or say it again.",
};
export const emptyReplyText = (language: Language): string => EMPTY_REPLY_TEXTS[language];

const CORRECTION_PROMPTS: Record<Language, string> = {
  zh:
    '（系统提醒）你刚才没有调用任何工具就说事情已经办好了，但这样任务并没有真的创建、修改、删除或撤销。' +
    '请现在这样做：如果用户是要安排、修改、删除任务，立刻调用 create_task / decompose_task / update_task / delete_task 真正完成，成功之后再回复；' +
    '如果用户是要撤销上一次对任务的修改，调用 undo_last_change 回退，成功之后再回复；上一次只动了插件里的内容、没有动任务时不要调用它，如实说插件里的内容撤不了；' +
    '如果用户是要记笔记（比如记到飞书），调用对应插件的能力，成功之后再回复；' +
    '如果用户只是在询问情况，先调用 query_tasks 查一下，再如实回答。' +
    '如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。' +
    '不要重复你上一条的内容。' +
    '如果是插件的能力没有办成，如实告诉用户没有办成，不要改用任务工具代替。',
  en:
    '(System notice) You said the task was done without calling any tool, but nothing was actually created, changed, deleted or undone. ' +
    'Do this now: if the user wants to schedule, change or delete tasks, call create_task / decompose_task / update_task / delete_task right away and reply only after it succeeds; ' +
    'if the user wants to undo the last change to tasks, call undo_last_change and reply after it succeeds; ' +
    "if the last change was only inside a plugin and no task changed, don't call it: say honestly that what's in a plugin can't be undone; " +
    "if the user wants to save a note (e.g. to Feishu), call that plugin's capability and reply only after it succeeds; " +
    'if the user is only asking, call query_tasks first and then answer truthfully. ' +
    "If you were giving a preview and waiting for the user to confirm, give the preview again — don't say it's scheduled and don't create any tasks. " +
    'Do not repeat your previous message. ' +
    "If a plugin's capability didn't succeed, tell the user truthfully that it wasn't done — don't use task tools instead. Reply in English.",
};

const LOOKUP_CORRECTION_PROMPTS: Record<Language, string> = {
  zh:
    '（系统提醒）你这一轮只查询了任务，没有成功调用创建、修改、删除或撤销任务的工具，就说事情已经办好了，但任务并没有变化。' +
    '请现在这样做：如果用户是要删除、修改或安排任务，用查到的任务编号立刻调用 delete_task / update_task / create_task / decompose_task 真正完成，成功之后再回复；' +
    '如果用户是要撤销上一次对任务的修改，调用 undo_last_change，成功之后再回复；上一次只动了插件里的内容、没有动任务时不要调用它，如实说插件里的内容撤不了；' +
    '如果其实没有可以操作的任务，就如实说明。' +
    '如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。' +
    '不要重复你上一条的内容。',
  en:
    '(System notice) This turn you only looked tasks up — no create_task / update_task / delete_task / decompose_task / undo_last_change call succeeded — yet you said the change was done, so nothing actually changed. ' +
    'Do this now: if the user wants to delete, change or schedule tasks, call delete_task / update_task / create_task / decompose_task right away with the task id you found, and reply only after it succeeds; ' +
    'if the user wants to undo the last change to tasks, call undo_last_change and reply after it succeeds; ' +
    "if the last change was only inside a plugin and no task changed, don't call it: say honestly that what's in a plugin can't be undone; " +
    'if there is genuinely nothing to act on, say so plainly. ' +
    "If you were giving a preview and waiting for the user to confirm, give the preview again — don't say it's scheduled and don't create any tasks. " +
    'Do not repeat your previous message. Reply in English.',
};

const HONEST_FAILURE_TEXTS: Record<Language, string> = {
  zh: '这次我没有真的操作成功，你的任务还没有变化。你再说一遍，我重新来。',
  en: "I couldn't actually do that this time, so your tasks haven't changed. Please say it again and I'll redo it.",
};

export const correctionPrompt = (language: Language): string => CORRECTION_PROMPTS[language];
export const lookupCorrectionPrompt = (language: Language): string => LOOKUP_CORRECTION_PROMPTS[language];
export const honestFailureText = (language: Language): string => HONEST_FAILURE_TEXTS[language];

const RESET_HINTS: Record<Language, string> = {
  zh: '如果用户是要清理、清空或重置测试数据，调用 reset_test_account，成功之后再回复。',
  en: 'If the user wants the test data cleared or reset, call reset_test_account and reply only after it succeeds.',
};
export const resetCorrectionHint = (language: Language): string => RESET_HINTS[language];
