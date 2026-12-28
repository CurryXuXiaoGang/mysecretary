import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { App } from './App';
import { Crashed } from './pages/Crashed';
import './theme.css';

// 以前版本把令牌存在本地，现在用登录服务的 Cookie
for (const key of ['access', 'refresh', 'ownerAccess', 'ownerRefresh']) localStorage.removeItem(key);

createRoot(document.getElementById('root')!).render(<RouterProvider router={createBrowserRouter([{ path: '*', element: <App />, errorElement: <Crashed /> }])} />);
