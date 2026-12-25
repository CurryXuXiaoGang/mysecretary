import { MouseEvent } from 'react';

// 双击只算一次：第一下可能已经让页面变了样，第二下会落在顶到同一处的别的按钮上，比如「删除」。
// detail 是同一处连点的第几下，用键盘按的是 0
export const onTap = (run: () => void) => (e: MouseEvent) => { if (e.detail <= 1) run(); };
