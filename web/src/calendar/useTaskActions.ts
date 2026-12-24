import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { Task } from '../types';

type Change = 'done' | 'open' | 'deleted';

// 勾选和删除：先按新状态显示，失败回退
export function useTaskActions(task: Task | null, onChange: () => unknown, onDeleted?: () => void) {
  // base 为空表示请求在途；请求成功后记下当时的任务对象，重取到新对象之前一直按 next 显示
  const [local, setLocal] = useState<{ next: Change; base?: Task | null }>();
  // of 是出错时的任务内容：重取到不一样的内容后提示就过时了
  const [failure, setFailure] = useState<{ message: string; of: string }>();
  const latest = useRef(task);
  useLayoutEffect(() => { latest.current = task; });
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const shown = local && (local.base === undefined || local.base === task) ? local.next : undefined;
  const done = shown === 'done' || (shown !== 'open' && task?.status === 2);

  const run = async (next: Change, call: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    const previous = local;
    setLocal({ next });
    setFailure(undefined);
    try {
      await call();
    } catch (e) {
      if (!(next === 'deleted' && e instanceof ApiError && e.code === 'task_not_found')) {
        busy.current = false;
        setLocal(previous);
        setFailure({ message: (e as Error).message, of: JSON.stringify(latest.current) });
        // 失败也重取：请求可能已经在服务端生效
        await onChange();
        return;
      }
    }
    busy.current = false;
    setLocal({ next, base: latest.current });
    // 删除途中用户已经离开详情页时不再跳页
    if (next === 'deleted' && onDeleted) return mounted.current ? onDeleted() : undefined;
    await onChange();
  };

  return {
    done,
    deleted: shown === 'deleted',
    pending: local !== undefined && local.base === undefined,
    error: failure && failure.of === JSON.stringify(task) ? failure.message : '',
    toggle: () => run(done ? 'open' : 'done', () => api(`/tasks/${task!.id}/completion`, 'PATCH', { completed: !done })),
    remove: () => run('deleted', () => api(`/tasks/${task!.id}`, 'DELETE')),
  };
}
