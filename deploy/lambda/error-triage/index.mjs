import { gunzipSync } from 'node:zlib';
import { triage } from './triage.mjs';
import { createGithub } from './github.mjs';
import { createDynamoStore, createTokenProvider, createNotifier } from './aws.mjs';

// CloudWatch Logs 订阅送来的负载是 gzip 加 Base64 的 JSON；损坏时直接抛错，让 Lambda 报错告警，不要静默成功。
export function decodeLogsPayload(event) {
  return JSON.parse(gunzipSync(Buffer.from(event.awslogs.data, 'base64')).toString('utf8'));
}

export async function handleEvent(event, { project, config, deps }) {
  const payload = decodeLogsPayload(event);
  if (payload.messageType !== 'DATA_MESSAGE') return; // 订阅建立时的控制消息，不含日志
  await triage({
    project,
    logGroup: payload.logGroup,
    logStream: payload.logStream,
    events: payload.logEvents,
    deps,
    config,
  });
}

async function loadSdk() {
  const [dynamo, secrets, sns] = await Promise.all([
    import('@aws-sdk/client-dynamodb'),
    import('@aws-sdk/client-secrets-manager'),
    import('@aws-sdk/client-sns'),
  ]);
  return { dynamo, secrets, sns };
}

export async function buildRuntime(env = process.env, modules) {
  const need = (name) => {
    if (!env[name]) throw new Error(`缺少环境变量 ${name}`);
    return env[name];
  };
  const project = need('PROJECT_NAME');
  const dailyLimit = Number(need('DAILY_NEW_ISSUE_LIMIT'));
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1) throw new Error('DAILY_NEW_ISSUE_LIMIT 必须是正整数');

  const tokenSecretId = need('TOKEN_SECRET_ID');
  const issueRepo = need('ISSUE_REPO');
  const allowPublic = env.ALLOW_PUBLIC_ISSUE_REPO === 'true';
  const tableName = need('TABLE_NAME');
  const alertTopicArn = need('ALERT_TOPIC_ARN');

  const { dynamo, secrets, sns } = modules ?? (await loadSdk());
  const secretsClient = new secrets.SecretsManagerClient({});
  const getToken = createTokenProvider({
    fetchSecret: async () =>
      (await secretsClient.send(new secrets.GetSecretValueCommand({ SecretId: tokenSecretId }))).SecretString,
  });

  return {
    project,
    config: { dailyLimit },
    deps: {
      store: createDynamoStore({ client: new dynamo.DynamoDBClient({}), sdk: dynamo, table: tableName }),
      github: createGithub({ repo: issueRepo, getToken, allowPublic }),
      notify: createNotifier({ client: new sns.SNSClient({}), sdk: sns, topicArn: alertTopicArn }),
      now: () => Date.now(),
      // 分诊自己的日志只有指纹、次数和 Issue 编号，不含日志原文
      log: (line) => console.log(line),
    },
  };
}

let runtime;
export async function handler(event) {
  runtime ??= buildRuntime().catch((err) => {
    runtime = undefined; // 配置有误时下次调用重试，而不是把失败缓存起来
    throw err;
  });
  return handleEvent(event, await runtime);
}
