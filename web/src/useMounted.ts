import { useEffect, useRef } from 'react';

// 请求返回时这个组件还在不在：晚到的结果不能去关别的对话框
export function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return mounted;
}
