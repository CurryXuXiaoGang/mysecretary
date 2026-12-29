import { act } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./App', () => ({
  App: () => {
    const error = new TypeError('boom');
    error.stack = `TypeError: boom\n    at run (${window.location.origin}/assets/index-a.js:1:1)`;
    throw error;
  },
}));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('打包版里画页面时出了错：看到的是「重试」那一页，错误照样上报，只报一次', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('PROD', true);
  localStorage.setItem('lang', 'zh');
  document.body.innerHTML = '<div id="root"></div>';
  await act(async () => { await import('./main'); });
  await act(async () => {});
  expect(document.body.textContent).toBe('操作失败，请稍后重试 重试');
  const reports = fetchMock.mock.calls.filter((c) => c[0] === '/api/client-errors');
  expect(reports.map((c) => JSON.parse(c[1]!.body as string).type)).toEqual(['TypeError']);
});
