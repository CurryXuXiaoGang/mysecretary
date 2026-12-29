import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { installCrashReporting } from './crash';
import './theme.css';

// 尽早装。import 会提升，各模块求值阶段抛的错这里抓不到。开发版不报
const onUncaughtError = import.meta.env.PROD ? installCrashReporting() : undefined;

// 以前版本把令牌存在本地，现在用登录服务的 Cookie
for (const key of ['access', 'refresh', 'ownerAccess', 'ownerRefresh']) localStorage.removeItem(key);

createRoot(document.getElementById('root')!, onUncaughtError && { onUncaughtError }).render(<BrowserRouter><App /></BrowserRouter>);
