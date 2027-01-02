import { useState } from 'react';
import { Location, useLocation, useNavigationType } from 'react-router-dom';

// 每条历史是从哪一页点过来的：面包屑写着什么就去什么，上一页正是它时才用后退。
// 只在内存里；刷新过、直接打开的记不得，当作从别处来的
const from = new Map<string, string | undefined>(); // 键是 location.key

export function useTrackFrom() {
  const location = useLocation(), type = useNavigationType();
  // 在渲染时记：下面的页面这一次渲染就要用
  const [last, setLast] = useState<Location>(location);
  if (last.key !== location.key) {
    if (type === 'PUSH') from.set(location.key, last.pathname);
    else if (type === 'REPLACE') from.set(location.key, from.get(last.key)); // 换掉的那条从哪来，这条就从哪来
    setLast(location);
  }
}
export const cameFrom = (key: string) => from.get(key);
