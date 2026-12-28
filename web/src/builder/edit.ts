import { useLayoutEffect, useRef } from 'react';
import { Draft } from './draft';
import { Builder } from './useBuilder';

export const issueAt = (b: Builder, path: string) => b.issues.find((i) => i.path === path);
export const editDraft = (b: Builder, change: Partial<Draft>) => b.dispatch({ type: 'edit', change: (d) => ({ ...d, ...change }) });

// 刚加出来的一项，光标直接放进去
export function useFocusNew(ids: string[]) {
  const box = useRef<HTMLDivElement>(null);
  const known = useRef(ids);
  useLayoutEffect(() => {
    const added = ids.length > known.current.length;
    known.current = ids;
    if (added) box.current?.querySelector<HTMLElement>(':scope > .card:last-of-type input, :scope > .card:last-of-type select')?.focus();
  }, [ids]);
  return box;
}
