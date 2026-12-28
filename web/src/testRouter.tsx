// 测试用：和线上一样的路由（能拦住离开），写法和 react-router 自带的 MemoryRouter 相同
import { ReactNode, useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

type Props = { children?: ReactNode; initialEntries?: string[]; initialIndex?: number };
export function MemoryRouter({ children, initialEntries = ['/'], initialIndex }: Props) {
  const [router] = useState(() => createMemoryRouter([{ path: '*', element: <>{children}</> }], { initialEntries, initialIndex }));
  return <RouterProvider router={router} />;
}
