// 测试用：和线上一样的路由（能拦住离开），写法和 react-router 自带的 MemoryRouter 相同
import { createContext, ReactNode, useContext, useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

type Props = { children?: ReactNode; initialEntries?: string[]; initialIndex?: number };
const Children = createContext<ReactNode>(null); // 路由只建一次，里面的内容跟着外面变
const Content = () => useContext(Children);
export function MemoryRouter({ children, initialEntries = ['/'], initialIndex }: Props) {
  const [router] = useState(() => createMemoryRouter([{ path: '*', element: <Content /> }], { initialEntries, initialIndex }));
  return <Children value={children}><RouterProvider router={router} /></Children>;
}
