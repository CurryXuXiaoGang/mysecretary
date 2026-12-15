import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFeedbackEvent } from './feedback.mjs';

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
