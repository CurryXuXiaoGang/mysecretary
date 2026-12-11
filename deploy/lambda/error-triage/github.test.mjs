import test from 'node:test';
import assert from 'node:assert/strict';
import { createGithub, buildIssue, buildComment } from './github.mjs';

const TOKEN = 'github_pat_SECRETSECRETSECRET';

function fakeFetch({ isPrivate = true, repoStatus = 200, issueStatus = 201, commentStatus = 201 } = {}) {
  const calls = [];
  const impl = async (url, opts = {}) => {
    calls.push({ url, method: opts.method, headers: opts.headers, body: opts.body && JSON.parse(opts.body), signal: opts.signal });
    const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(data) });
    if (opts.method === 'GET' && url.endsWith('/repos/o/curry-issue')) {
      return reply(repoStatus, repoStatus === 200 ? { private: isPrivate } : { message: 'Not Found' });
    }
    if (opts.method === 'POST' && url.endsWith('/issues')) {
      return reply(issueStatus, issueStatus === 201 ? { number: 7, html_url: 'https://github.com/o/curry-issue/issues/7' } : { message: 'Bad credentials' });
    }
    if (opts.method === 'POST' && url.endsWith('/issues/7/comments')) return reply(commentStatus, { id: 1 });
    throw new Error(`unexpected request ${opts.method} ${url}`);
  };
  return { impl, calls };
}

const gh = (f, extra = {}) => createGithub({ repo: 'o/curry-issue', getToken: async () => TOKEN, fetchImpl: f.impl, ...extra });

const sample = {
  project: 'mysecretary',
  fingerprint: 'abc123def456',
  context: 'LlmService',
  message: 'Tool x failed',
  stack: 'Error: x\n    at a (/app/a.js:1:1)',
  truncated: false,
  firstSeen: new Date('2026-12-11T03:04:05.000Z'),
  logGroup: '/ecs/mysecretary',
  logStream: 'backend/backend/abc',
};

test('私有仓库：先确认私有，再开 Issue，请求带令牌、版本头和超时', async () => {
  const f = fakeFetch();
  const out = await gh(f).createIssue(buildIssue(sample));
  assert.deepEqual(out, { number: 7, url: 'https://github.com/o/curry-issue/issues/7' });
  assert.deepEqual(f.calls.map((c) => `${c.method} ${c.url.replace('https://api.github.com', '')}`), ['GET /repos/o/curry-issue', 'POST /repos/o/curry-issue/issues']);
  for (const c of f.calls) {
    assert.equal(c.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(c.headers['X-GitHub-Api-Version'], '2022-11-28');
    assert.ok(c.signal, '应带超时信号');
  }
});

test('公开仓库：拒绝开 Issue，也拒绝追加评论，不发出任何写请求', async () => {
  const f = fakeFetch({ isPrivate: false });
  await assert.rejects(gh(f).createIssue(buildIssue(sample)), /不是私有/);
  await assert.rejects(gh(f).addComment(7, 'hi'), /不是私有/);
  assert.ok(f.calls.every((c) => c.method === 'GET'));
});

test('查不到仓库：拒绝开 Issue，不发出写请求', async () => {
  const f = fakeFetch({ repoStatus: 404 });
  await assert.rejects(gh(f).createIssue(buildIssue(sample)), /404/);
  assert.ok(f.calls.every((c) => c.method === 'GET'));
});

test('返回 401 时抛错，错误信息里没有令牌', async () => {
  const f = fakeFetch({ issueStatus: 401 });
  await assert.rejects(gh(f).createIssue(buildIssue(sample)), (e) => {
    assert.match(e.message, /401/);
    assert.ok(!e.message.includes(TOKEN));
    return true;
  });
});

test('私有校验结果在同一个实例里只查一次', async () => {
  const f = fakeFetch();
  const g = gh(f);
  await g.createIssue(buildIssue(sample));
  await g.createIssue(buildIssue(sample));
  await g.addComment(7, 'hi');
  assert.equal(f.calls.filter((c) => c.method === 'GET').length, 1);
});

test('追加评论走评论接口', async () => {
  const f = fakeFetch();
  await gh(f).addComment(7, '又出现 3 次');
  const post = f.calls.find((c) => c.method === 'POST');
  assert.ok(post.url.endsWith('/repos/o/curry-issue/issues/7/comments'));
  assert.deepEqual(post.body, { body: '又出现 3 次' });
});

test('分诊对 GitHub 能做的事只有开 Issue 和追加评论，没有重开、关闭或修改 Issue 的操作', () => {
  const g = createGithub({ repo: 'o/curry-issue', getToken: async () => TOKEN, fetchImpl: fakeFetch().impl });
  assert.deepEqual(Object.keys(g).sort(), ['addComment', 'createIssue']);
});

test('buildIssue：标题前缀、标签、正文第一行机器标记', () => {
  const issue = buildIssue(sample);
  assert.ok(issue.title.startsWith('[mysecretary] LlmService Tool x failed'));
  assert.deepEqual(issue.labels, ['project:mysecretary', 'auto-triage']);
  assert.equal(issue.body.split('\n')[0], '<!-- triage project=mysecretary fp=abc123def456 v=1 -->');
  assert.ok(issue.body.includes('Error: x'));
  assert.ok(issue.body.includes('/ecs/mysecretary'));
  assert.ok(!issue.body.includes('已截断'));
});

test('buildIssue：标题单行且不超过 120 个字符，消息里的换行不进标题', () => {
  const issue = buildIssue({ ...sample, message: `first line ${'x'.repeat(300)}\nsecond line` });
  assert.ok(issue.title.length <= 120);
  assert.ok(!issue.title.includes('\n'));
  assert.ok(issue.title.endsWith('…'));
  assert.ok(issue.body.includes('second line'));
});

test('buildIssue：被截断时正文注明，消息里的代码围栏被转义', () => {
  const issue = buildIssue({ ...sample, truncated: true, message: 'has ``` fence' });
  assert.ok(issue.body.includes('已截断'));
  assert.ok(!issue.body.includes('has ```'));
});

test('buildIssue：缺项目名时拒绝', () => {
  assert.throws(() => buildIssue({ ...sample, project: '' }), /项目名/);
  assert.throws(() => buildIssue({ ...sample, project: undefined }), /项目名/);
});

test('buildComment：写明新增次数和累计次数', () => {
  const c = buildComment({ newCount: 12, total: 40, lastSeen: new Date('2026-12-11T09:00:00.000Z') });
  assert.ok(c.includes('12'));
  assert.ok(c.includes('40'));
  assert.ok(c.includes('2026-12-11T09:00:00.000Z'));
});
