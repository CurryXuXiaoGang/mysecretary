'use strict';
// 运行：先在 backend/ 里 npm run build，再 NODE_PATH=backend/node_modules node --test deploy/docker/db-tools.test.js
// 需要本机 Postgres：每次跑都会建一个临时库、用完删除；连不上就整体跳过。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const backend = path.join(__dirname, '..', '..', 'backend');
const { Client } = require(path.join(backend, 'node_modules', 'pg'));

const base = process.env.TEST_DATABASE_URL || 'postgresql://localhost:5432/mysecretary_test';
const adminUrl = (() => { const u = new URL(base); u.pathname = '/postgres'; return u.toString(); })();
const dbName = `mysecretary_dbtools_${process.pid}_test`;
const dbUrl = (() => { const u = new URL(base); u.pathname = `/${dbName}`; return u.toString(); })();

async function withAdmin(fn) {
  const c = new Client({ connectionString: adminUrl });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

let ready = false;
let configPath;

test.before(async () => {
  try {
    await withAdmin((c) => c.query(`create database "${dbName}"`));
    ready = true;
  } catch (err) {
    console.warn(`跳过：连不上本机 Postgres（${err.message}）`);
  }
  configPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dbtools-')), 'config.yaml');
  fs.writeFileSync(configPath, `database:\n  url: "${dbUrl}"\n`);
});

test.after(async () => {
  if (ready) await withAdmin((c) => c.query(`drop database if exists "${dbName}" with (force)`));
});

const run = (script, extraEnv = {}) =>
  spawnSync(process.execPath, [path.join(__dirname, script)], {
    env: { PATH: process.env.PATH, USER: process.env.USER, NODE_PATH: path.join(backend, 'node_modules'), CONFIG_PATH: configPath, APP_ROOT: backend, EXPECTED_DB_NAME: dbName, ...extraEnv },
    encoding: 'utf8',
  });

const query = async (sql) => {
  const c = new Client({ connectionString: dbUrl });
  await c.connect();
  try { return await c.query(sql); } finally { await c.end(); }
};

test('db-init: first run creates the tables, second run skips and changes nothing', { skip: false }, async (t) => {
  if (!ready) return t.skip('no local postgres');
  assert.ok(fs.existsSync(path.join(backend, 'dist')), '先在 backend/ 里 npm run build');

  const first = run('db-init.js');
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /初始化完成/);
  const tables = (await query("select table_name from information_schema.tables where table_schema='public'")).rows.map((r) => r.table_name);
  for (const name of ['users', 'auth_verification_codes', 'chat_messages', 'tasks', 'user_credits']) assert.ok(tables.includes(name), `${name} should exist`);

  await query("insert into users (email, password_hash) values ('keep@example.com', 'x')");
  const second = run('db-init.js');
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /已初始化.*跳过/);
  assert.equal((await query('select count(*)::int as n from users')).rows[0].n, 1, 'existing data is untouched');
  const after = (await query("select table_name from information_schema.tables where table_schema='public'")).rows.length;
  assert.equal(after, tables.length, 'no table was added or removed');
});

test('list-users: prints email, status and time, and never a password hash', async (t) => {
  if (!ready) return t.skip('no local postgres');
  await query("insert into users (email, password_hash, status) values ('b@example.com', 'scrypt$SECRET-HASH', 2)");
  await query("insert into users (wechat_unionid, wechat_openid) values ('legacy', 'legacy')");

  const r = run('admin/list-users.js');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /已注册用户 2 个/);
  assert.match(r.stdout, /keep@example\.com\t正常\t/);
  assert.match(r.stdout, /b@example\.com\t已注销\t/);
  assert.ok(!r.stdout.includes('SECRET-HASH') && !/password|scrypt/i.test(r.stdout), 'no credential material in the output');
  assert.ok(!r.stdout.includes('legacy'), 'legacy accounts without an email are not listed');
});

test('run-sql: executes the given SQL and prints the result, and fails loudly on a bad statement', async (t) => {
  if (!ready) return t.skip('no local postgres');
  const ok = run('admin/run-sql.js', { SQL_BASE64: Buffer.from("select 1 as one; select 'x' as two;").toString('base64') });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /\{"one":1\}/);
  assert.match(ok.stdout, /\{"two":"x"\}/);

  const bad = run('admin/run-sql.js', { SQL_BASE64: Buffer.from('select * from no_such_table').toString('base64') });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /no_such_table/);

  const empty = run('admin/run-sql.js');
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /SQL_BASE64/);
});

const tableNames = async () =>
  (await query("select tablename from pg_tables where schemaname='public' order by 1")).rows.map((r) => r.tablename);

test('db-init: tables but no users table (renamed or dropped) changes nothing', async (t) => {
  if (!ready) return t.skip('no local postgres');
  await query('alter table users rename to users_moved');
  const before = await tableNames();

  const r = run('db-init.js');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /已初始化.*跳过/);
  assert.deepEqual(await tableNames(), before);
});

test('db-init: refuses a database that is not the app database, even when it is empty', async (t) => {
  if (!ready) return t.skip('no local postgres');
  await query('drop schema public cascade; create schema public');

  const r = run('db-init.js', { EXPECTED_DB_NAME: '' });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /mysecretary/);
  assert.deepEqual(await tableNames(), []);
});
