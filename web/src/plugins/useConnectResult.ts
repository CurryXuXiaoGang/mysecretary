import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

// 从第三方授权回来时，地址里的 connect 是服务器带的结果。读一次就去掉，刷新时不再提示；
// 替换当前这条浏览历史，不多出一条
export function useConnectResult() {
  const [params, setParams] = useSearchParams();
  const result = useState(() => params.get('connect'));
  useEffect(() => {
    if (params.has('connect')) setParams({}, { replace: true });
  }, [params, setParams]);
  return result;
}
