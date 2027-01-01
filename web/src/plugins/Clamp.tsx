import { useState } from 'react';
import { onTap } from '../onTap';

// 很长的说明先收成两行，点一下展开，再点收起
export function Clamp({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" className={open ? 'clamp open' : 'clamp'} aria-expanded={open} onClick={onTap(() => setOpen(!open))}>{text}</button>
  );
}
