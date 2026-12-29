import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { startUsage } from './analytics/setup';
import { App } from './App';
import { installCrashReporting } from './crash';
import { Crashed } from './pages/Crashed';
import './theme.css';

// 使用统计和错误上报一样只在生产构建；放在前面，启动时的错误也能记到
if (import.meta.env.PROD) startUsage();

// 尽早装。import 会提升，各模块求值阶段抛的错这里抓不到。开发版不报
const onUncaughtError = import.meta.env.PROD ? installCrashReporting() : undefined;

// 以前版本把令牌存在本地，现在用登录服务的 Cookie
for (const key of ['access', 'refresh', 'ownerAccess', 'ownerRefresh']) localStorage.removeItem(key);

// 画页面时的错由路由接住，换成「重试」那一页，React 自己收不到：两边都接上
const router = createBrowserRouter([{ path: '*', element: <App />, errorElement: <Crashed /> }]);
createRoot(document.getElementById('root')!, onUncaughtError && { onUncaughtError }).render(<RouterProvider router={router} onError={onUncaughtError} />);
