// 任务卡片只来自工具结果：这里是纯函数，格式化服务端追加的清单行、改写模型写的文字
import { Language } from '../i18n/language';
import type { Task } from '../tasks/entities/task.entity';

const MAX_CARDS = 10;
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// 客户端按 trimStart 后是否以「·」开头来画卡片，这里用同样的判断
const DOT_LINE = /^\s*·/;
const SYSTEM_RECORD_LINE = /^\s*(?:（系统记录：|\(System record:)/;

export function rewriteModelText(text: string, hasCards: boolean): string {
  const lines = text.split('\n').filter((line) => !SYSTEM_RECORD_LINE.test(line) && !(hasCards && DOT_LINE.test(line)));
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
export function formatTaskCards(tasks: Task[], today: string, language: Language): string {
  if (tasks.length === 0) return '';
  const key = (task: Task) => `${task.periodStart} ${task.startTime ?? ''}`;
  const sorted = [...tasks].sort((a, b) => key(a).localeCompare(key(b)));
  const lines = sorted.slice(0, MAX_CARDS).map((task) => {
    const title = task.title.replace(/·/g, '・').replace(/\s*\n\s*/g, ' ');
    return `· ${title} · ${formatWhen(task, today, language)}`;
  });
  if (tasks.length > MAX_CARDS) {
    lines.push(language === 'en' ? `(${tasks.length} in total, showing ${MAX_CARDS})` : `（共 ${tasks.length} 条，这里列了 ${MAX_CARDS} 条）`);
  }
  return `\n${lines.join('\n')}`;
}
