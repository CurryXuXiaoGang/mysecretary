import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFeedbackIssue } from './github.mjs';

const base = (over = {}) => ({
  project: 'mysecretary',
  id: '42',
  category: 'idea',
  platform: 'android',
  appVersion: '1.0.0',
  createdAt: new Date('2026-12-15T02:59:00.000Z'),
  message: '日历页点今天没反应，助手回复也变慢了',
  truncated: false,
  withheld: false,
  ...over,
});

test('标题、机器标记、表格和标签', () => {
  const { title, body, labels } = buildFeedbackIssue(base());
  assert.equal(title, '[mysecretary] [反馈] 日历页点今天没反应，助手回复也变慢了');
  assert.equal(body.split('\n')[0], '<!-- feedback project=mysecretary id=42 v=1 -->');
  assert.ok(body.includes('| 分类 | 建议 |'));
  assert.ok(body.includes('| 平台 | android |'));
  assert.ok(body.includes('| App 版本 | 1.0.0 |'));
  assert.ok(body.includes('| 提交时间 | 2026-12-15T02:59:00.000Z |'));
  assert.ok(body.includes('| 反馈编号 | 42 |'));
  assert.deepEqual(labels, ['project:mysecretary', 'source:ui-user-feedback']);
});

for (const [category, text] of [['bug', '问题'], ['idea', '建议'], ['other', '其他']]) {
  test(`分类 ${category}：标签不变，分类只写在正文表格里`, () => {
    const { body, labels } = buildFeedbackIssue(base({ category }));
    assert.deepEqual(labels, ['project:mysecretary', 'source:ui-user-feedback']);
    assert.ok(body.includes(`| 分类 | ${text} |`));
    for (const old of ['auto-triage', 'source:cloudwatch', 'user-feedback', 'cat:']) {
      assert.ok(!labels.some((l) => l === old || l.startsWith(old)), `不应带 ${old}`);
    }
    assert.ok(!labels.some((l) => l.startsWith('feedback:')));
  });
}

test('平台和版本为空时显示为 -', () => {
  const { body } = buildFeedbackIssue(base({ platform: null, appVersion: null }));
  assert.ok(body.includes('| 平台 | - |'));
  assert.ok(body.includes('| App 版本 | - |'));
});

test('标题只取反馈的第一行，超过 120 个字符时截断', () => {
  assert.equal(buildFeedbackIssue(base({ message: '第一行\n第二行' })).title, '[mysecretary] [反馈] 第一行');
  const long = buildFeedbackIssue(base({ message: 'x'.repeat(300) })).title;
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('…'));
});

test('反馈内容在代码围栏里，内容里的三个反引号不会提前关闭围栏', () => {
  const { body } = buildFeedbackIssue(base({ message: '请 @someone 看下 ![](https://example.com/x.png)\n```\n# 逃逸的标题\n```' }));
  const lines = body.split('\n');
  const fences = lines.flatMap((l, i) => (l === '```' ? [i] : []));
  assert.equal(fences.length, 2, '只有开头和结尾两个围栏');
  const mention = lines.findIndex((l) => l.includes('@someone'));
  const heading = lines.findIndex((l) => l.includes('# 逃逸的标题'));
  assert.ok(fences[0] < mention && mention < fences[1]);
  assert.ok(fences[0] < heading && heading < fences[1]);
});

test('被扣留时标题和正文都是占位，并带说明', () => {
  const { title, body } = buildFeedbackIssue(base({ message: '已扣留：疑似含敏感信息', withheld: true }));
  assert.equal(title, '[mysecretary] [反馈] 已扣留：疑似含敏感信息');
  assert.ok(body.includes('内容已扣留'));
});

test('截断时追加说明', () => {
  const { body } = buildFeedbackIssue(base({ truncated: true }));
  assert.ok(body.includes('内容过长，已截断'));
});

test('缺少项目名时拒绝开 Issue', () => {
  assert.throws(() => buildFeedbackIssue(base({ project: '' })), /缺少项目名/);
});
