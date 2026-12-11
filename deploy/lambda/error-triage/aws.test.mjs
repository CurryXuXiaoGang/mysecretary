import test from 'node:test';
import assert from 'node:assert/strict';
import { createDynamoStore, createTokenProvider, createNotifier } from './aws.mjs';

// 假的 SDK：命令类只记录入参；客户端按命令名依次返回预设结果，遇到 Error 就抛出
class GetItemCommand { constructor(input) { this.input = input; } }
class PutItemCommand { constructor(input) { this.input = input; } }
class UpdateItemCommand { constructor(input) { this.input = input; } }
class DeleteItemCommand { constructor(input) { this.input = input; } }
class PublishCommand { constructor(input) { this.input = input; } }
const sdk = { GetItemCommand, PutItemCommand, UpdateItemCommand, DeleteItemCommand, PublishCommand };

const conditionFailed = () => Object.assign(new Error('The conditional request failed'), { name: 'ConditionalCheckFailedException' });

function fakeClient(replies = {}) {
  const sent = [];
  return {
    sent,
    async send(cmd) {
      const name = cmd.constructor.name;
      sent.push({ name, input: cmd.input });
      const r = replies[name];
      if (r instanceof Error) throw r;
      return r ?? {};
    },
  };
}

const store = (client) => createDynamoStore({ client, sdk, table: 'mysecretary-triage' });

test('get：强一致读，把 DynamoDB 属性还原成普通对象', async () => {
  const client = fakeClient({ GetItemCommand: { Item: { pk: { S: 'fp#p#x' }, state: { S: 'open' }, count: { N: '3' }, issue_number: { N: '7' } } } });
  const item = await store(client).get('fp#p#x');
  assert.deepEqual(item, { pk: 'fp#p#x', state: 'open', count: 3, issue_number: 7 });
  assert.equal(client.sent[0].input.ConsistentRead, true);
  assert.equal(client.sent[0].input.TableName, 'mysecretary-triage');
  assert.deepEqual(client.sent[0].input.Key, { pk: { S: 'fp#p#x' } });
});

test('get：没有记录时返回 undefined', async () => {
  assert.equal(await store(fakeClient({ GetItemCommand: {} })).get('x'), undefined);
});

test('claim：条件写入，保留字用别名；条件不满足返回 false，其他错误照常抛出', async () => {
  const ok = fakeClient();
  assert.equal(await store(ok).claim('pk1', { pk: 'pk1', state: 'creating', claimed_at: 100, count: 2 }, { nowSec: 5, staleBeforeMs: 40 }), true);
  const put = ok.sent[0].input;
  assert.deepEqual(put.Item, { pk: { S: 'pk1' }, state: { S: 'creating' }, claimed_at: { N: '100' }, count: { N: '2' } });
  assert.match(put.ConditionExpression, /attribute_not_exists\(pk\)/);
  assert.match(put.ConditionExpression, /expires_at <= :nowSec/);
  assert.match(put.ConditionExpression, /#st = :creating AND claimed_at < :stale/);
  assert.deepEqual(put.ExpressionAttributeNames, { '#st': 'state' });
  assert.deepEqual(put.ExpressionAttributeValues[':stale'], { N: '40' });

  assert.equal(await store(fakeClient({ PutItemCommand: conditionFailed() })).claim('pk1', { pk: 'pk1' }, { nowSec: 1, staleBeforeMs: 1 }), false);
  await assert.rejects(store(fakeClient({ PutItemCommand: new Error('throttled') })).claim('pk1', { pk: 'pk1' }, { nowSec: 1, staleBeforeMs: 1 }), /throttled/);
});

test('finalize：把补丁拼成 SET 表达式，名字和值都用别名', async () => {
  const client = fakeClient();
  await store(client).finalize('pk1', { state: 'open', issue_number: 7, title: 'T' });
  const u = client.sent[0].input;
  assert.equal(u.UpdateExpression, 'SET #k0 = :v0, #k1 = :v1, #k2 = :v2');
  assert.deepEqual(u.ExpressionAttributeNames, { '#k0': 'state', '#k1': 'issue_number', '#k2': 'title' });
  assert.deepEqual(u.ExpressionAttributeValues, { ':v0': { S: 'open' }, ':v1': { N: '7' }, ':v2': { S: 'T' } });
});

test('addOccurrences：累加次数、要求记录存在；记录已被清掉时不报错也不建半条记录', async () => {
  const client = fakeClient();
  await store(client).addOccurrences('pk1', { count: 3, lastSeen: 10, expiresAt: 99 });
  const u = client.sent[0].input;
  assert.equal(u.UpdateExpression, 'ADD #cnt :n SET last_seen = :ls, expires_at = :ea');
  assert.equal(u.ConditionExpression, 'attribute_exists(pk)');
  assert.deepEqual(u.ExpressionAttributeNames, { '#cnt': 'count' });

  await assert.doesNotReject(store(fakeClient({ UpdateItemCommand: conditionFailed() })).addOccurrences('pk1', { count: 1, lastSeen: 1, expiresAt: 1 }));
  await assert.rejects(store(fakeClient({ UpdateItemCommand: new Error('boom') })).addOccurrences('pk1', { count: 1, lastSeen: 1, expiresAt: 1 }), /boom/);
});

test('markCommented：要求记录存在，条件失败时忽略', async () => {
  const client = fakeClient();
  await store(client).markCommented('pk1', { at: 5, count: 9 });
  assert.equal(client.sent[0].input.ConditionExpression, 'attribute_exists(pk)');
  assert.match(client.sent[0].input.UpdateExpression, /^SET /);
  await assert.doesNotReject(store(fakeClient({ UpdateItemCommand: conditionFailed() })).markCommented('pk1', { at: 1, count: 1 }));
});

test('release：只删自己的占位；条件不满足（已被接管或已开好）时忽略', async () => {
  const client = fakeClient();
  await store(client).release('pk1', 123);
  const d = client.sent[0].input;
  assert.equal(client.sent[0].name, 'DeleteItemCommand');
  assert.equal(d.ConditionExpression, '#st = :creating AND claimed_at = :at');
  assert.deepEqual(d.ExpressionAttributeValues[':at'], { N: '123' });
  await assert.doesNotReject(store(fakeClient({ DeleteItemCommand: conditionFailed() })).release('pk1', 123));
});

test('takeQuota：条件加一；达到上限返回 false；returnQuota 减一', async () => {
  const client = fakeClient();
  assert.equal(await store(client).takeQuota('quota#p#2026-12-11', 10, 777), true);
  const u = client.sent[0].input;
  assert.equal(u.UpdateExpression, 'ADD new_issues :one SET expires_at = :ea');
  assert.equal(u.ConditionExpression, 'attribute_not_exists(new_issues) OR new_issues < :limit');
  assert.deepEqual(u.ExpressionAttributeValues[':limit'], { N: '10' });

  assert.equal(await store(fakeClient({ UpdateItemCommand: conditionFailed() })).takeQuota('q', 10, 1), false);

  const back = fakeClient();
  await store(back).returnQuota('q');
  assert.deepEqual(back.sent[0].input.ExpressionAttributeValues, { ':minus': { N: '-1' } });
});

test('令牌缓存：5 分钟内只取一次，过期后重新取，并去掉首尾空白', async () => {
  let calls = 0;
  let t = 0;
  const get = createTokenProvider({ fetchSecret: async () => { calls += 1; return `  tok-${calls}\n`; }, now: () => t });
  assert.equal(await get(), 'tok-1');
  t = 299_999;
  assert.equal(await get(), 'tok-1');
  assert.equal(calls, 1);
  t = 300_001;
  assert.equal(await get(), 'tok-2');
});

test('通知：主题只保留 ASCII 且不超过 100 个字符，正文原样发送', async () => {
  const client = fakeClient();
  await createNotifier({ client, sdk, topicArn: 'arn:aws:sns:ap-southeast-1:1:t' })({ subject: `[项目] new issue #7 ${'x'.repeat(200)}`, message: '标题\nhttps://example.com' });
  const p = client.sent[0].input;
  assert.equal(p.TopicArn, 'arn:aws:sns:ap-southeast-1:1:t');
  assert.match(p.Subject, /^[\x20-\x7e]+$/);
  assert.ok(p.Subject.length <= 100);
  assert.equal(p.Message, '标题\nhttps://example.com');
});
