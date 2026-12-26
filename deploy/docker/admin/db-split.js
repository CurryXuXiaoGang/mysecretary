'use strict';

// 拆三库和收尾的一次性脚本，用数据库主账号运行（见 deploy/db-split.sh 和 deploy/cfn/db-admin.yaml）。
//   step1        建 curryxu、blog 两个库和账号，不碰秘书库
//   step2        建 mysecretary_app，把秘书库里的表交给它（主账号在 revoke 之前保留成员身份，旧版本照常读写）
//   revoke       撤掉主账号在三个应用账号里的成员身份（切换稳定后执行）
// 三个都可重复执行。密码只从环境变量来，任何输出都不带密码。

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
const APP_ROLES = ['curryxu_app', 'blog_app', 'mysecretary_app'];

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

// 收尾：撤掉 step1、step2 为指定属主授给主账号的成员身份。主账号作为建账号的人仍留着 ADMIN（能重新授权），
// 但平时不再带应用账号的权限。可重复执行
async function revoke() {
  const master = need('DB_USER');
  await withClient([need('DB_NAME')], async (c) => {
    await c.query('BEGIN');
    for (const role of APP_ROLES) {
      await c.query(`REVOKE ${ident(role)} FROM ${ident(master)}`);
      const { rows: [{ still }] } = await c.query(
        "select pg_has_role(current_user, $1, 'USAGE') or pg_has_role(current_user, $1, 'SET') as still",
        [role],
      );
      if (still) throw new Error(`主账号仍带着 ${role} 的权限（可能是别的授权人给的），停止，一个都没撤。`);
      console.log(`已撤销主账号在 ${role} 的成员身份`);
    }
    await c.query('COMMIT');
  });
}

const COMMANDS = { step1, step2, revoke };

const command = COMMANDS[process.argv[2]];
if (!command) {
  console.error(`用法：db-split.js ${Object.keys(COMMANDS).join('|')}`);
  process.exit(2);
}
command().catch((err) => {
  console.error(`[db-split] 失败：${err.message}`);
  process.exit(1);
});
