import { t } from '../i18n';
import { Task } from '../types';

// 只有未取消的日级任务能勾选
export function TaskCheckbox({ task, done, onToggle }: { task: Task; done: boolean; onToggle: () => void }) {
  if (task.level !== 4 || task.status === 3) return null;
  return (
    <input type="checkbox" className="check" checked={done} onChange={onToggle}
      aria-label={t(done ? 'checkDone' : 'checkUndo', { title: task.title })} />
  );
}
