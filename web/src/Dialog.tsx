import { ReactNode, useLayoutEffect, useRef } from 'react';

// 页面内的模态框。jsdom 没有 showModal，退回普通的打开状态
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // 要在离开页面之前关：离开之后再关，浏览器不会把焦点还给打开它的按钮
  useLayoutEffect(() => {
    const el = ref.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, []);
  return (
    // 双击打开对话框时，第二下可能正好落在「确认」上：同一处连点的后几下都不算（detail 是第几下，键盘是 0）
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClickCapture={(e) => { if (e.detail > 1) { e.preventDefault(); e.stopPropagation(); } }}>
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
