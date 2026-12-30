#!/usr/bin/env node
'use strict';

// 容器入口：用环境变量里的密钥（来自 Secrets Manager）和你自己的配置 YAML 拼出 config.yaml，
// 再启动传进来的命令（默认 node dist/main）。应用本身的配置加载方式不变，仍然只读 config.yaml。
// 一次性任务（数据库初始化、管理脚本）用命令覆盖，同样先经过这里拿到配置。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

function loadYaml() {
  try {
    return require('js-yaml');
  } catch {
    // 在仓库里直接跑测试时，js-yaml 在 backend/node_modules 下
    return require(path.join(__dirname, '..', '..', 'backend', 'node_modules', 'js-yaml'));
  }
}

const ALIPAY_REQUIRED = ['app_id', 'app_private_key', 'alipay_public_key', 'seller_id', 'notify_url'];
// 网页充值用的另一个支付宝应用，写在 alipay.web 下
const ALIPAY_WEB = ['app_id', 'app_private_key', 'alipay_public_key'];

const isBlank = (value) =>
  value === undefined || value === null || String(value).trim() === '' || /^YOUR_/.test(String(value));

function buildDatabaseUrl(env) {
  const port = env.DB_PORT || '5432';
  const sslmode = env.DB_SSLMODE || 'verify-full';
  const auth = `${encodeURIComponent(env.DB_USER)}:${encodeURIComponent(env.DB_PASSWORD)}`;
  const params = [];
  if (sslmode !== 'disable') {
    params.push(`sslmode=${sslmode}`);
    if (sslmode === 'verify-full' || sslmode === 'verify-ca') {
      params.push(`sslrootcert=${encodeURIComponent(env.DB_SSLROOTCERT || '/app/certs/rds-global-bundle.pem')}`);
    }
  }
  // RDS 默认时区是 UTC；让每个连接都用北京时间，这样 timestamp（不带时区）列的 now() 默认值
  // 与进程时区一致，不会比实际时间早 8 小时
  params.push(`options=${encodeURIComponent('-c timezone=Asia/Shanghai')}`);
  return `postgresql://${auth}@${env.DB_HOST}:${port}/${env.DB_NAME}?${params.join('&')}`;
}

// 返回 { config, problems }：problems 里只写缺了哪一项，绝不包含任何密钥的值
function buildConfig(env, yaml = loadYaml()) {
  const problems = [];

  let base = {};
  if (isBlank(env.APP_CONFIG_YAML)) {
    problems.push('APP_CONFIG_YAML（你的配置，来自 Secrets Manager）');
  } else {
    try {
      const parsed = yaml.load(env.APP_CONFIG_YAML);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('顶层必须是键值对');
      base = parsed;
    } catch (err) {
      problems.push(`APP_CONFIG_YAML 不是合法的 YAML（${err.message}）`);
    }
  }

  for (const name of ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'PUBLIC_URL', 'LOGIN_URL']) {
    if (isBlank(env[name])) problems.push(name);
  }

  const deepseek = { base_url: 'https://api.deepseek.com/v1', model: 'deepseek-chat', ...(base.deepseek || {}) };
  if (isBlank(deepseek.api_key)) problems.push('deepseek.api_key');

  // 云端永远是生产计费模式（走真实的支付宝支付），所以支付宝的五项配置都是必填，缺了就启动失败。
  // 密钥内容是否可用由后端启动时自己检查；这里只管有没有填（占位符 YOUR_* 也算没填），并且只报名字、不报值。
  const alipay = base.alipay && typeof base.alipay === 'object' && !Array.isArray(base.alipay) ? base.alipay : {};
  for (const key of ALIPAY_REQUIRED) if (isBlank(alipay[key])) problems.push(`alipay.${key}`);
  // 网页那组整组不填是网页充值还没开通，照常启动；只填一部分多半是漏了
  const webMissing = ALIPAY_WEB.filter((key) => isBlank(alipay.web?.[key]));
  if (webMissing.length < ALIPAY_WEB.length) problems.push(...webMissing.map((key) => `alipay.web.${key}`));

  // 下面这些是云端固定的设置，用户 YAML 里写了也会被覆盖
  const config = {
    ...base,
    app: { ...(base.app || {}), port: Number(env.PORT || 3000), env: 'production', mode: 'production', public_url: env.PUBLIC_URL },
    auth: { login_url: env.LOGIN_URL },
    database: { ...(base.database || {}), url: problems.length ? undefined : buildDatabaseUrl(env) },
    llm: { ...(base.llm || {}), provider: 'deepseek' },
    deepseek,
    // 云端由应用栈注入分诊函数名；没注入（本地、测试）就不写，后端只存库
    ...(isBlank(env.FEEDBACK_SYNC_FUNCTION) ? {} : { feedback: { ...(base.feedback || {}), sync_function: env.FEEDBACK_SYNC_FUNCTION } }),
  };

  return { config, problems };
}

function main(argv, env) {
  const yaml = loadYaml();
  const { config, problems } = buildConfig(env, yaml);

  if (problems.length > 0) {
    console.error('[entrypoint] 启动失败，缺少或无效的配置项：');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }

  const configPath = env.CONFIG_PATH || '/app/config.yaml';
  fs.writeFileSync(configPath, yaml.dump(config), { mode: 0o600 });
  console.log(`[entrypoint] 已生成 ${configPath}（app.env=production, app.mode=production, llm=deepseek）`);

  const command = argv.slice(2);
  const [cmd, ...args] = command.length > 0 ? command : ['node', 'dist/main'];
  const child = spawn(cmd, args, { stdio: 'inherit', cwd: path.dirname(configPath) });

  // 作为 PID 1 要把停止信号转发给应用，ECS 发 SIGTERM 才能让它优雅退出
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => child.kill(signal));
  child.on('error', (err) => {
    console.error(`[entrypoint] 无法启动 ${cmd}：${err.message}`);
    process.exit(127);
  });
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 128 + (os.constants.signals[signal] || 0) : 1)));
}

if (require.main === module) main(process.argv, process.env);

module.exports = { buildConfig, buildDatabaseUrl };
