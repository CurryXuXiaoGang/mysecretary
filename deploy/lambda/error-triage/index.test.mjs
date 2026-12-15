import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { handleEvent, decodeLogsPayload, buildRuntime, dispatch } from './index.mjs';
import { memoryStore, fakeGithub } from './test-helpers.mjs';

const T0 = Date.parse('2026-12-11T03:00:00.000Z');

const SECRET_TEXT = 'send failed to=alice@example.com order 2021000000000000';

function logsEvent(messages, overrides = {}) {
  const payload = {
    messageType: 'DATA_MESSAGE',
    logGroup: '/ecs/mysecretary',
    logStream: 'backend/backend/abc',
    logEvents: messages.map((m, i) => ({ id: String(i), timestamp: T0 + i, message: m })),
    ...overrides,
  };
  return { awslogs: { data: gzipSync(JSON.stringify(payload)).toString('base64') } };
}

const errorLine = (message) => JSON.stringify({ level: 'error', context: 'Ctx', message, stack: `Error: ${message}\n    at Foo.bar (/app/dist/x.js:1:1)` });

function runtime() {
  const logs = [];
  const notices = [];
  return {
    logs,
    notices,
    github: fakeGithub(),
    store: memoryStore(),
    make() {
      return {
        project: 'mysecretary',
        config: { dailyLimit: 10 },
        deps: { store: this.store, github: this.github, notify: async (n) => { notices.push(n); }, now: () => T0, log: (l) => logs.push(l) },
      };
    },
  };
}

test('解码 gzip 加 Base64 的订阅负载', () => {
  const p = decodeLogsPayload(logsEvent(['x']));
  assert.equal(p.logGroup, '/ecs/mysecretary');
  assert.equal(p.logEvents.length, 1);
});

test('负载损坏时抛错，而不是静默成功', async () => {
  await assert.rejects(handleEvent({ awslogs: { data: 'not-base64-gzip' } }, runtime().make()));
  await assert.rejects(handleEvent({}, runtime().make()));
});

test('控制消息不含日志，直接返回，不触碰任何依赖', async () => {
  const r = runtime();
  await handleEvent(logsEvent([], { messageType: 'CONTROL_MESSAGE' }), r.make());
  assert.equal(r.github.calls.length, 0);
  assert.equal(r.store.items.size, 0);
});

test('一批日志里只有 error 级别的开出 Issue，日志组和日志流写进 Issue', async () => {
  const r = runtime();
  await handleEvent(
    logsEvent([errorLine('failure alpha'), JSON.stringify({ level: 'warn', message: 'slow', context: 'A' }), 'plain text']),
    r.make(),
  );
  const created = r.github.calls.filter((c) => c.op === 'createIssue');
  assert.equal(created.length, 1);
  assert.ok(created[0].issue.body.includes('/ecs/mysecretary'));
  assert.ok(created[0].issue.body.includes('backend/backend/abc'));
});

test('分诊自己的日志里没有日志原文', async () => {
  const r = runtime();
  await handleEvent(logsEvent([errorLine(SECRET_TEXT)]), r.make());
  assert.ok(r.logs.length > 0);
  const printed = r.logs.join('\n');
  assert.ok(!printed.includes('alice'));
  assert.ok(!printed.includes('2021000000000000'));
  assert.ok(!printed.includes('send failed'));
});

test('buildRuntime：缺少环境变量时点名报错；每日上限必须是正整数', async () => {
  const full = {
    PROJECT_NAME: 'mysecretary',
    ISSUE_REPO: 'o/curry-issue',
    TABLE_NAME: 't',
    TOKEN_SECRET_ID: 's',
    ALERT_TOPIC_ARN: 'arn',
    DAILY_NEW_ISSUE_LIMIT: '10',
    DAILY_FEEDBACK_LIMIT: '30',
  };
  const stubModules = {
    dynamo: { DynamoDBClient: class {} },
    secrets: { SecretsManagerClient: class {}, GetSecretValueCommand: class {} },
    sns: { SNSClient: class {} },
  };
  for (const k of Object.keys(full)) {
    if (k === 'DAILY_FEEDBACK_LIMIT') continue; // 可选变量：缺失时使用默认值 30，不报错
    const env = { ...full };
    delete env[k];
    await assert.rejects(buildRuntime(env, stubModules), new RegExp(k));
  }
  await assert.rejects(buildRuntime({ ...full, DAILY_NEW_ISSUE_LIMIT: '0' }, stubModules), /正整数/);
  await assert.rejects(buildRuntime({ ...full, DAILY_NEW_ISSUE_LIMIT: 'abc' }, stubModules), /正整数/);
  const ok = await buildRuntime(full, stubModules);
  assert.equal(ok.project, 'mysecretary');
  assert.equal(ok.config.dailyLimit, 10);
  assert.equal(ok.config.feedbackDailyLimit, 30);
  await assert.rejects(buildRuntime({ ...full, DAILY_FEEDBACK_LIMIT: '-1' }, stubModules), /非负整数/);
  await assert.rejects(buildRuntime({ ...full, DAILY_FEEDBACK_LIMIT: 'abc' }, stubModules), /非负整数/);
  assert.equal((await buildRuntime({ ...full, DAILY_FEEDBACK_LIMIT: '0' }, stubModules)).config.feedbackDailyLimit, 0);
  // 可选：缺失时使用默认值 30，不拖垮错误分诊
  const withoutFeedbackLimit = { ...full };
  delete withoutFeedbackLimit.DAILY_FEEDBACK_LIMIT;
  assert.equal((await buildRuntime(withoutFeedbackLimit, stubModules)).config.feedbackDailyLimit, 30);
  assert.equal((await buildRuntime({ ...full, DAILY_FEEDBACK_LIMIT: '45' }, stubModules)).config.feedbackDailyLimit, 45);
  await assert.rejects(buildRuntime({ ...full, DAILY_FEEDBACK_LIMIT: '1.5' }, stubModules), /非负整数/);
  // 空字符串是明确的错误值（env[key] !== undefined 为真），必须拒绝，而不是当成 0
  await assert.rejects(buildRuntime({ ...full, DAILY_FEEDBACK_LIMIT: '' }, stubModules), /非负整数/);
});

test('buildRuntime：ALLOW_PUBLIC_ISSUE_REPO 只有恰好是 true 才放行公开仓库', async () => {
  const full = {
    PROJECT_NAME: 'mysecretary',
    ISSUE_REPO: 'o/public-repo',
    TABLE_NAME: 't',
    TOKEN_SECRET_ID: 's',
    ALERT_TOPIC_ARN: 'arn',
    DAILY_NEW_ISSUE_LIMIT: '10',
    DAILY_FEEDBACK_LIMIT: '30',
  };
  const stubModules = {
    dynamo: { DynamoDBClient: class {} },
    secrets: { SecretsManagerClient: class { async send() { return { SecretString: 'tok' }; } }, GetSecretValueCommand: class {} },
    sns: { SNSClient: class {} },
  };
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push(opts.method);
    const reply = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data) });
    return opts.method === 'GET' ? reply(200, { private: false }) : reply(201, { number: 7, html_url: 'https://github.com/o/public-repo/issues/7' });
  };
  try {
    for (const [value, allowed] of [[undefined, false], ['false', false], ['TRUE', false], ['1', false], ['true', true]]) {
      calls.length = 0;
      const env = value === undefined ? full : { ...full, ALLOW_PUBLIC_ISSUE_REPO: value };
      const rt = await buildRuntime(env, stubModules);
      const attempt = rt.deps.github.createIssue({ title: 't', body: 'b', labels: [] });
      if (allowed) {
        assert.equal((await attempt).number, 7, `值 ${value}`);
      } else {
        await assert.rejects(attempt, /没有显式放行/, `值 ${value}`);
        assert.deepEqual(calls, ['GET'], `值 ${value} 不该发出写请求`);
      }
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('dispatch：type=feedback 走反馈路径，awslogs 走日志路径，其他形状抛错', async () => {
  const r = runtime();
  const rt = { ...r.make(), config: { dailyLimit: 10, feedbackDailyLimit: 30 } };

  const fb = await dispatch({ type: 'feedback', id: '7', category: 'bug', content: '按钮点不动', createdAt: '2026-12-11T02:59:00.000Z' }, rt);
  assert.equal(fb.status, 'created');
  assert.equal(await dispatch(logsEvent([errorLine('failure alpha')]), rt), undefined);
  assert.equal(r.github.calls.filter((c) => c.op === 'createIssue').length, 2);

  await assert.rejects(dispatch({ type: 'other' }, rt), /不认识的事件/);
  await assert.rejects(dispatch(undefined, rt), /不认识的事件/);
});
