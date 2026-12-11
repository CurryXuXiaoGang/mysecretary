// AWS 适配层：把 triage.mjs 需要的"记录存储、令牌、通知"接到 DynamoDB、Secrets Manager 和 SNS 上。
// SDK 的类由调用方传入（Lambda 运行时自带 SDK v3），所以这个包没有 npm 依赖，测试里也不需要安装 SDK。

const str = (v) => ({ S: String(v) });
const num = (v) => ({ N: String(v) });
const attr = (v) => (typeof v === 'number' ? num(v) : str(v));
const fromAttr = (a) => ('N' in a ? Number(a.N) : a.S);
const unmarshal = (item) => (item ? Object.fromEntries(Object.entries(item).map(([k, a]) => [k, fromAttr(a)])) : undefined);
const conditionFailed = (e) => e?.name === 'ConditionalCheckFailedException';

// state、count 是 DynamoDB 的保留字，表达式里的属性名一律用别名
function setClause(patch) {
  const names = {};
  const values = {};
  const parts = [];
  Object.entries(patch).forEach(([k, v], i) => {
    names[`#k${i}`] = k;
    values[`:v${i}`] = attr(v);
    parts.push(`#k${i} = :v${i}`);
  });
  return { UpdateExpression: `SET ${parts.join(', ')}`, ExpressionAttributeNames: names, ExpressionAttributeValues: values };
}

export function createDynamoStore({ client, sdk, table }) {
  const send = (Command, input) => client.send(new Command({ TableName: table, ...input }));
  const key = (pk) => ({ pk: str(pk) });

  return {
    async get(pk) {
      const out = await send(sdk.GetItemCommand, { Key: key(pk), ConsistentRead: true });
      return unmarshal(out.Item);
    },

    // 没有记录、记录已过期、或遗留的占位（超过 staleBeforeMs）时才写入成功
    async claim(pk, item, { nowSec, staleBeforeMs }) {
      try {
        await send(sdk.PutItemCommand, {
          Item: Object.fromEntries(Object.entries(item).map(([k, v]) => [k, attr(v)])),
          ConditionExpression: 'attribute_not_exists(pk) OR expires_at <= :nowSec OR (#st = :creating AND claimed_at < :stale)',
          ExpressionAttributeNames: { '#st': 'state' },
          ExpressionAttributeValues: { ':nowSec': num(nowSec), ':creating': str('creating'), ':stale': num(staleBeforeMs) },
        });
        return true;
      } catch (e) {
        if (conditionFailed(e)) return false;
        throw e;
      }
    },

    async finalize(pk, patch) {
      await send(sdk.UpdateItemCommand, { Key: key(pk), ...setClause(patch) });
    },

    // 记录已被 TTL 清掉时不要凭空建出半条记录，所以要求记录存在；不存在就算了，下次出现会按新错误处理
    async addOccurrences(pk, { count, lastSeen, expiresAt }) {
      try {
        await send(sdk.UpdateItemCommand, {
          Key: key(pk),
          UpdateExpression: 'ADD #cnt :n SET last_seen = :ls, expires_at = :ea',
          ConditionExpression: 'attribute_exists(pk)',
          ExpressionAttributeNames: { '#cnt': 'count' },
          ExpressionAttributeValues: { ':n': num(count), ':ls': num(lastSeen), ':ea': num(expiresAt) },
        });
      } catch (e) {
        if (!conditionFailed(e)) throw e;
      }
    },

    async markCommented(pk, { at, count }) {
      try {
        await send(sdk.UpdateItemCommand, {
          Key: key(pk),
          ...setClause({ last_commented_at: at, last_commented_count: count }),
          ConditionExpression: 'attribute_exists(pk)',
        });
      } catch (e) {
        if (!conditionFailed(e)) throw e;
      }
    },

    // 只删自己的占位：状态还是 creating 且占位时间一致，不会误删别人接管后的占位或已经开好的记录
    async release(pk, claimedAt) {
      try {
        await send(sdk.DeleteItemCommand, {
          Key: key(pk),
          ConditionExpression: '#st = :creating AND claimed_at = :at',
          ExpressionAttributeNames: { '#st': 'state' },
          ExpressionAttributeValues: { ':creating': str('creating'), ':at': num(claimedAt) },
        });
      } catch (e) {
        if (!conditionFailed(e)) throw e;
      }
    },

    async takeQuota(pk, limit, expiresAt) {
      try {
        await send(sdk.UpdateItemCommand, {
          Key: key(pk),
          UpdateExpression: 'ADD new_issues :one SET expires_at = :ea',
          ConditionExpression: 'attribute_not_exists(new_issues) OR new_issues < :limit',
          ExpressionAttributeValues: { ':one': num(1), ':ea': num(expiresAt), ':limit': num(limit) },
        });
        return true;
      } catch (e) {
        if (conditionFailed(e)) return false;
        throw e;
      }
    },

    async returnQuota(pk) {
      await send(sdk.UpdateItemCommand, {
        Key: key(pk),
        UpdateExpression: 'ADD new_issues :minus',
        ExpressionAttributeValues: { ':minus': num(-1) },
      });
    },
  };
}

// 令牌缓存 5 分钟：轮换令牌后最多 5 分钟生效，不用等冷启动，也不用每次调 Secrets Manager
export function createTokenProvider({ fetchSecret, now = Date.now, ttlMs = 300_000 }) {
  let value;
  let fetchedAt = 0;
  return async () => {
    if (value && now() - fetchedAt < ttlMs) return value;
    value = String(await fetchSecret()).trim();
    fetchedAt = now();
    return value;
  };
}

// SNS 的主题（Subject）只能是 ASCII 且不超过 100 个字符，正文可以是中文
export function createNotifier({ client, sdk, topicArn }) {
  return async ({ subject, message }) => {
    await client.send(
      new sdk.PublishCommand({
        TopicArn: topicArn,
        Subject: String(subject).replace(/[^\x20-\x7e]/g, '?').slice(0, 100),
        Message: message,
      }),
    );
  };
}
