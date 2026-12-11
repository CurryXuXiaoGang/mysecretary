import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint } from './fingerprint.mjs';

const base = {
  project: 'mysecretary',
  context: 'AlipayOrdersService',
  message: '通知入账失败 notify_id=notify-1 order=1：database is down',
  stack: 'Error: database is down\n    at AlipayOrdersService.settle (/app/dist/billing/alipay/alipay-orders.service.js:210:15)\n    at async run (/app/dist/x.js:1:1)',
};

test('输出是 12 位十六进制', () => {
  assert.match(fingerprint(base), /^[0-9a-f]{12}$/);
});

test('只有订单号、数字或 UUID 不同：指纹相同', () => {
  const other = {
    ...base,
    message: '通知入账失败 notify_id=notify-99 order=48213：database is down',
  };
  assert.equal(fingerprint(other), fingerprint(base));

  const withUuid = (id) => ({ ...base, message: `聊天回复失败 user=${id}：upstream 500` });
  assert.equal(
    fingerprint(withUuid('2d7f2f40-8b0e-4c6a-9d1f-0a1b2c3d4e5f')),
    fingerprint(withUuid('9a8b7c6d-1111-2222-3333-444455556666')),
  );
});

test('堆栈行列号变化：指纹相同', () => {
  const shifted = { ...base, stack: base.stack.replace(':210:15', ':233:9') };
  assert.equal(fingerprint(shifted), fingerprint(base));
});

test('上下文不同：指纹不同', () => {
  assert.notEqual(fingerprint({ ...base, context: 'OrderRefundService' }), fingerprint(base));
});

test('消息首行不同：指纹不同', () => {
  assert.notEqual(fingerprint({ ...base, message: '通知收尾退款失败 notify_id=1 order=1：boom' }), fingerprint(base));
});

test('首个应用代码帧不同：指纹不同；依赖库和 Node 内部的帧被跳过', () => {
  const otherFrame = {
    ...base,
    stack: 'Error: x\n    at Foo.bar (/app/dist/other/other.service.js:5:5)',
  };
  assert.notEqual(fingerprint(otherFrame), fingerprint(base));

  const withLibFrames = {
    ...base,
    stack: [
      'Error: database is down',
      '    at Client.query (/app/node_modules/pg/lib/client.js:500:10)',
      '    at node:internal/process/task_queues:95:5',
      '    at AlipayOrdersService.settle (/app/dist/billing/alipay/alipay-orders.service.js:999:1)',
    ].join('\n'),
  };
  assert.equal(fingerprint(withLibFrames), fingerprint(base));
});

test('项目名不同：指纹不同', () => {
  assert.notEqual(fingerprint({ ...base, project: 'other-project' }), fingerprint(base));
});

test('没有堆栈也能算，且与有堆栈的不同', () => {
  const noStack = { ...base, stack: '' };
  assert.match(fingerprint(noStack), /^[0-9a-f]{12}$/);
  assert.notEqual(fingerprint(noStack), fingerprint(base));
});

test('同样输入多次计算结果一致', () => {
  assert.equal(fingerprint(base), fingerprint({ ...base }));
});
