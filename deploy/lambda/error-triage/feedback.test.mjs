import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFeedbackEvent, renderFeedbackIssue, handleFeedback } from './feedback.mjs';
import { leaks, memoryStore, fakeGithub } from './test-helpers.mjs';
import { createGithub } from './github.mjs';

const goodEvent = (over = {}) => ({
  type: 'feedback',
  id: '42',
  category: 'idea',
  content: '  日历页点今天没反应  ',
  platform: 'android',
  appVersion: '1.0.0',
  createdAt: '2026-12-15T02:59:00.000Z',
  ...over,
});

test('校验：合法请求被规范化，内容去掉首尾空白，缺省的平台和版本是 null', () => {
  const fb = validateFeedbackEvent(goodEvent());
  assert.equal(fb.id, '42');
  assert.equal(fb.category, 'idea');
  assert.equal(fb.content, '日历页点今天没反应');
  assert.equal(fb.platform, 'android');
  assert.equal(fb.appVersion, '1.0.0');
  assert.equal(fb.createdAt.toISOString(), '2026-12-15T02:59:00.000Z');

  const bare = validateFeedbackEvent(goodEvent({ platform: null, appVersion: undefined }));
  assert.equal(bare.platform, null);
  assert.equal(bare.appVersion, null);
});

test('校验：恰好 2000 个字符可以', () => {
  assert.equal(validateFeedbackEvent(goodEvent({ content: 'x'.repeat(2000) })).content.length, 2000);
});

const BAD = [
  ['缺少反馈编号', { id: undefined }],
  ['编号是 0', { id: '0' }],
  ['编号带小数', { id: '1.5' }],
  ['编号是科学计数法', { id: '1e3' }],
  ['分类不合法', { category: 'urgent' }],
  ['内容为空', { content: '' }],
  ['内容只有空白', { content: ' \n\t ' }],
  ['内容超过 2000 个字符', { content: 'x'.repeat(2001) }],
  ['内容不是字符串', { content: 123 }],
  ['平台不合法', { platform: 'windows' }],
  ['版本号含格式字符', { appVersion: '1.0 | [x](http://e.com)' }],
  ['版本号超过 32 个字符', { appVersion: '1'.repeat(33) }],
  ['提交时间不合法', { createdAt: 'yesterday' }],
];
for (const [name, over] of BAD) {
  test(`校验：${name}时抛错`, () => {
    assert.throws(() => validateFeedbackEvent(goodEvent(over)), Error);
  });
}

test('校验：错误消息里没有反馈内容', () => {
  assert.throws(
    () => validateFeedbackEvent(goodEvent({ category: 'urgent', content: '机密内容ABC' })),
    (err) => !String(err.message).includes('机密内容ABC'),
  );
});

const FB = (content) => validateFeedbackEvent(goodEvent({ content }));

test('渲染：邮箱和订单号被抹掉，周围的文字保留', () => {
  const { issue, rec } = renderFeedbackIssue('mysecretary', FB('我的邮箱是 alice@example.com，订单号 2021000000000000 没到账'));
  const all = `${issue.title}\n${issue.body}`;
  assert.equal(rec.withheld, false);
  assert.ok(!all.includes('alice'));
  assert.ok(!all.includes('2021000000000000'));
  assert.ok(all.includes('<email>') && all.includes('<num>') && all.includes('没到账'));
});

test('渲染：认不出的 base64 长串被整段扣留，标题和正文是占位，其余信息保留', () => {
  const secret = 'Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx=';
  const { issue, rec } = renderFeedbackIssue('mysecretary', FB(`日历同步失败，日志里是 ${secret} 请看看`));
  assert.equal(rec.withheld, true);
  assert.ok(issue.title.endsWith('已扣留：疑似含敏感信息'));
  assert.ok(!leaks(`${issue.title}\n${issue.body}`, secret));
  assert.ok(issue.body.includes('| 分类 | 建议 |'));
  assert.ok(issue.body.includes('内容已扣留'));
});

test('渲染：普通反馈原样保留', () => {
  const text = '日历页点今天没反应，助手回复也变慢了';
  const { issue, rec } = renderFeedbackIssue('mysecretary', FB(text));
  assert.equal(rec.withheld, false);
  assert.ok(issue.body.includes(text));
});

const T0 = Date.parse('2026-12-15T03:00:00.000Z');
const PK = 'fb#mysecretary#42';

function setup() {
  const logs = [];
  const notices = [];
  const store = memoryStore();
  const github = fakeGithub();
  let nowMs = T0;
  return {
    logs,
    notices,
    store,
    github,
    advance: (ms) => {
      nowMs += ms;
    },
    run: (event = goodEvent(), config = { feedbackDailyLimit: 30 }) =>
      handleFeedback({
        project: 'mysecretary',
        event,
        config,
        deps: { store, github, notify: async (n) => notices.push(n), now: () => nowMs, log: (l) => logs.push(l) },
      }),
  };
}

const created = (s) => s.github.calls.filter((c) => c.op === 'createIssue');

test('处理：开出 Issue，记录占位，通知邮件只含标题和链接', async () => {
  const s = setup();
  const r = await s.run(goodEvent({ content: '第一行摘要\n第二行的细节不该出现在邮件里' }));
  assert.deepEqual(r, { status: 'created', issueNumber: 1, issueUrl: 'https://github.com/o/curry-issue/issues/1' });
  assert.equal(created(s).length, 1);
  assert.deepEqual(created(s)[0].issue.labels, ['project:mysecretary', 'user-feedback', 'feedback:idea']);
  assert.equal(s.store.items.get(PK).state, 'open');
  assert.equal(s.store.items.get(PK).issue_number, 1);
  assert.equal(s.notices.length, 1);
  assert.equal(s.notices[0].message, `${created(s)[0].issue.title}\nhttps://github.com/o/curry-issue/issues/1`);
  assert.ok(!s.notices[0].message.includes('第二行的细节'));
});

test('处理：请求里多出来的用户信息不会进 Issue', async () => {
  const s = setup();
  await s.run(goodEvent({ userId: '777', email: 'bob@example.com', nickname: '小明' }));
  const printed = JSON.stringify(created(s)[0].issue);
  assert.ok(!printed.includes('777') && !printed.includes('bob@') && !printed.includes('小明'));
});

test('处理：同一条反馈再来一次，只返回已有的 Issue，不再开、不再发邮件', async () => {
  const s = setup();
  await s.run();
  const again = await s.run();
  assert.deepEqual(again, { status: 'exists', issueNumber: 1, issueUrl: 'https://github.com/o/curry-issue/issues/1' });
  assert.equal(created(s).length, 1);
  assert.equal(s.notices.length, 1);
});

test('处理：两个并发请求处理同一条反馈，只开出一个 Issue', async () => {
  const s = setup();
  const [a, b] = await Promise.all([s.run(), s.run()]);
  assert.equal(created(s).length, 1);
  assert.deepEqual([a.status, b.status].sort(), ['created', 'in_progress']);
});

test('处理：别人正在创建（占位未过期）时返回 in_progress，不开 Issue', async () => {
  const s = setup();
  s.store.items.set(PK, { pk: PK, state: 'creating', claimed_at: T0 - 1000, expires_at: Math.floor(T0 / 1000) + 3600 });
  assert.deepEqual(await s.run(), { status: 'in_progress' });
  assert.equal(created(s).length, 0);
});

test('处理：遗留的占位超过 10 分钟就被接管', async () => {
  const s = setup();
  s.store.items.set(PK, { pk: PK, state: 'creating', claimed_at: T0 - 11 * 60_000, expires_at: Math.floor(T0 / 1000) + 3600 });
  assert.equal((await s.run()).status, 'created');
  assert.equal(created(s).length, 1);
});

test('处理：开 Issue 失败时抛错并释放占位，重试后成功，最终只有一个 Issue', async () => {
  const s = setup();
  s.github.failCreate = true;
  await assert.rejects(s.run(), /GitHub 503/);
  assert.equal(s.store.items.has(PK), false);
  s.github.failCreate = false;
  assert.equal((await s.run()).status, 'created');
  assert.equal(s.store.items.get(PK).state, 'open');
  assert.equal(s.github.calls.length, 2);
});

const FEEDBACK_QUOTA = 'quota#mysecretary#feedback#2026-12-15';
const ERROR_QUOTA = 'quota#mysecretary#2026-12-15';

test('配额：上限 2 时第 3 条返回 quota_exceeded，没有 Issue、没有占位，打出额度用完的日志行', async () => {
  const s = setup();
  const cfg = { feedbackDailyLimit: 2 };
  assert.equal((await s.run(goodEvent({ id: '1' }), cfg)).status, 'created');
  assert.equal((await s.run(goodEvent({ id: '2' }), cfg)).status, 'created');
  assert.deepEqual(await s.run(goodEvent({ id: '3' }), cfg), { status: 'quota_exceeded' });
  assert.equal(created(s).length, 2);
  assert.equal(s.store.items.has('fb#mysecretary#3'), false);
  assert.ok(s.logs.some((l) => l.startsWith('TRIAGE_QUOTA_EXCEEDED') && l.includes('kind=feedback') && l.includes('fb=3')));
});

test('配额：与错误的配额分开计数', async () => {
  const s = setup();
  s.store.quota.set(ERROR_QUOTA, { new_issues: 10, expires_at: 0 });
  assert.equal((await s.run(goodEvent({ id: '1' }), { feedbackDailyLimit: 1 })).status, 'created');
  assert.equal(s.store.quota.get(ERROR_QUOTA).new_issues, 10, '错误的计数没有被反馈改动');
  assert.equal(s.store.quota.get(FEEDBACK_QUOTA).new_issues, 1);
  assert.equal((await s.run(goodEvent({ id: '2' }), { feedbackDailyLimit: 1 })).status, 'quota_exceeded');
});

test('配额：上限为 0 时每条都被挡住，而且不去碰存储里的计数', async () => {
  const s = setup();
  assert.deepEqual(await s.run(goodEvent(), { feedbackDailyLimit: 0 }), { status: 'quota_exceeded' });
  assert.equal(s.store.quota.size, 0);
  assert.equal(s.store.items.has(PK), false);
  assert.equal(created(s).length, 0);
});

test('配额：北京时间进入下一天后恢复', async () => {
  const s = setup();
  const cfg = { feedbackDailyLimit: 1 };
  assert.equal((await s.run(goodEvent({ id: '1' }), cfg)).status, 'created');
  assert.equal((await s.run(goodEvent({ id: '2' }), cfg)).status, 'quota_exceeded');
  s.advance(24 * 3600_000);
  assert.equal((await s.run(goodEvent({ id: '2' }), cfg)).status, 'created');
});

test('配额：开 Issue 失败时把名额还回去', async () => {
  const s = setup();
  const cfg = { feedbackDailyLimit: 1 };
  s.github.failCreate = true;
  await assert.rejects(s.run(goodEvent(), cfg), /GitHub 503/);
  assert.equal(s.store.quota.get(FEEDBACK_QUOTA).new_issues, 0);
  s.github.failCreate = false;
  assert.equal((await s.run(goodEvent(), cfg)).status, 'created');
});

function githubOverFetch({ isPrivate, allowPublic }) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push(opts.method);
    const reply = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data) });
    return opts.method === 'GET' ? reply(200, { private: isPrivate }) : reply(201, { number: 9, html_url: 'https://github.com/o/r/issues/9' });
  };
  return { calls, github: createGithub({ repo: 'o/r', getToken: async () => 'tok', allowPublic, fetchImpl }) };
}

function setupWith(github) {
  const s = setup();
  s.github = github;
  s.run = (event = goodEvent(), config = { feedbackDailyLimit: 30 }) =>
    handleFeedback({
      project: 'mysecretary',
      event,
      config,
      deps: { store: s.store, github, notify: async (n) => s.notices.push(n), now: () => T0, log: (l) => s.logs.push(l) },
    });
  return s;
}

test('公开仓库没有放行：抛错、没有写请求、占位被释放、名额还回', async () => {
  const { github, calls } = githubOverFetch({ isPrivate: false, allowPublic: false });
  const s = setupWith(github);
  await assert.rejects(s.run(), /没有显式放行/);
  assert.deepEqual(calls, ['GET']);
  assert.equal(s.store.items.has(PK), false);
  assert.equal(s.store.quota.get(FEEDBACK_QUOTA).new_issues, 0);
});

test('公开仓库放行后正常开出；私有仓库不受开关影响', async () => {
  for (const [isPrivate, allowPublic] of [[false, true], [true, false]]) {
    const { github } = githubOverFetch({ isPrivate, allowPublic });
    const r = await setupWith(github).run();
    assert.deepEqual(r, { status: 'created', issueNumber: 9, issueUrl: 'https://github.com/o/r/issues/9' });
  }
});

test('查不到仓库可见性时一律拒绝', async () => {
  const fetchImpl = async () => ({ ok: false, status: 404, text: async () => '{"message":"Not Found"}' });
  const github = createGithub({ repo: 'o/r', getToken: async () => 'tok', allowPublic: true, fetchImpl });
  await assert.rejects(setupWith(github).run(), /404/);
});

test('日志：成功、失败、被扣留三种情况下，处理程序的日志里都没有反馈内容', async () => {
  const secret = 'Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx=';
  const cases = [
    ['成功', '日历同步后少了三条任务，帮忙看看', false],
    ['失败', '助手把周会安排到了凌晨三点钟', true],
    ['被扣留', `日志里是 ${secret} 请看看`, false],
  ];
  for (const [name, content, fail] of cases) {
    const s = setup();
    s.github.failCreate = fail;
    let thrown;
    try {
      await s.run(goodEvent({ content }));
    } catch (err) {
      thrown = err;
    }
    assert.equal(Boolean(thrown), fail, `${name}：是否抛错`);
    const printed = `${s.logs.join('\n')}\n${thrown ? thrown.message : ''}`;
    assert.ok(printed.includes('fb=42'), `${name}：日志里有反馈编号`);
    assert.ok(!leaks(printed, content), `${name}：日志和错误消息里没有反馈内容`);
  }
});
