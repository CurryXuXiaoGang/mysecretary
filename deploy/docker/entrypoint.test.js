'use strict';
// 运行：node --test deploy/docker/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildConfig, buildDatabaseUrl } = require('./entrypoint');

const ALIPAY_YAML = `
alipay:
  app_id: "2021000000000000"
  app_private_key: FAKE-PRIVATE-KEY-DO-NOT-LOG
  alipay_public_key: FAKE-ALIPAY-PUBLIC-KEY
  seller_id: "2088000000000000"
  notify_url: https://mysecretary.curryxu.com/api/billing/alipay/notify
`;

const USER_YAML = `
deepseek:
  api_key: sk-test-123
  model: deepseek-reasoner
batch_compute:
  cron_start: "0 2 * * *"
${ALIPAY_YAML}`;

// 缺 DeepSeek key、但支付宝配置齐全的用户配置：用来单独测 DeepSeek key 缺失
const YAML_WITHOUT_DEEPSEEK_KEY = `deepseek:\n  model: x\n${ALIPAY_YAML}`;

const goodEnv = () => ({
  APP_CONFIG_YAML: USER_YAML,
  DB_HOST: 'db.example.internal',
  DB_NAME: 'mysecretary',
  DB_USER: 'app',
  DB_PASSWORD: 'p@ss:w/rd#1',
  PUBLIC_URL: 'https://mysecretary.curryxu.com',
  LOGIN_URL: 'https://curryxu.com',
});

test('merges the user YAML with the injected secrets and settings', () => {
  const { config, problems } = buildConfig(goodEnv());
  assert.deepEqual(problems, []);
  assert.equal(config.deepseek.api_key, 'sk-test-123');
  assert.equal(config.deepseek.model, 'deepseek-reasoner', 'user values for optional keys are kept');
  assert.equal(config.deepseek.base_url, 'https://api.deepseek.com/v1', 'defaults fill the gaps');
  assert.equal(config.app.public_url, 'https://mysecretary.curryxu.com');
  assert.equal(config.batch_compute.cron_start, '0 2 * * *', 'unrelated sections pass through');
  assert.equal(config.alipay.app_id, '2021000000000000', 'the payment settings pass through untouched');
  assert.equal(config.alipay.app_private_key, 'FAKE-PRIVATE-KEY-DO-NOT-LOG');
  assert.equal(config.alipay.notify_url, 'https://mysecretary.curryxu.com/api/billing/alipay/notify');
});

test('auth 由环境变量决定：线上配置里遗留的 auth、jwt 内容不能改签发方', () => {
  const yaml = `${USER_YAML}auth:\n  login_url: https://evil.example\n  trusted_client_ip_keys:\n    - "test-service-key-0123456789abcdefXYZ"\n`;
  const { config, problems } = buildConfig({ ...goodEnv(), APP_CONFIG_YAML: yaml });
  assert.deepEqual(problems, []);
  assert.deepEqual(config.auth, { login_url: 'https://curryxu.com' });
});

test('FEEDBACK_SYNC_FUNCTION 注入后写进 feedback.sync_function，覆盖用户 YAML 里手写的值', () => {
  const env = { ...goodEnv(), FEEDBACK_SYNC_FUNCTION: 'mysecretary-error-triage', APP_CONFIG_YAML: `${USER_YAML}feedback:\n  sync_function: hand-written\n` };
  const { config, problems } = buildConfig(env);
  assert.deepEqual(problems, []);
  assert.equal(config.feedback.sync_function, 'mysecretary-error-triage');
});

test('没有注入 FEEDBACK_SYNC_FUNCTION 时不生成 feedback 配置（后端只存库）', () => {
  const { config, problems } = buildConfig(goodEnv());
  assert.deepEqual(problems, []);
  assert.equal(config.feedback, undefined);
});

test('FEEDBACK_SYNC_FUNCTION 是空白或占位时当作没注入', () => {
  for (const value of ['', '   ', 'YOUR_FUNCTION']) {
    assert.equal(buildConfig({ ...goodEnv(), FEEDBACK_SYNC_FUNCTION: value }).config.feedback, undefined, JSON.stringify(value));
  }
});

test('tavily 段和 search.points 原样带进生成的配置', () => {
  const env = { ...goodEnv(), APP_CONFIG_YAML: `${USER_YAML}tavily:\n  api_key: tvly-test-123\nsearch:\n  points:\n    quick: 12\n    deep: 24\n` };
  const { config, problems } = buildConfig(env);
  assert.deepEqual(problems, []);
  assert.equal(config.tavily.api_key, 'tvly-test-123');
  assert.deepEqual(config.search, { points: { quick: 12, deep: 24 } });
});

test('没有 tavily 段不算缺配置项（联网搜索只是不开启）', () => {
  const { config, problems } = buildConfig(goodEnv());
  assert.deepEqual(problems, []);
  assert.equal(config.tavily, undefined);
});

test('the user YAML cannot override the fixed cloud settings', () => {
  const env = goodEnv();
  env.APP_CONFIG_YAML = `
deepseek: { api_key: sk-test-123 }
app: { env: development, mode: dev_test, port: 9999 }
llm: { provider: claude }
auth: { login_url: "https://evil.example" }
database: { url: "postgresql://evil" }
${ALIPAY_YAML}`;
  const { config, problems } = buildConfig(env);
  assert.deepEqual(problems, []);
  assert.equal(config.app.env, 'production');
  assert.equal(config.app.mode, 'production', 'the cloud always runs in production billing mode, even if the YAML asks for dev_test');
  assert.equal(config.app.port, 3000);
  assert.equal(config.llm.provider, 'deepseek');
  assert.equal(config.auth.login_url, 'https://curryxu.com');
  assert.match(config.database.url, /^postgresql:\/\/app:/);
});

const TZ_OPTION = 'options=-c%20timezone%3DAsia%2FShanghai';

test('builds the database URL with encoded credentials and the right SSL options', () => {
  const env = goodEnv();
  const verifyFull = buildDatabaseUrl(env);
  assert.equal(
    verifyFull,
    `postgresql://app:p%40ss%3Aw%2Frd%231@db.example.internal:5432/mysecretary?sslmode=verify-full&sslrootcert=%2Fapp%2Fcerts%2Frds-global-bundle.pem&${TZ_OPTION}`,
  );
  assert.equal(
    buildDatabaseUrl({ ...env, DB_SSLMODE: 'disable' }),
    `postgresql://app:p%40ss%3Aw%2Frd%231@db.example.internal:5432/mysecretary?${TZ_OPTION}`,
  );
  assert.equal(
    buildDatabaseUrl({ ...env, DB_SSLMODE: 'no-verify', DB_PORT: '6543' }),
    `postgresql://app:p%40ss%3Aw%2Frd%231@db.example.internal:6543/mysecretary?sslmode=no-verify&${TZ_OPTION}`,
  );
});

test('every database session uses Beijing time even when the server default is UTC (as on RDS)', async (t) => {
  const { Client } = require(path.join(__dirname, '..', '..', 'backend', 'node_modules', 'pg'));
  const base = new URL(process.env.TEST_DATABASE_URL || 'postgresql://localhost:5432/mysecretary_test');
  const user = decodeURIComponent(base.username || process.env.USER || 'postgres');
  const password = decodeURIComponent(base.password || '');
  const probeDb = `mysecretary_tzprobe_${process.pid}_test`;
  const connection = (database) => ({
    DB_HOST: base.hostname, DB_PORT: base.port || '5432', DB_NAME: database, DB_USER: user, DB_PASSWORD: password, DB_SSLMODE: 'disable',
  });
  const timezoneOf = async (connectionString) => {
    const client = new Client({ connectionString });
    await client.connect();
    try {
      return (await client.query('show timezone')).rows[0].TimeZone;
    } finally {
      await client.end();
    }
  };

  const admin = new Client({ connectionString: buildDatabaseUrl(connection('postgres')) });
  try {
    await admin.connect();
  } catch (err) {
    return t.skip(`没有可用的本机 Postgres（${err.message}）`);
  }
  try {
    await admin.query(`create database "${probeDb}"`);
    await admin.query(`alter database "${probeDb}" set timezone to 'UTC'`);

    const plain = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${base.hostname}:${base.port || '5432'}/${probeDb}`;
    assert.equal(await timezoneOf(plain), 'UTC', '对照组：不带参数时应该是服务器默认的 UTC');
    assert.equal(await timezoneOf(buildDatabaseUrl(connection(probeDb))), 'Asia/Shanghai');
  } finally {
    await admin.query(`drop database if exists "${probeDb}" with (force)`);
    await admin.end();
  }
});

test('reports a missing model API key by name', () => {
  const env = goodEnv();
  env.APP_CONFIG_YAML = YAML_WITHOUT_DEEPSEEK_KEY;
  assert.deepEqual(buildConfig(env).problems, ['deepseek.api_key']);
});

test('treats a placeholder API key as missing', () => {
  const env = goodEnv();
  env.APP_CONFIG_YAML = `deepseek:\n  api_key: YOUR_DEEPSEEK_API_KEY\n${ALIPAY_YAML}`;
  assert.deepEqual(buildConfig(env).problems, ['deepseek.api_key']);
});

test('reports every missing item at once, not just the first', () => {
  const { problems } = buildConfig({ APP_CONFIG_YAML: USER_YAML });
  for (const name of ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'PUBLIC_URL', 'LOGIN_URL']) {
    assert.ok(problems.includes(name), `${name} should be reported`);
  }
});

test('rejects YAML that is not a mapping', () => {
  const env = goodEnv();
  env.APP_CONFIG_YAML = '- just\n- a list\n';
  assert.ok(buildConfig(env).problems.some((p) => p.startsWith('APP_CONFIG_YAML 不是合法的 YAML')));
  env.APP_CONFIG_YAML = 'a: [unclosed';
  assert.ok(buildConfig(env).problems.some((p) => p.startsWith('APP_CONFIG_YAML 不是合法的 YAML')));
});

test('never puts secret values into the problems list', () => {
  const env = goodEnv();
  // 缺 DeepSeek key，并且支付宝配置缺了 notify_url：问题列表里只能有名字
  env.APP_CONFIG_YAML = YAML_WITHOUT_DEEPSEEK_KEY.replace(/\n  notify_url:.*/, '');
  const { problems } = buildConfig(env);
  assert.deepEqual(problems, ['deepseek.api_key', 'alipay.notify_url']);
  const text = JSON.stringify(problems);
  for (const secret of ['p@ss', 'sk-test-123', 'FAKE-PRIVATE-KEY-DO-NOT-LOG', 'FAKE-ALIPAY-PUBLIC-KEY', '2021000000000000', '2088000000000000']) {
    assert.ok(!text.includes(secret), `${secret} must not appear`);
  }
});

// ---- 支付宝配置：云端是生产计费模式，五项都必填 ----
const withoutAlipayKey = (key) => USER_YAML.replace(new RegExp(`\\n  ${key}:.*`), '');

for (const key of ['app_id', 'app_private_key', 'alipay_public_key', 'seller_id', 'notify_url']) {
  test(`reports a missing alipay.${key} by name, and nothing else`, () => {
    const env = goodEnv();
    env.APP_CONFIG_YAML = withoutAlipayKey(key);
    assert.notEqual(env.APP_CONFIG_YAML, USER_YAML, 'the test helper removed the line');
    assert.deepEqual(buildConfig(env).problems, [`alipay.${key}`]);
  });
}

test('lists all five payment settings when the alipay section is missing, empty or not a mapping', () => {
  const all = ['alipay.app_id', 'alipay.app_private_key', 'alipay.alipay_public_key', 'alipay.seller_id', 'alipay.notify_url'];
  for (const yamlText of ['deepseek: { api_key: sk-test-123 }\n', 'deepseek: { api_key: sk-test-123 }\nalipay:\n', 'deepseek: { api_key: sk-test-123 }\nalipay: just-a-string\n', 'deepseek: { api_key: sk-test-123 }\nalipay: [1, 2]\n']) {
    const env = goodEnv();
    env.APP_CONFIG_YAML = yamlText;
    assert.deepEqual(buildConfig(env).problems, all, yamlText);
  }
});

test('treats placeholder and blank payment settings as missing', () => {
  const env = goodEnv();
  env.APP_CONFIG_YAML = USER_YAML.replace('FAKE-PRIVATE-KEY-DO-NOT-LOG', 'YOUR_ALIPAY_APP_PRIVATE_KEY').replace('FAKE-ALIPAY-PUBLIC-KEY', '""');
  assert.deepEqual(buildConfig(env).problems, ['alipay.app_private_key', 'alipay.alipay_public_key']);
});

test('accepts an unquoted numeric app id and seller id (YAML parses them as numbers)', () => {
  const env = goodEnv();
  env.APP_CONFIG_YAML = USER_YAML.replace('app_id: "2021000000000000"', 'app_id: 2021000000000000').replace('seller_id: "2088000000000000"', 'seller_id: 2088000000000000');
  assert.deepEqual(buildConfig(env).problems, []);
});

// ---- 作为真正的进程运行 ----
const run = (env, args = []) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'entrypoint-'));
  const configPath = path.join(dir, 'config.yaml');
  const result = spawnSync(process.execPath, [path.join(__dirname, 'entrypoint.js'), ...args], {
    env: { PATH: process.env.PATH, CONFIG_PATH: configPath, ...env },
    encoding: 'utf8',
  });
  return { ...result, configPath };
};

test('process: exits non-zero, names the missing item, writes no config and starts nothing', () => {
  const env = goodEnv();
  env.APP_CONFIG_YAML = YAML_WITHOUT_DEEPSEEK_KEY;
  const marker = path.join(os.tmpdir(), `entrypoint-marker-${process.pid}`);
  const r = run(env, ['node', '-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran')`]);

  assert.equal(r.status, 1);
  assert.match(r.stderr, /deepseek\.api_key/);
  assert.ok(!fs.existsSync(r.configPath), 'no config.yaml is written');
  assert.ok(!fs.existsSync(marker), 'the application command is not started');
  assert.ok(!r.stderr.includes('sk-test') && !r.stdout.includes('sk-test'));
});

test('process: a missing payment setting also stops the container, naming it without printing any secret', () => {
  const env = goodEnv();
  env.APP_CONFIG_YAML = withoutAlipayKey('seller_id');
  const r = run(env, ['node', '-e', 'process.exit(0)']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /alipay\.seller_id/);
  assert.ok(!fs.existsSync(r.configPath));
  for (const secret of ['FAKE-PRIVATE-KEY-DO-NOT-LOG', 'FAKE-ALIPAY-PUBLIC-KEY']) {
    assert.ok(!r.stderr.includes(secret) && !r.stdout.includes(secret), `${secret} must not be printed`);
  }
});

test('process: writes a private config.yaml, runs the command, and passes its exit code through', () => {
  const r = run(goodEnv(), [
    'node',
    '-e',
    "const y=require('fs').readFileSync(process.env.CONFIG_PATH,'utf8'); console.log(y.includes('login_url: https://curryxu.com')); process.exit(3)",
  ]);

  assert.equal(r.status, 3, 'the child exit code is propagated');
  assert.match(r.stdout, /true/);
  assert.match(r.stdout, /app\.mode=production/, 'the log line says the cloud runs in production billing mode');
  assert.match(fs.readFileSync(r.configPath, 'utf8'), /mode: production/);
  assert.equal(fs.statSync(r.configPath).mode & 0o777, 0o600);
  assert.ok(!r.stdout.includes('sk-test-123') && !r.stderr.includes('sk-test-123'), 'secrets are not logged');
});

// ---- 网页支付宝应用（alipay.web）：整组可以不写，写了就要三项齐全 ----
const withWebApp = (lines) => USER_YAML.replace(ALIPAY_YAML, `${ALIPAY_YAML}  web:\n${lines.map((l) => `    ${l}\n`).join('')}`);
const WEB_APP = ['app_id: "2021000000000001"', 'app_private_key: FAKE-WEB-PRIVATE-KEY', 'alipay_public_key: FAKE-WEB-ALIPAY-PUBLIC-KEY'];
const WEB_PLACEHOLDERS = ['app_id: "YOUR_ALIPAY_WEB_APP_ID"', 'app_private_key: YOUR_ALIPAY_WEB_APP_PRIVATE_KEY', 'alipay_public_key: YOUR_ALIPAY_WEB_PUBLIC_KEY'];

test('网页那组整组不写、只有一个空的 web:、全是占位符，都照常启动', () => {
  for (const yaml of [USER_YAML, withWebApp([]), withWebApp(WEB_PLACEHOLDERS)]) assert.deepEqual(buildConfig({ ...goodEnv(), APP_CONFIG_YAML: yaml }).problems, [], yaml);
});

test('网页那组三项齐全：原样写进配置', () => {
  const { config, problems } = buildConfig({ ...goodEnv(), APP_CONFIG_YAML: withWebApp(WEB_APP) });
  assert.deepEqual(problems, []);
  assert.deepEqual(config.alipay.web, { app_id: '2021000000000001', app_private_key: 'FAKE-WEB-PRIVATE-KEY', alipay_public_key: 'FAKE-WEB-ALIPAY-PUBLIC-KEY' });
  assert.equal(config.alipay.app_id, '2021000000000000');
});

test('网页那组只填了一部分：点名缺的，不带已经填的值', () => {
  const { problems } = buildConfig({ ...goodEnv(), APP_CONFIG_YAML: withWebApp([WEB_APP[0], WEB_PLACEHOLDERS[1]]) });
  assert.deepEqual(problems, ['alipay.web.app_private_key', 'alipay.web.alipay_public_key']);
});
