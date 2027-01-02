import { useEffect, useRef, useState } from 'react';

// 按钮展开一块面板，照 curryxu.com 的页眉：Esc 收起并把焦点还给按钮；点别处、焦点移到别处也收起
export function useDisclosure() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  // 从后退缓存回来时不留着离开时展开的面板
  useEffect(() => {
    const close = (e: PageTransitionEvent) => { if (e.persisted) setOpen(false); };
    window.addEventListener('pageshow', close);
    return () => window.removeEventListener('pageshow', close);
  }, []);
  useEffect(() => {
    if (!open) return;
    const closeIfOutside = ({ target }: Event) => {
      if (![buttonRef, panelRef].some((ref) => ref.current?.contains(target as Node))) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('keydown', closeOnEscape);
    document.addEventListener('pointerdown', closeIfOutside);
    document.addEventListener('focusin', closeIfOutside);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeIfOutside);
      document.removeEventListener('focusin', closeIfOutside);
    };
  }, [open]);
  return { open, toggle: () => setOpen((v) => !v), close: () => setOpen(false), buttonRef, panelRef };
}
