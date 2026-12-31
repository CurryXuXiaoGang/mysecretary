import type { Language } from '../i18n/language';

// 建议里有没有声称改过任务。不借用聊天的 claim-guard：它判断的是「这一轮有没有真的去办」，而正常的建议里到处是
// 「挪到早上」「已经排好的事」，用它会误删。拿不准的留下：提示词已经要求不这么写，误删掉的是用户花点数买的建议。
// 只说现状的句子（「跑步已经改到周六了」）停在一行的最后才算：正常的建议说完看到的，后面还有怎么改。

const C = '[^，,。！!？?；;：\\n]'; // 同一小句里的字
const START = '(?:^|[，,。！!？?；;：])\\s*';
const END = '[。！!]?\\s*$';
const FOR_YOU = '(?:帮|为|给|替)[你您]';
const OBJECT = `(?:(?:把|将)${C}{1,30}?)?`;
// 提示词让模型写「放到什么时段、减到几次、拆成多小」，声称改过时最可能用的也是这几个动作
const EDIT = '(?:改|挪|移|调整?|放|安?排|设置?|加|添加?|创建|新建|建|删除?|修改|更新|减|换|取消|拆分?|缩短|提前|固定)';
const DONE = '(?:了|好|到|在|至|成|为|进|入|掉)';
const MOVED = '(?:(?:改|挪|移|调整?|放|安?排|加|换|减|拆分?|缩短|提前|固定)(?:到|在|至|成|为|进|入)|写[进入])';
const TIMES = '了?\\s*[\\d一两二三四五六七八九十几多]+\\s*次';
// 主语是「你」的，说的是用户自己做过的事；「你的跑步」不是主语
const NOT_YOU = `(?<![你您](?!的)${C}{0,12})`;

const ZH: RegExp[] = [
  // 我（已经）（帮你）（把跑步）改到……了；「我帮你把跑步排到周六」没有「已」和「了」，是在提议
  `我(?=${C}*[已了])(?:已经?|都|也|刚[刚才]?|顺手|先|直接|又|另外|现在|这边)*(?:${FOR_YOU})?${OBJECT}${EDIT}${DONE}`,
  // 已帮你（把跑步）改……
  `已经?都?${FOR_YOU}${OBJECT}${EDIT}`,
  // 帮你把跑步挪到早上了
  `${START}都?(?=${C}*了)${FOR_YOU}${OBJECT}${EDIT}${DONE}`,
  // 已把跑步挪到早上、已将重复的任务删除。只认小句开头的，「这个月已经把大部分工作放在下午」说的是用户自己的安排
  `${START}已经?(?:把|将)${C}{1,30}?(?:${MOVED}|删[除掉])`,
  // 已创建 4 个跑步任务，先试两周。没提任务、日程的不算，「已经更新了简历」是用户做的；「已经添加到日历的事」是在说哪些事
  `${START}已经?(?:创建|新建|添加|删[除掉]|更新)(?![的过])(?:(?!的)${C})*(?:任务|日程|日历|提醒)(?![里中上]?的)`,
  // 跑步已经改到周六了。「已经改到早上的几件」是在说哪几件
  `${NOT_YOU}已经?(?:从${C}{1,12}?)?${MOVED}(?:(?!的)${C})*${END}`,
  // 下个月的跑步已经排好了、时间已调整。「已经排好的事」是在说哪些事，「已经调整了两次」是在说延期
  `${NOT_YOU}已经?(?:(?:安?排|调整|设置|改|加|建)好(?!的)|(?:创建|新建|添加|删[除掉]|更新|修改|调整)(?![的过好]|${TIMES}))${C}*${END}`,
].map((pattern) => new RegExp(pattern));

const E = '(?:[^.,;:!?—\\n]|[.:](?=\\d))'; // 同一小句里的字；7:30 里的冒号不算断开
const E_END = '[.!]?\\s*$';
const EN_EDITED = 'scheduled|rescheduled|created|added|booked|deleted|removed|cancell?ed|updated|moved|shifted|changed|adjusted|cleared|cut|reduced|split|broke|broken|trimmed|shortened|put|set';
const EN_WHEN = '(?:mon|tues|wednes|thurs|fri|satur|sun|week)';

const EN: RegExp[] = [
  // I've moved、I moved、I've gone ahead and moved
  `\\bI(?:'ve| have)?\\s+(?:(?:just|now|already|also)\\s+|(?:gone|went) ahead and\\s+)*(?:${EN_EDITED})\\b`,
  // Running has been moved to 7 am. "has been moved twice" 说的是延期
  `\\b(?:has|have) been (?:(?:moved|shifted|rescheduled|scheduled|changed|set|put|cut|reduced|split|broken|trimmed|shortened) (?:down )?(?:to|on|at|for|into|in)|created|added|deleted|removed|updated)\\b(?!${E}*\\b(?:twice|times)\\b)${E}*${E_END}`,
  // Reading is now on Saturday mornings、Your runs are now scheduled for 7 am. "now at 2 postponements" 不是
  `\\b(?:is|are) now (?:(?:scheduled|set) (?:to|on|at|for|in)\\b|on (?:the )?${EN_WHEN}|at (?=\\d{1,2}(?::\\d|\\s?[ap]m))|in the (?:morning|afternoon|evening))${E}*${E_END}`,
].map((pattern) => new RegExp(pattern, 'i'));

// 引号里是任务标题，不是秘书说的话，只留引号占个位置
const withoutTitles = (line: string) => line.replace(/「[^」]*」|“[^”]*”|"[^"]*"/g, '「」');

export function claimsEdit(line: string, language: Language): boolean {
  const said = withoutTitles(line);
  if (language === 'zh') return ZH.some((pattern) => pattern.test(said));
  // 弯的撇号换成直的；a.m. 的点去掉，免得当成一句话说完了
  const plain = said.replace(/’/g, "'").replace(/\b([ap])\.m\./gi, '$1m');
  return EN.some((pattern) => pattern.test(plain));
}
