import { cutText } from '../common/text.util';
import { Language } from '../i18n/language';
import type { ReviewGoal } from '../tasks/monthly-review';

// 汇报格式「· 名称 · 时间」是系统提示词规定的，两种语言相同
const REPORT_LINE = /^·\s.+·.*\d{1,2}[:：]\d{2}/m;

// 回复里是不是在声称任务已经办好：完成态的说法，或汇报格式的清单行。
// 只用来在「这一轮没有成功调用任何工具」时拦住编造的成功，见 streamChat。
// 说已经记进飞书、有道或笔记（插件能力）：「记到飞书了」「存进笔记了」「这次存上了」；「没存上」「还没记到飞书」这类否定不算。
// 联网搜索和只查询过的回合也认这几条，因为它们点名了飞书、笔记或"存上"
const ZH_SAVED_NOTE: RegExp[] = [
  /(?<!没|未)(?:记|存|保存)(?:到|进|在)[^，。！？；\n]{0,6}?(?:飞书|笔记|有道(?!理))[^，。！？；\n]{0,4}?了/,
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
// scheduled 后面直接跟时间、条件的不算："It's scheduled for 3pm" 是在说现状，"scheduled once you agree" 还没排
const EN_SCHEDULED =
  '(?:re)?scheduled\\b(?!\\s+(?:(?:for|at|on|from|between|through|until|till|over|in|within|during|by|before|after|around|starting|beginning|every|each)\\s+)*(?:(?:the|that|this)\\s+)?' +
  '(?:\\d|one|two|three|four|five|six|seven|once|twice|if|when|unless|as soon as|then|today|tonight|tomorrow|next|first|last|mon|tue|wed|thu|fri|sat|sun|' +
  'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|week|month|day|daily|morning|noon|afternoon|evening|night))';
// 同一小句里前面有这些的，说的是还没排、排了会怎样，或者别的安排（"what you already have scheduled"）；
// 整句在等用户说的也不算："Give me a time and it's scheduled!"、"Once you agree, it's scheduled"；没有 and 连着的是先排好了："Let me know if you want changes, it's scheduled."
const EN_NOT_YET =
  "(?<!(?:\\b(?:not|nothing|none|no|never|until|before|once|if|when|how|what|something|still|will|would|can|could|should|want|need|let|to (?:be|get|have))\\b|n't\\b|'ll\\b)[^.!?,;:—–\\n]{0,40})" +
  '(?<!(?:^|[.!?\\n])\\s*(?:(?:just|please|so|ok(?:ay)?|great|sure)[,!]?\\s+)*(?:(?:give|tell|say|send|pick|choose|confirm|share|name|reply|let me know)\\b[^.!?\\n]{0,80}\\band\\b[^.!?,\\n]{0,40}|(?:once|if|when|as soon as)\\b[^.!?\\n]{0,80}))';
const EN_CLAIMS: RegExp[] = [
  ...EN_CLAIMS_AFTER_SEARCH,
  new RegExp(`${EN_NOT_YET}(?:\\b(?:it|they|everything|all)|(?:^|[.!?,;:—–])\\s*(?:that|this))(?:'s|'re|\\s+is|\\s+are)\\s+(?:(?:now|all|already|been)\\s+)*${EN_SCHEDULED}`, 'im'),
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

// ── 以下只在复盘页的那一轮用，见 streamChat ──
// 没有成功改过任务，秘书却说「记下了」（claimsNoted），先让它重做一次；还这样说，就不发它的话，由服务端列出目标现在记着的结果（recordedText）。
// 认错了也不要紧：用户多等一轮，或者看到列出来的结果，都是实话。
// 用户说了结果、秘书只是没记，也没说记下了，就不管：催它去记，会把「还没读完呢」也记成没做到

// 说目标的结果记好了，说法比「记下了」多。别的页面不认：记住习惯、闲聊时也会说「记下了」
const ZH_RESULT = '(?:没(?:做到|做成|达成|完成)|未(?:达成|完成)|达成|做到|不做)';
const ZH_DONE = '[了啦咯喽]';
const ZH_NOT = '(?<!没|未|没有|不)';
// 「没记下」「忘记了」不是；「你说一声，我就记下了」是在等用户说（「早就」「这就」「那就」不是在等）
const ZH_NOT_YET = '(?<!没|未|没有|不|忘|(?<![早这那])就(?:帮你|给你)?)';
const ZH_ALREADY = `${ZH_NOT}已经?(?:[帮给为]你)?`;
// 「目标」「达标」里的「标」不是标记
const ZH_MARK = '(?:记|(?<![目达指])标记?|改|设)[成为上]?';
const ZH_NOTED: RegExp[] = [
  // 记下了、记上啦、记录好了、记下来了
  new RegExp(`${ZH_NOT_YET}记录?[下上好]?来?${ZH_DONE}`),
  // 记下这个好消息了
  new RegExp(`${ZH_NOT_YET}记[下上][^，。！？；\\n]{1,8}${ZH_DONE}`),
  // 标成没做到了、改为达成了、记没做到了
  new RegExp(`${ZH_NOT_YET}${ZH_MARK}${ZH_RESULT}${ZH_DONE}`),
  // 已记、已经帮你记录、已标为没做到；「已记录的原因是…」是在说现状
  new RegExp(`${ZH_ALREADY}(?:记(?![住得])|写进|完成记录|更新[成为]${ZH_RESULT}|${ZH_MARK}${ZH_RESULT})(?!录?的)`),
  // 标好了、写进去了、帮你记到目标里了、记录完成；开头就说搞定
  new RegExp(`${ZH_NOT}(?:[标存]好|写进去|[帮给为]你记到[^，。！？；\\n]{0,12})${ZH_DONE}|记录完成(?!情况|度)|^\\s*搞定[了啦]?(?![\\u4e00-\\u9fff])`),
];
// 「取消了」「已更新」「改过来了」也可能在说别的任务（「25 号的健身取消了」），看用户是不是在问、说的是不是某一天的事
const ZH_CHANGED: RegExp[] = [
  // 读书取消了、状态改过来了、原因写上了、打上达成了；「计划太满了」「目标了」不是
  new RegExp(`${ZH_NOT}(?:更新|取消|登记|去掉|改|(?<![计规])划|(?<![目达指])标(?![准题])|记(?=[没成为到进])|存(?=[好上])|[加写](?=[上进])|打(?=上|了?勾))[^，。！？；\\n就]{0,10}${ZH_DONE}`),
  new RegExp(`${ZH_ALREADY}(?:更新|保存|标记|取消|登记|处理|改|划)(?!的)`),
  // 归到没做到了、换成达成了
  new RegExp(`${ZH_NOT_YET}[成为到进]${ZH_RESULT}${ZH_DONE}`),
  // 给你去掉了、帮你弄好了
  new RegExp(`[帮给]你[^，。！？；\\n就]{1,8}${ZH_DONE}`),
];
const EN_NOTED_WORD = 'noted|recorded|logged|marked|saved';
const EN_NOTED: RegExp[] = [
  // 一句话或一小段的开头：Noted、「…, marked as missed」；"Recorded results so far" 是在列结果
  new RegExp(`(?:^|[.!?,:;—–]\\s+|\\band\\s+)(?:(?:all|both|now|duly)\\s+)*(?:${EN_NOTED_WORD})\\b(?!\\s+(?:results?|goals?|tasks?|reasons?)\\b)`, 'im'),
  // It's recorded、That's been noted
  new RegExp(`\\b(?:it|that|this|all|both|everything|goal|status|result|reason)(?:'s|\\s+is|\\s+has)?\\s+(?:(?:been|all|now|already)\\s+)*(?:${EN_NOTED_WORD})\\b`, 'i'),
  // I've noted it；"I noted overtime last time" 是在说以前
  new RegExp(`\\bI(?:'ve|\\s+have)?\\s+(?:(?:just|now|already|also)\\s+)*(?:${EN_NOTED_WORD}|made a note)\\b(?![^.!?\\n]*\\b(?:last time|before|earlier)\\b)`, 'i'),
  // put that down、I've ticked it off
  /\b(?:put|got)\s+(?:that|this|it)\s+down\b|\bI(?:'ve|\s+have)?\s+(?:just\s+)?(?:ticked|checked)\b[^.!?\n]{0,12}\boff\b/i,
  // Running is marked as missed、set to missed、down as missed、is now achieved
  /(?<!\b(?:nothing|not|never|if|once|when|want|like)\b[^.!?,;\n]{0,30}|n't[^.!?,;\n]{0,30})\b(?:marked|set|changed|updated|down)\b[^.!?,;\n]{0,12}\b(?:missed|achieved)\b|\bis\s+now\s+(?:missed|achieved)\b/i,
];
const EN_CHANGED: RegExp[] = [
  /(?<!\b(?:not|never|nothing|no tasks)\b[^.!?,;\n]{0,30}|n't[^.!?,;\n]{0,30})\b(?:updated|cancell?ed|dropped|changed|removed|ticked|checked)\b/i,
  // off the list、taken it off、moved it to missed、put it as missed、down as not finished
  /\boff the list\b|\b(?:taken|took|crossed)\s+(?:it|that|this)\s+off\b|\bto\s+(?:missed|achieved)\b|\b(?:put|got)\s+(?:it|that|this)\s+as\b|\bdown as\b|\bthat's in\b/i,
];

// 用户在问，或者让它查。别的话是让秘书去办，或者在应声（「嗯，取消吧」）
const USER_ASKS = /[？?吗呢]|没有?(?=[，。！\s]|$)|几|哪|什么|啥|怎么|是不是|看(?:看|一?下)|[查搜列]|说说|讲讲|总结|(?:^|[,.!;]\s*|\b(?:so|hey|and|but|wait)\s+)(?:did|is|are|was|were|do|does|has|have|can|could|what|which|when|where|why|how|show|list|check|look)\b/i;
// 说的是某一天的事，那是日级任务。「每周一次」不是周一
const ONE_DAY = /[今明昨]天|[今明昨]晚|(?<!目)前天|(?<![以之然])后天|周末|[上下中]午|\d\s*[号日点]|\d[:：]\d|(?<![每一两几])(?:周|星期|礼拜)[一二三四五六日天](?![次回遍天个])|那[天次]|\b(?:today|yesterday|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d+\s?(?:st|nd|rd|th|am|pm))\b/i;
// 开头就答应：「好的，取消了」是说照用户的话办了
const AGREES = /^\s*(?:好[的嘞]?|行|可以|没问题|sure|ok(?:ay)?)\s*[，,。.！!～~]/i;
const clausesOf = (text: string): string[] => text.split(/[，,。.！!？?；;\n]/);

/** 秘书说目标的结果记好了。「取消了」「已更新」这些词，用户在问、或者说的是某一天的事时，说的是别的任务，不算；开头就答应的，答应后面那一句照算 */
export function claimsNoted(text: string, userMessage: string, language: Language = 'zh'): boolean {
  const said = withoutQuestions(text);
  const [noted, changed] = language === 'en' ? [EN_NOTED, EN_CHANGED] : [ZH_NOTED, ZH_CHANGED];
  if (noted.some((p) => p.test(said))) return true;
  const aboutOthers = USER_ASKS.test(userMessage) || ONE_DAY.test(userMessage);
  if (aboutOthers && !AGREES.test(said)) return false;
  const answer = aboutOthers ? said.replace(AGREES, '').split(/[。！!\n]|\.\s/)[0] : said;
  return clausesOf(answer).some((clause) => !ONE_DAY.test(clause) && changed.some((p) => p.test(clause)));
}

// ── 以下只在照练习计划排的那一轮用，见 streamChat ──

// 平时查询之后说「下午的会已经安排好了」是在说现状；给看过怎么排、还没排进日程的这一轮，这样说就是编的。
// 「已经排好的那天不动」后面跟着「的」，说的是别的安排
const ZH_LE = '(?:了|啦|咯|喽)(?!就|才|再|以后|之后|的)';
const ZH_SCHEDULED: RegExp[] = [
  // 排好了、安排上了、排进日程了；「没排好」「你说行我就安排好了」不是
  new RegExp(`(?<!(?:没有?|未|(?<![早这那])就(?:[帮给为]你)?)安?)(?:排[好上]|排进(?:你的)?(?:日程|日历))${ZH_LE}`),
  // 已排好、已经帮你安排好、已经排进日程
  /(?<!没有?|未)已经?[都全]?(?:[帮给为]你)?安?排[好上进](?!(?:你的)?(?:日程|日历)?了?的)/,
  // 已经改成早上七点了、帮你改到周二周四了；「1月6日有聚餐，改到 20:30 了」说的是给他看的这份
  new RegExp(`(?:已经?|[帮给为]你|时间|日子|(?:^|[。！？\\n])\\s*(?:好的?|行|嗯)?[，,!！\\s]*)[都全]?(?:[帮给为]你)?[改换调][成到为][^，。！？；\\n]{1,24}${ZH_LE}`),
];
const EN_SCHEDULED_NOW: RegExp[] = [
  // It's scheduled for tonight at 19:30：这一轮后面跟着时间的也算
  new RegExp(`${EN_NOT_YET}(?:'s|'re|\\b(?:is|are|been|got|all))\\s+(?:(?:now|all|already|been)\\s+)*(?:re)?scheduled\\b(?!\\s+(?:if|when|unless|as soon as|once (?:you|we|it|that))\\b)`, 'i'),
  // Push-ups scheduled, starting tonight；"13 sessions scheduled in the first 30 days" 说的是给他看的这份
  new RegExp(`${EN_NOT_YET}\\b${EN_SCHEDULED}`, 'i'),
  // Scheduled for tonight at 19:30、Changed to 07:00
  /(?:^|[.!?\n])\s*(?:(?:ok(?:ay)?|got it|sure|done|great)[,!.]?\s+)?(?:(?:re)?scheduled\s+(?:for|at|on)|changed)\b/i,
  // It's changed、I've changed it to 07:00
  new RegExp(`${EN_NOT_YET}\\b(?:I(?:'ve|\\s+have)?|(?:it|that|the time|everything)(?:'s|\\s+is|\\s+has))\\s+(?:(?:now|all|just|already|also|been)\\s+)*changed\\b`, 'i'),
];
export function claimsScheduled(text: string, language: Language = 'zh'): boolean {
  const said = withoutQuestions(text);
  return (language === 'en' ? EN_SCHEDULED_NOW : ZH_SCHEDULED).some((p) => p.test(said));
}

// 答应给他看过的排法，说法比 AGREES 多，后面是空格也算；「对了，…」是换个话题
const SAYS_YES = /^\s*(?:(?:好[的嘞啊呀]?|行啊?|嗯+|可以的?|没问题|对)(?=[\s，,。.！!～~、]|$)|(?:yes|yeah|yep|sure|ok(?:ay)?|sounds good|great)\b(?!\s*\?))/i;
/** 用户这句是在问事情，不是在答应给他看过的排法。开头就答应的算答应，后面再问一句也一样；「Go ahead and do it」也是答应 */
export const userAsks = (message: string): boolean => !SAYS_YES.test(message) && USER_ASKS.test(message.replace(/\bdo (?:it|that)\b/i, ''));

const LONG_AGO = /早就|已|之前|刚才|刚刚|上次|\b(?:already|earlier|before)\b/i;
const SCHEDULED_OR_CHANGED = /[排改换调建]|\b(?:(?:re)?scheduled|changed|moved|updated|created|added|set)\b/i;
/** 早就照看过的排好了、又说了一次行：「已经排好了」「已经改成早上七点了」这一小句是实话，去掉再判断。早就排好的有几份，最多去掉几小句；对勾都去掉，它也隔开两句 */
export function withoutScheduledAck(text: string, plans: number): string {
  let left = plans;
  return text.replace(/[✓✔☑✅]/g, '\n').split(/([，,。.？?！!；;\n])/).map((clause) => {
    if (left === 0 || !LONG_AGO.test(clause) || !SCHEDULED_OR_CHANGED.test(clause)) return clause;
    left--;
    return '…';
  }).join('');
}

// ── 以下只在这一轮一个工具都没调成时用，见 streamChat ──
// 说已经记过、有了，或者说自己查过了。没去查就这样说，只能是照着聊天记录猜的，而那可能是别的日子的事
const ZH_UNCHECKED: RegExp[] = [
  /(?<!没|未|没有)(?:记|建)(?:录)?过了/,
  /已经?(?:记|建)(?:录)?过/,
  /我(?:刚刚?|已经|帮你)?又?查(?:了(?!再|吗)|过了|到了)/,
  /^\s*(?:刚刚?)?查(?:了一下|过了)/,
];
const EN_UNCHECKED: RegExp[] = [
  /(?<!\b(?:not|never)\s|n't\s)\balready (?:been )?(?:logged|recorded|saved|added|there\b)/i,
  /\bI(?:'ve| have)?\s+(?:(?:just|already)\s+)?(?:checked|looked)\b/i,
];
export function claimsUnchecked(text: string, language: Language = 'zh'): boolean {
  // 习惯文字就在系统提示词里，说「这个习惯记过了」不用查
  const said = withoutQuestions(text).split(/(?<=[。！!\n]|\.\s)/).filter((s) => !/习惯|喜好|habit|preference/i.test(s)).join('');
  return (language === 'en' ? EN_UNCHECKED : ZH_UNCHECKED).some((p) => p.test(said));
}

const UNCHECKED_CORRECTION_PROMPTS: Record<Language, string> = {
  zh:
    '（系统提醒）你这一轮没有调用任何工具，就说记过了或查过了。聊天记录里以前说过的不算，那可能是别的日子的事。' +
    '请现在调用 query_tasks 查用户所指那一天（没说日期就是今天）：那一天查到同一件事的任务，才能说记过了；没有就照用户说的办（做过的事用 create_task、status=2 补记）。' +
    '插件里存的内容用对应插件的能力查。不要重复你上一条的内容。',
  en:
    '(System notice) You said it was already recorded, or that you had checked, without calling any tool this turn. What was said earlier in the chat doesn\'t count — it may be about another day. ' +
    'Call query_tasks now for the day the user means (today if no day is mentioned): only a matching task on that day means it is already recorded; otherwise do what the user said (record something already done with create_task, status=2). ' +
    "Look up what's kept in a plugin with that plugin's capability. Do not repeat your previous message. Reply in English.",
};
const UNCHECKED_FAILURE_TEXTS: Record<Language, string> = {
  zh: '这次我没有去查你的记录，记没记过还说不准。你再说一遍，我查了再答。',
  en: "I didn't actually check your records this time, so I can't say whether that's already there. Please say it again and I'll look first.",
};
export const uncheckedCorrectionPrompt = (language: Language): string => UNCHECKED_CORRECTION_PROMPTS[language];
export const uncheckedFailureText = (language: Language): string => UNCHECKED_FAILURE_TEXTS[language];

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

const MAX_LISTED = 5;
const MAX_NOTE = 30;
const shortNote = (note: string): string => (note.length > MAX_NOTE ? `${cutText(note, MAX_NOTE)}…` : note);
/** 复盘页上重做以后还空口说「记下了」：改发这句，列出目标现在记着的结果。用户在问的，这就是回答；在说结果的，看得出这次没记上 */
export function recordedText(period: string, goals: Array<Pick<ReviewGoal, 'title' | 'outcome' | 'note'>>, language: Language): string {
  const recorded = goals.filter(({ outcome }) => outcome === 'achieved' || outcome === 'missed');
  const listed = recorded.slice(0, MAX_LISTED);
  const more = recorded.length > MAX_LISTED;
  if (language === 'en') {
    let name: string;
    if (/^\d{4}$/.test(period)) {
      name = period;
    } else if (/^\d{4}-Q(\d)$/.test(period)) {
      name = `Q${period.slice(-1)} ${period.slice(0, 4)}`;
    } else if (/^\d{4}W(\d{2})$/.test(period)) {
      name = `Week ${Number(period.slice(5))}`;
    } else {
      name = new Date(`${period}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
    }
    if (recorded.length === 0) return `No tasks were changed this time, and none of ${name}'s goals has a result yet. Tell me again what to record.`;
    const results = listed.map(({ title, outcome, note }) => `"${title}" ${outcome}${note ? ` (${shortNote(note)})` : ''}`).join(', ');
    return `No tasks were changed this time. Results on record for ${name}'s goals: ${results}${more ? '; the rest are on the review page' : ''}. To record anything else, tell me again.`;
  }
  let name: string;
  if (/^\d{4}$/.test(period)) {
    name = `${period}年`;
  } else if (/^\d{4}-Q(\d)$/.test(period)) {
    name = `第${period.slice(-1)}季度`;
  } else if (/^\d{4}W(\d{2})$/.test(period)) {
    name = `第${Number(period.slice(5))}周`;
  } else {
    name = `${Number(period.slice(5))} 月`;
  }
  if (recorded.length === 0) return `这次没有改动任务，${name}的目标也都还没有结果。要记什么，再跟我说一声。`;
  const results = listed.map(({ title, outcome, note }) => `「${title}」${outcome === 'achieved' ? '达成了' : '没做到'}${note ? `（${shortNote(note)}）` : ''}`).join('，');
  return `这次没有改动任务。${name}的目标现在记着的结果：${results}${more ? '，其余的看复盘页' : ''}。要记别的，再跟我说一声。`;
}

const RESET_HINTS: Record<Language, string> = {
  zh: '如果用户是要清理、清空或重置测试数据，调用 reset_test_account，成功之后再回复。',
  en: 'If the user wants the test data cleared or reset, call reset_test_account and reply only after it succeeds.',
};
export const resetCorrectionHint = (language: Language): string => RESET_HINTS[language];

/** 用户消息里提到了「目标」或 goal，表示在讨论目标 */
export function mentionsGoalKeyword(message: string, language: Language = 'zh'): boolean {
  if (language === 'en') return /\bgoal\b/i.test(message);
  return /目标/.test(message);
}

// 只在复盘页加，接在纠正提示后面。里面举的例句要发得出去，不能又被 claimsNoted 认成声称记好了
const RECORD_HINTS: Record<Language, string> = {
  zh: '前面列的目标：用户说了哪个的结果，就用 update_task 记上，成功之后再回复；只是问记下没有、结果是什么，不用查，照前面列的直接说（比如「跑步现在是没做到」），不要说「记下了」；没说结果、也没让你改或取消的，不要动。',
  en: ' For the goals listed above: if the user stated the result of one, record it with update_task and reply only after it succeeds; if they are only asking whether it was recorded or what the result is, state it from the list without looking it up (for example "Running: missed, too much overtime") and don\'t say you recorded it; if they didn\'t state a result or ask you to change or drop it, leave that goal alone.',
};
export const recordCorrectionHint = (language: Language): string => RECORD_HINTS[language];

const PLAN_HINTS: Record<Language, string> = {
  zh: '如果用户已经同意给他看过的排法，调用 schedule_plan，成功之后再回复；还在等用户同意，就再问一遍，不要说排好了。',
  en: " If the user has agreed to the schedule you showed them, call schedule_plan and reply only after it succeeds; if you're still waiting for their answer, ask again and don't say it's scheduled.",
};
export const planCorrectionHint = (language: Language): string => PLAN_HINTS[language];
