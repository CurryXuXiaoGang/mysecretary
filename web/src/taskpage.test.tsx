import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { App } from './App';
import { getLang, setLang } from './i18n';
import { resetSession, signIn as login } from './testSession';
import { MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();

const userBase = {
  id: 'u1', nickname: '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: false, canUseTestAccount: false,
};

const baseTask = {
  id: '999', level: 3, title: '每天跑 5 公里', description: null, periodStart: '2027-01-01', periodEnd: '2027-01-07',
  startTime: null, endTime: null, estimatedDurationMin: null, status: 1, ancestors: [],
};

let taskData: typeof baseTask & { planStopped?: boolean };

function server() {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/users/me') return json({ ...userBase, language: getLang() });
    if (url === '/api/billing/quota') return json({ balance: 128 });
    if (url.startsWith('/api/chat/messages')) return json([]);
    if (url === '/api/tasks/999') return json(taskData);
    return json({});
  });
}

function Probe() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async (at: string) => {
  render(<MemoryRouter initialEntries={[at]}><App /><Probe /></MemoryRouter>);
  await flush();
};

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  resetSession();
  login();
  taskData = { ...baseTask };
  fetchMock.mockReset();
  server();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('任务详情 planStopped 提示', () => {
  it('planStopped=false 时不显示提示', async () => {
    taskData = { ...baseTask, planStopped: false };
    await open('/task/999');
    expect(screen.queryByText(/这个目标照着练的计划已停用/)).toBeNull();
  });
  it('planStopped 未设置时不显示提示', async () => {
    taskData = { ...baseTask };
    await open('/task/999');
    expect(screen.queryByText(/这个目标照着练的计划已停用/)).toBeNull();
  });
  it('planStopped=true 时在标题/日期下面显示中文提示', async () => {
    taskData = { ...baseTask, planStopped: true };
    await open('/task/999');
    expect(screen.getByText('这个目标照着练的计划已停用，不会再往后排。已经排好的照常。')).toBeTruthy();
  });
  it('planStopped=true 英文时显示英文提示', async () => {
    setLang('en', false);
    taskData = { ...baseTask, planStopped: true };
    await open('/task/999');
    expect(screen.getByText("The practice plan behind this goal is no longer available, so nothing more will be scheduled. What's already on your calendar stays.")).toBeTruthy();
  });
});
