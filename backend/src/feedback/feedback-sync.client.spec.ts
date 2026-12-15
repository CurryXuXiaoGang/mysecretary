import { describe, it, expect, vi } from 'vitest';
import { FeedbackSyncError, FeedbackSyncRequest, INVOKE_TIMEOUT_MS, LambdaFeedbackSyncClient } from './feedback-sync.client';

const REQ: FeedbackSyncRequest = {
  id: '42',
  category: 'idea',
  content: 'secret-body 日历同步失败',
  platform: 'android',
  appVersion: '1.0.0',
  createdAt: new Date('2026-12-15T02:59:00.000Z'),
};

const reply = (body: unknown, extra: object = {}) => ({ StatusCode: 200, Payload: new TextEncoder().encode(JSON.stringify(body)), ...extra });
const fakeLambda = (impl: (...args: unknown[]) => unknown) => ({ send: vi.fn(impl) });
const clientWith = (lambda: { send: unknown }) => new LambdaFeedbackSyncClient('mysecretary-error-triage', lambda as never);

describe('LambdaFeedbackSyncClient', () => {
  it('同步调用目标函数，负载是反馈事件，带超时信号', async () => {
    const lambda = fakeLambda(async () => reply({ status: 'created', issueNumber: 7, issueUrl: 'https://github.com/o/r/issues/7' }));
    const out = await clientWith(lambda).sync(REQ);

    expect(out).toEqual({ status: 'created', issueNumber: 7, issueUrl: 'https://github.com/o/r/issues/7' });
    const [command, options] = lambda.send.mock.calls[0] as [{ input: { FunctionName: string; InvocationType: string; Payload: Uint8Array } }, { abortSignal: AbortSignal }];
    expect(command.input.FunctionName).toBe('mysecretary-error-triage');
    expect(command.input.InvocationType).toBe('RequestResponse');
    expect(JSON.parse(Buffer.from(command.input.Payload).toString('utf8'))).toEqual({
      type: 'feedback',
      id: '42',
      category: 'idea',
      content: REQ.content,
      platform: 'android',
      appVersion: '1.0.0',
      createdAt: '2026-12-15T02:59:00.000Z',
    });
    expect(options.abortSignal).toBeInstanceOf(AbortSignal);
    expect(INVOKE_TIMEOUT_MS).toBe(35_000);
  });

  it.each([
    [{ status: 'exists', issueNumber: 3, issueUrl: 'https://github.com/o/r/issues/3' }],
    [{ status: 'in_progress' }],
    [{ status: 'quota_exceeded' }],
  ])('解析返回 %j', async (body) => {
    expect(await clientWith(fakeLambda(async () => reply(body))).sync(REQ)).toEqual(body);
  });

  it('FunctionError 当作失败，错误消息不含返回体和反馈内容', async () => {
    const lambda = fakeLambda(async () => reply({ errorType: 'Error', errorMessage: 'secret-body 泄露' }, { FunctionError: 'Unhandled' }));
    const err = await clientWith(lambda).sync(REQ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FeedbackSyncError);
    expect((err as Error).message).toContain('Unhandled');
    expect((err as Error).message).not.toContain('secret-body');
  });

  it('SDK 抛错（例如超时）当作失败，消息只含错误名', async () => {
    const lambda = fakeLambda(async () => {
      throw Object.assign(new Error('boom secret-body'), { name: 'TimeoutError' });
    });
    const err = await clientWith(lambda).sync(REQ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FeedbackSyncError);
    expect((err as Error).message).toContain('TimeoutError');
    expect((err as Error).message).not.toContain('secret-body');
  });

  it.each([
    ['不是 JSON', new TextEncoder().encode('oops')],
    ['状态不认识', new TextEncoder().encode(JSON.stringify({ status: 'weird' }))],
    ['created 没带 Issue 编号', new TextEncoder().encode(JSON.stringify({ status: 'created' }))],
    ['没有返回体', undefined],
  ])('返回格式不认识时当作失败：%s', async (_name, payload) => {
    const lambda = fakeLambda(async () => ({ StatusCode: 200, Payload: payload }));
    await expect(clientWith(lambda).sync(REQ)).rejects.toBeInstanceOf(FeedbackSyncError);
  });

  it('没有配置函数名时 enabled 为 false，sync 直接报错而不调用 SDK', async () => {
    const lambda = fakeLambda(async () => reply({ status: 'in_progress' }));
    for (const name of [undefined, '']) {
      const client = new LambdaFeedbackSyncClient(name, lambda as never);
      expect(client.enabled).toBe(false);
      await expect(client.sync(REQ)).rejects.toBeInstanceOf(FeedbackSyncError);
    }
    expect(lambda.send).not.toHaveBeenCalled();
  });
});
