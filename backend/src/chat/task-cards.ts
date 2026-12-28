// 任务卡片只来自工具结果：这里是纯函数，格式化服务端追加的清单行、改写模型写的文字
import { Language } from '../i18n/language';
import type { Task } from '../tasks/entities/task.entity';

const MAX_CARDS = 10;
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// 客户端按 trimStart 后是否以「·」开头来画卡片，这里用同样的判断
const DOT_LINE = /^\s*·/;
// 历史里拼给模型的系统记录，模型照抄时可能在任意位置、用全角或半角括号；里面允许嵌一层括号
const SYSTEM_RECORD = /[（(]\s*(?:系统记录|System record)\s*[:：](?:[^（）()\n]|[（(][^（）()\n]*[）)])*[）)]?/gi;
const NONZERO_CHANGE = /(?:新建|修改|删除)\s*[1-9]|(?:created|updated|deleted)\s+[1-9]/i;

// 去掉系统记录；claimsChanges 表示被去掉的记录里写了非零的改动条数
export function stripSystemRecords(text: string): { text: string; claimsChanges: boolean } {
  let claimsChanges = false;
  const lines = text.split('\n').flatMap((line) => {
    const cleaned = line.replace(SYSTEM_RECORD, (record) => {
      if (NONZERO_CHANGE.test(record)) claimsChanges = true;
      return '';
    });
    if (cleaned === line) return [line];
    return cleaned.trim() ? [cleaned.trimEnd()] : [];
  });
  return { text: lines.join('\n'), claimsChanges };
}

export const hasDotLine = (text: string): boolean => text.split('\n').some((line) => DOT_LINE.test(line));

const cardTitle = (title: string) => title.replace(/·/g, '・').replace(/\s*\n\s*/g, ' ').trim();

// 清单行的名称是不是某个待出卡任务的标题：整行就是标题，或标题后面紧跟分隔点
function namesCard(line: string, titles: string[]): boolean {
  if (!DOT_LINE.test(line)) return false;
  const body = cardTitle(line.replace(DOT_LINE, ''));
  return titles.map(cardTitle).some((title) => body === title || (body.startsWith(title) && body.slice(title.length).trim().startsWith('・')));
}

// cardTitles 是待出卡任务的标题：同名的清单行会和卡片重复，删掉；别的清单行（比如查出来的明天安排）保留为「•」
export function rewriteModelText(text: string, cardTitles: string[]): string {
  const lines = stripSystemRecords(text).text.split('\n').filter((line) => !namesCard(line, cardTitles));
  return lines.map((line) => line.replace(/^(\s*)·/, '$1•')).join('\n');
}

function formatDate(date: string, today: string, language: Language): string {
  const [year, month, day] = date.split('-').map(Number);
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  if (language === 'en') return `${EN_MONTHS[month - 1]} ${day}${sameYear ? '' : `, ${year}`}`;
  return `${sameYear ? '' : `${year}年`}${month}月${day}日`;
}

function formatWhen(task: Task, today: string, language: Language): string {
  if (task.level !== 4) {
    const separator = language === 'en' ? ' - ' : '-';
    return `${formatDate(task.periodStart, today, language)}${separator}${formatDate(task.periodEnd, today, language)}`;
  }
  const time = [task.startTime, task.endTime].filter(Boolean).map((v) => v!.slice(0, 5)).join('-');
  if (task.periodStart === today) return time || (language === 'en' ? 'Today' : '今天');
  return [formatDate(task.periodStart, today, language), time].filter(Boolean).join(' ');
}

// 返回追加在回复末尾的文字（以换行开头）；没有任务时为空串
export function formatTaskCards(allTasks: Task[], today: string, language: Language): string {
  // 取消掉的不出卡
  const tasks = allTasks.filter((task) => task.status !== 3);
  if (tasks.length === 0) return '';
  const key = (task: Task) => `${task.periodStart} ${task.startTime ?? ''}`;
  const sorted = [...tasks].sort((a, b) => key(a).localeCompare(key(b)));
  const lines = sorted.slice(0, MAX_CARDS).map((task) => {
    return `· ${cardTitle(task.title)} · ${formatWhen(task, today, language)}`;
  });
  if (tasks.length > MAX_CARDS) {
    lines.push(language === 'en' ? `(${tasks.length} in total, showing ${MAX_CARDS})` : `（共 ${tasks.length} 条，这里列了 ${MAX_CARDS} 条）`);
  }
  return `\n${lines.join('\n')}`;
}
