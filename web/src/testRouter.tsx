// 测试用：和线上一样的路由（能拦住离开），写法和 react-router 自带的 MemoryRouter 相同
import { act } from '@testing-library/react';
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

type Props = { children?: ReactNode; initialEntries?: string[]; initialIndex?: number };
let latest: ReturnType<typeof createMemoryRouter>;
const Children = createContext<ReactNode>(null); // 路由只建一次，里面的内容跟着外面变
const Content = () => useContext(Children);
export function MemoryRouter({ children, initialEntries = ['/'], initialIndex }: Props) {
  const [router] = useState(() => createMemoryRouter([{ path: '*', element: <Content /> }], { initialEntries, initialIndex }));
  useEffect(() => { latest = router; }, [router]);
  return <Children value={children}><RouterProvider router={router} /></Children>;
}

// 浏览器后退。指向最后一次建出来的那个路由
export const browserBack = () => act(async () => { await latest.navigate(-1); });
export const browserForward = () => act(async () => { await latest.navigate(1); });
