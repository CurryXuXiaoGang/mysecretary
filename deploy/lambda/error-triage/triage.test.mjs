import test from 'node:test';
import assert from 'node:assert/strict';
import { triage } from './triage.mjs';
import { memoryStore, fakeGithub, leaks } from './test-helpers.mjs';

const HOUR = 3600_000;
const T0 = Date.parse('2026-12-11T03:00:00.000Z');

function env(overrides = {}) {
  const store = overrides.store ?? memoryStore();
  const github = overrides.github ?? fakeGithub();
  const notices = [];
  const logs = [];
  const clock = { now: T0 };
  const deps = {
    store,
    github,
    notify: async (n) => { notices.push(n); },
    now: () => clock.now,
    log: (l) => logs.push(l),
  };
  const config = { dailyLimit: 10, ...overrides.config };
  const run = (events, extra = {}) =>
    triage({ project: 'mysecretary', logGroup: '/ecs/mysecretary', logStream: 'backend/x', events, deps, config, ...extra });
  return { store, github, notices, logs, clock, run, deps, config };
}

const ev = (head, ts = T0, extra = {}) => ({
  id: String(ts) + head,
  timestamp: ts,
  message: JSON.stringify({
    level: 'error',
    context: 'Ctx',
    message: head,
    stack: `Error: ${head}\n    at Foo.bar (/app/dist/x.service.js:1:1)`,
    ...extra,
  }),
});

const issueCalls = (g) => g.calls.filter((c) => c.op === 'createIssue');
const commentCalls = (g) => g.calls.filter((c) => c.op === 'addComment');

test('新错误开 Issue：标题带项目前缀，记录进入 open 状态，并发出通知', async () => {
  const e = env();
  await e.run([ev('failure alpha')]);
  assert.equal(issueCalls(e.github).length, 1);
  assert.ok(issueCalls(e.github)[0].issue.title.startsWith('[mysecretary] Ctx failure alpha'));
  const [item] = [...e.store.items.values()];
  assert.equal(item.state, 'open');
  assert.equal(item.issue_number, 1);
  assert.equal(item.count, 1);
  assert.equal(e.notices.length, 1);
});

test('批内重复只开一个，次数如实累计', async () => {
  const e = env();
  await e.run([ev('failure alpha order=111', T0), ev('failure alpha order=222', T0 + 1000), ev('failure alpha order=333', T0 + 2000)]);
  assert.equal(issueCalls(e.github).length, 1);
  assert.equal([...e.store.items.values()][0].count, 3);
});

test('同一个错误再次出现：不开新 Issue，次数累加；间隔内不评论', async () => {
  const e = env();
  await e.run([ev('failure alpha')]);
  e.clock.now = T0 + HOUR;
  await e.run(Array.from({ length: 20 }, (_, i) => ev('failure alpha', T0 + HOUR + i)));
  assert.equal(issueCalls(e.github).length, 1);
  assert.equal(commentCalls(e.github).length, 0);
  assert.equal([...e.store.items.values()][0].count, 21);
});

test('距上一次评论超过 6 小时：追加评论并写明新增次数，之后又进入静默期', async () => {
  const e = env();
  await e.run([ev('failure alpha')]);
  e.clock.now = T0 + 7 * HOUR;
  await e.run([ev('failure alpha', e.clock.now), ev('failure alpha', e.clock.now + 1)]);
  assert.equal(commentCalls(e.github).length, 1);
  assert.equal(commentCalls(e.github)[0].number, 1);
  assert.match(commentCalls(e.github)[0].body, /又出现 2 次，累计 3 次/);

  e.clock.now = T0 + 8 * HOUR;
  await e.run([ev('failure alpha', e.clock.now)]);
  assert.equal(commentCalls(e.github).length, 1);
});

test('已关闭的 Issue：只追加评论，不重开，也不另开新 Issue', async () => {
  const e = env();
  await e.run([ev('failure alpha')]);
  // GitHub 一侧关闭 Issue 对分诊不可见；这里断言分诊只会调用 createIssue 和 addComment 这两个操作
  e.clock.now = T0 + 7 * HOUR;
  await e.run([ev('failure alpha', e.clock.now)]);
  assert.deepEqual([...new Set(e.github.calls.map((c) => c.op))].sort(), ['addComment', 'createIssue']);
  assert.equal(issueCalls(e.github).length, 1);
});

test('不同错误各开一个 Issue', async () => {
  const e = env();
  await e.run([ev('failure alpha'), ev('failure beta')]);
  assert.equal(issueCalls(e.github).length, 2);
});

test('配额达到上限：不再开新 Issue，记 TRIAGE_QUOTA_EXCEEDED，被拒绝的错误不留记录，已有 Issue 照常累加', async () => {
  const e = env({ config: { dailyLimit: 2 } });
  await e.run([ev('failure alpha'), ev('failure beta'), ev('failure gamma')]);
  assert.equal(issueCalls(e.github).length, 2);
  assert.ok(e.logs.some((l) => l.startsWith('TRIAGE_QUOTA_EXCEEDED')));
  assert.equal(e.store.items.size, 2);

  await e.run([ev('failure alpha', T0 + 1000)]);
  assert.equal([...e.store.items.values()].find((i) => i.issue_number === 1).count, 2);
});

test('北京时间日界：UTC 15:59 与 16:00 分属不同的天，次日被拒绝过的错误能开出 Issue', async () => {
  const e = env({ config: { dailyLimit: 1 } });
  e.clock.now = Date.parse('2026-12-11T15:59:00.000Z');
  await e.run([ev('failure alpha', e.clock.now)]);
  e.clock.now = Date.parse('2026-12-11T15:59:30.000Z');
  await e.run([ev('failure beta', e.clock.now)]);
  assert.equal(issueCalls(e.github).length, 1);
  assert.ok(e.logs.some((l) => l.startsWith('TRIAGE_QUOTA_EXCEEDED')));

  e.clock.now = Date.parse('2026-12-11T16:00:00.000Z');
  await e.run([ev('failure beta', e.clock.now)]);
  assert.equal(issueCalls(e.github).length, 2);
});

test('占位被占用时不重复开；占位超过 10 分钟视为遗留，可被接管', async () => {
  const e = env();
  // 先跑一次拿到真实指纹对应的 pk
  await e.run([ev('failure alpha')]);
  const [realPk] = [...e.store.items.keys()];
  const real = e.store.items.get(realPk);

  // 模拟"别人正在创建"：状态改回 creating，占位时间 1 分钟前
  Object.assign(real, { state: 'creating', claimed_at: e.clock.now - 60_000 });
  delete real.issue_number;
  const before = issueCalls(e.github).length;
  await e.run([ev('failure alpha', e.clock.now)]);
  assert.equal(issueCalls(e.github).length, before);

  // 占位已过 11 分钟：接管并开出 Issue
  real.claimed_at = e.clock.now - 11 * 60_000;
  await e.run([ev('failure alpha', e.clock.now)]);
  assert.equal(issueCalls(e.github).length, before + 1);
  assert.equal(e.store.items.get(realPk).state, 'open');
});

test('GitHub 失败：占位被删除、配额退回、整体抛错；之后同一错误再出现能开出 Issue', async () => {
  const e = env({ github: fakeGithub({ failCreate: true }), config: { dailyLimit: 1 } });
  await assert.rejects(e.run([ev('failure alpha')]), /GitHub 503/);
  assert.equal(e.store.items.size, 0);
  assert.equal([...e.store.quota.values()][0].new_issues, 0);
  assert.equal(e.notices.length, 0);

  e.github.failCreate = false;
  await e.run([ev('failure alpha', T0 + 1000)]);
  assert.equal(e.store.items.size, 1);
  assert.equal([...e.store.items.values()][0].state, 'open');
});

test('同一批里一个错误失败不影响其他错误，最后统一抛错', async () => {
  const github = fakeGithub();
  const realCreate = github.createIssue.bind(github);
  github.createIssue = async (issue) => {
    if (issue.title.includes('beta')) throw new Error('boom beta');
    return realCreate(issue);
  };
  const e = env({ github });
  await assert.rejects(e.run([ev('failure alpha'), ev('failure beta'), ev('failure gamma')]), /boom beta/);
  assert.equal([...e.store.items.values()].filter((i) => i.state === 'open').length, 2);
});

test('重复送达：顺序重复和并发重复都最多只有一个 Issue', async () => {
  const e = env();
  const events = [ev('failure alpha')];
  await e.run(events);
  await e.run(events);
  assert.equal(issueCalls(e.github).length, 1);

  const c = env();
  await Promise.all([c.run(events), c.run(events), c.run(events)]);
  assert.equal(issueCalls(c.github).length, 1);
});

test('记录过期 90 天之后再出现：按新错误开新 Issue', async () => {
  const e = env();
  await e.run([ev('failure alpha')]);
  e.clock.now = T0 + 91 * 24 * HOUR;
  await e.run([ev('failure alpha', e.clock.now)]);
  assert.equal(issueCalls(e.github).length, 2);
});

test('不同项目的相同错误文本各开一个 Issue', async () => {
  const e = env();
  await e.run([ev('failure alpha')], { project: 'mysecretary' });
  await e.run([ev('failure alpha')], { project: 'other' });
  assert.equal(issueCalls(e.github).length, 2);
  assert.deepEqual(issueCalls(e.github).map((c) => c.issue.labels[0]), ['project:mysecretary', 'project:other']);
});

test('新 Issue 发通知（只含标题和链接），评论不发通知', async () => {
  const e = env();
  await e.run([ev('failure alpha')]);
  assert.equal(e.notices.length, 1);
  assert.match(e.notices[0].subject, /^[\x20-\x7e]+$/);
  assert.ok(e.notices[0].subject.length <= 100);
  assert.ok(e.notices[0].message.includes('[mysecretary] Ctx failure alpha'));
  assert.ok(e.notices[0].message.includes('https://github.com/o/curry-issue/issues/1'));
  assert.ok(!e.notices[0].message.includes('/app/dist/x.service.js'));

  e.clock.now = T0 + 7 * HOUR;
  await e.run([ev('failure alpha', e.clock.now)]);
  assert.equal(commentCalls(e.github).length, 1);
  assert.equal(e.notices.length, 1);
});

test('不是 error 级别或不是 JSON 的事件被忽略，不触碰任何外部依赖', async () => {
  const e = env();
  await e.run([
    { id: '1', timestamp: T0, message: JSON.stringify({ level: 'warn', message: 'slow', context: 'A' }) },
    { id: '2', timestamp: T0, message: '[Nest] 1  - ERROR plain' },
  ]);
  assert.equal(e.github.calls.length, 0);
  assert.equal(e.store.items.size, 0);
  assert.equal(e.store.quota.size, 0);
});

test('脱敏先于存储和发送：Issue、通知、记录、分诊自己的日志里都没有邮箱和订单号原文', async () => {
  const e = env();
  await e.run([ev('send failed to=alice@example.com order 2021000000000000')]);
  const everything = JSON.stringify([e.github.calls, e.notices, [...e.store.items.values()], e.logs]);
  assert.ok(!everything.includes('alice@example.com'));
  assert.ok(!everything.includes('2021000000000000'));
  assert.ok(everything.includes('<email>'));
});

test('通知失败不会撤销已开的 Issue，但会让本次处理报错', async () => {
  const e = env();
  e.deps.notify = async () => { throw new Error('sns down'); };
  await assert.rejects(e.run([ev('failure alpha')]), /sns down/);
  assert.equal([...e.store.items.values()][0].state, 'open');
});

const UNKNOWN = 'Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx='; // 规则认不出来的 base64 串

test('可疑残留被整段扣留：标题、正文、通知、记录里没有原文，代码帧保留，日志只有检查类别', async () => {
  const e = env();
  await e.run([ev(`rejected ${UNKNOWN}`)]);
  const { issue } = issueCalls(e.github)[0];
  assert.equal(issue.title, '[mysecretary] 已扣留：疑似含敏感信息');
  assert.ok(issue.body.includes('部分内容已扣留'));
  assert.ok(issue.body.includes('/app/dist/x.service.js:1:1'));
  const everything = JSON.stringify([e.github.calls, e.notices, [...e.store.items.values()], e.logs]);
  assert.ok(!leaks(everything, UNKNOWN));
  assert.ok(e.logs.some((l) => l.includes('withheld=long-random-string')));
  assert.equal([...e.store.items.values()][0].title, '[mysecretary] 已扣留：疑似含敏感信息');
});

test('凭证词附近检查扣留整段：标题、正文、通知、记录里没有原文，代码帧保留，日志只有检查类别', async () => {
  const CRED_PHRASE = 'Zq8Xw3Er5Ty7Ui9'; // [ 破坏了规则表的分隔符匹配，但闸门的逐段扫描仍触发 credential-phrase-residue
  const e = env();
  await e.run([ev(`rejected token [${CRED_PHRASE}] expired`)]);
  const { issue } = issueCalls(e.github)[0];
  assert.equal(issue.title, '[mysecretary] 已扣留：疑似含敏感信息');
  assert.ok(issue.body.includes('部分内容已扣留'));
  assert.ok(issue.body.includes('/app/dist/x.service.js:1:1'));
  const everything = JSON.stringify([e.github.calls, e.notices, [...e.store.items.values()], e.logs]);
  assert.ok(!leaks(everything, CRED_PHRASE));
  assert.ok(e.logs.some((l) => l.includes('withheld=credential-phrase-residue')));
  assert.equal([...e.store.items.values()][0].title, '[mysecretary] 已扣留：疑似含敏感信息');
});

test('被扣留的错误再次出现：次数累加，不开新 Issue，复发评论里没有原文', async () => {
  const e = env();
  await e.run([ev(`rejected ${UNKNOWN}`, T0)]);
  await e.run([ev(`rejected ${UNKNOWN}`, T0 + 1000)]);
  assert.equal(issueCalls(e.github).length, 1);
  assert.equal([...e.store.items.values()][0].count, 2);

  e.clock.now = T0 + 7 * HOUR;
  await e.run([ev(`rejected ${UNKNOWN}`, e.clock.now)]);
  assert.equal(commentCalls(e.github).length, 1);
  assert.ok(!leaks(JSON.stringify(commentCalls(e.github)), UNKNOWN));
});

test('不同的被扣留错误各开一个 Issue：指纹来自扣留之前的内容，不会被合并', async () => {
  const e = env();
  await e.run([ev(`rejected alpha ${UNKNOWN}`), ev(`exploded beta ${UNKNOWN}`)]);
  assert.equal(issueCalls(e.github).length, 2);
});
