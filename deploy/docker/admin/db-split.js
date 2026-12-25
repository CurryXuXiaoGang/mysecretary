'use strict';

// 拆三库和搬账号的一次性脚本，用数据库主账号运行（见 deploy/db-split.sh 和 deploy/cfn/db-admin.yaml）。
//   step1        建 curryxu、blog 两个库和账号，不碰秘书库
//   step2        建 mysecretary_app，把秘书库里的表交给它（主账号保留成员身份，旧版本照常读写）
//   move-users   把秘书的账号搬到登录库的 users 表（表由登录服务自己建）
// 三个都可以先看说明再跑；step1、step2 可重复执行。密码只从环境变量来，任何输出都不带密码和邮箱。

const path = require('path');
const { buildDatabaseUrl } = require('../entrypoint.js');

function loadPg() {
  try {
    return require('pg');
  } catch {
    return require(path.join(__dirname, '..', '..', '..', 'backend', 'node_modules', 'pg'));
  }
}
const { Client, escapeIdentifier: ident, escapeLiteral: literal } = loadPg();

const env = process.env;
// 新账号从这个编号开始（登录库 users.id 的起点），秘书的老编号必须都比它小
const FIRST_NEW_ID = 10001;

function need(name) {
  if (!env[name]) throw new Error(`缺少环境变量 ${name}`);
  return env[name];
}

async function connect(database, user = need('DB_USER'), password = need('DB_PASSWORD')) {
  const client = new Client({
    connectionString: buildDatabaseUrl({ ...env, DB_NAME: database, DB_USER: user, DB_PASSWORD: password }),
  });
  await client.connect();
  return client;
}

async function withClient(args, fn) {
  const client = await connect(...args);
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

const exists = async (c, sql, value) => (await c.query(sql, [value])).rowCount > 0;

async function ensureRole(c, role, password) {
  const verb = (await exists(c, 'select 1 from pg_roles where rolname = $1', role)) ? 'ALTER' : 'CREATE';
  await c.query(`${verb} ROLE ${ident(role)} LOGIN PASSWORD ${literal(password)}`);
  // 主账号不是超级用户：要先成为它的成员，才能指定它为库或表的属主
  await c.query(`GRANT ${ident(role)} TO ${ident(need('DB_USER'))}`);
  console.log(`账号 ${role} 就绪`);
}

async function step1() {
  const targets = [
    { database: 'curryxu', role: 'curryxu_app', password: need('CURRYXU_DB_PASSWORD') },
    { database: 'blog', role: 'blog_app', password: need('BLOG_DB_PASSWORD') },
  ];
  await withClient([need('DB_NAME')], async (c) => {
    for (const { database, role, password } of targets) {
      await ensureRole(c, role, password);
      // PostgreSQL 15 起普通账号默认不能在 public 建表，所以库的属主必须是应用账号
      if (await exists(c, 'select 1 from pg_database where datname = $1', database)) {
        await c.query(`ALTER DATABASE ${ident(database)} OWNER TO ${ident(role)}`);
      } else {
        await c.query(`CREATE DATABASE ${ident(database)} OWNER ${ident(role)}`);
      }
      await c.query(`REVOKE CONNECT ON DATABASE ${ident(database)} FROM PUBLIC`);
      console.log(`库 ${database} 就绪，属主 ${role}`);
    }
  });
}

async function step2() {
  const database = need('DB_NAME');
  const role = 'mysecretary_app';
  await withClient([database], async (c) => {
    await c.query('BEGIN');
    await ensureRole(c, role, need('MYSECRETARY_DB_PASSWORD'));
    await c.query(`GRANT CONNECT ON DATABASE ${ident(database)} TO ${ident(role)}`);
    await c.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${ident(role)}`);
    // 自增列带的序列跟着表走，单独改会报错，所以排除掉
    const { rows: relations } = await c.query(
      `select c.relname as name, c.relkind as kind from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m','S')
          and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype in ('a','i','e'))
        order by 1`,
    );
    const word = { r: 'TABLE', p: 'TABLE', v: 'VIEW', m: 'MATERIALIZED VIEW', S: 'SEQUENCE' };
    for (const { name, kind } of relations) {
      await c.query(`ALTER ${word[kind]} public.${ident(name)} OWNER TO ${ident(role)}`);
    }
    const { rows: types } = await c.query(
      "select typname as name from pg_type where typnamespace = 'public'::regnamespace and typtype in ('e','d')",
    );
    for (const { name } of types) await c.query(`ALTER TYPE public.${ident(name)} OWNER TO ${ident(role)}`);
    await c.query(`REVOKE CONNECT ON DATABASE ${ident(database)} FROM PUBLIC`);
    await c.query('COMMIT');
    console.log(`库 ${database} 的 ${relations.length} 个表和序列已交给 ${role}`);
  });
}

const COLUMNS = [
  'id', 'email', 'password_hash', 'password_updated_at', 'nickname', 'status',
  'failed_login_count', 'locked_until', 'terms_version', 'terms_agreed_at', 'created_at', 'updated_at',
];

async function moveUsers() {
  // 时间列原样以文本搬运，避免经过 JS Date 丢掉微秒
  const select = `select ${COLUMNS.map((c) => `${c}::text as ${c}`).join(', ')} from users
                   where email is not null and status <> 2 and is_test = false order by id`;
  const rows = await withClient([need('DB_NAME')], async (source) => {
    const { rows: [{ max }] } = await source.query('select coalesce(max(id), 0)::bigint as max from users');
    if (Number(max) >= FIRST_NEW_ID) throw new Error(`秘书库最大用户编号是 ${max}，不小于 ${FIRST_NEW_ID}，停止。`);
    return (await source.query(select)).rows;
  });
  const missing = rows.filter((r) => !r.password_hash).map((r) => r.id);
  if (missing.length) throw new Error(`这些账户没有密码摘要：${missing.join(', ')}，停止。`);

  await withClient(['curryxu', 'curryxu_app', need('CURRYXU_DB_PASSWORD')], async (target) => {
    if (!(await exists(target, 'select 1 from pg_tables where schemaname = \'public\' and tablename = $1', 'users'))) {
      throw new Error('登录库里还没有 users 表：要等登录服务上线建好表再搬。');
    }
    await target.query('BEGIN');
    const { rows: clash } = await target.query('select id from users where email = any($1) or id = any($2::bigint[])', [
      rows.map((r) => r.email),
      rows.map((r) => r.id),
    ]);
    if (clash.length) throw new Error(`登录库里已有同邮箱或同编号的账户（编号 ${clash.map((r) => r.id).join(', ')}），停止，一行都没写。`);
    const placeholders = COLUMNS.map((_, i) => `$${i + 1}`).join(', ');
    for (const row of rows) {
      await target.query(`insert into users (${COLUMNS.join(', ')}) values (${placeholders})`, COLUMNS.map((c) => row[c]));
    }
    const { rows: [{ count }] } = await target.query('select count(*)::int as count from users where id < $1', [FIRST_NEW_ID]);
    if (count < rows.length) throw new Error(`写入后核对不上：应有 ${rows.length}，实有 ${count}。`);
    await target.query('COMMIT');
    console.log(`搬了 ${rows.length} 个账户；登录库里编号小于 ${FIRST_NEW_ID} 的账户现在有 ${count} 个。`);
  });
}

const COMMANDS = { step1, step2, 'move-users': moveUsers };

const command = COMMANDS[process.argv[2]];
if (!command) {
  console.error(`用法：db-split.js ${Object.keys(COMMANDS).join('|')}`);
  process.exit(2);
}
command().catch((err) => {
  console.error(`[db-split] 失败：${err.message}`);
  process.exit(1);
});
