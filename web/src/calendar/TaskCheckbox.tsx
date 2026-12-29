import { t } from '../i18n';
import { Task } from '../types';
import { openKind } from './model';

// 只有未取消的日级任务能勾选
export function TaskCheckbox({ task, done, disabled, onToggle }: { task: Task; done: boolean; disabled: boolean; onToggle: () => void }) {
  if (task.level !== 4 || task.status === 3) return null;
  return (
    // 没打勾的，颜色看得出是过了点、正在做还是没开始，和手机一样
    <input type="checkbox" className={done ? 'check' : `check ${openKind(task)}`}
      checked={done} disabled={disabled} onChange={onToggle}
      aria-label={t(done ? 'checkDone' : 'checkUndo', { title: task.title })} />
  );
}
