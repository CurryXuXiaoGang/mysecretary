import { hm } from '../calendar/model';
import { PluginSummary } from '../plugins/types';
import { Task } from '../types';

// 到点要弹的一条：at 是该响的时刻，点了去 path
export type Ring = { at: number; title: string; body?: string; path: string };
export const nameOf = (r: Ring) => `${r.path} ${r.at}`; // 哪一条、哪一刻

// from 之后、到 to 为止该响的，按先后。哪些要响和手机 reminder_rules.dart 一样，几点按电脑所在地算
export function rings(tasks: Task[], plugins: PluginSummary[], from: number, to: number): Ring[] {
  const list: Ring[] = [];
  for (const t of tasks) {
    if (t.level !== 4 || t.status !== 1 || !t.startTime || !t.endTime) continue;
    const at = new Date(`${t.periodStart}T${hm(t.startTime)}:00`).getTime();
    // 开始以后才加、才改的不响，和手机一样
    if (!(Date.parse(t.updatedAt ?? '') > at)) list.push({ at, title: t.title, path: `/task/${t.id}` });
  }
  const day = new Date(from);
  day.setHours(0, 0, 0, 0);
  for (; day.getTime() <= to; day.setDate(day.getDate() + 1), day.setHours(0, 0, 0, 0)) { // 有的地方夏令时从零点跳，每天都重新归零
    for (const { id, name, installed, reminder } of plugins) {
      if (!installed || !reminder?.days.includes(day.getDay() || 7)) continue; // 1 是周一，7 是周日
      for (const time of reminder.times) {
        const [hour, minute] = time.split(':').map(Number);
        list.push({ at: new Date(day).setHours(hour, minute), title: name, body: reminder.text, path: `/ask/${id}` });
      }
    }
  }
  return list.filter((r) => r.at > from && r.at <= to).sort((a, b) => a.at - b.at);
}
