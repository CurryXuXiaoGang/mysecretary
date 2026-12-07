'use strict';

// 列出已注册的用户：只输出邮箱、状态、创建时间。查询里根本不选密码哈希等凭证字段。

const fs = require('fs');
const yaml = require('js-yaml');
const { Client } = require('pg');

const STATUS = { 1: '正常', 2: '已注销', 3: '已封禁' };

async function main() {
  const config = yaml.load(fs.readFileSync(process.env.CONFIG_PATH || '/app/config.yaml', 'utf8'));
  const client = new Client({ connectionString: config.database.url });
  await client.connect();
  try {
    const { rows } = await client.query(
      'select email, status, created_at from users where email is not null order by created_at',
    );
    console.log(`已注册用户 ${rows.length} 个：`);
    for (const row of rows) {
      const when = new Date(row.created_at).toISOString().replace('T', ' ').slice(0, 19);
      console.log(`${row.email}\t${STATUS[row.status] || `状态${row.status}`}\t${when} UTC`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(`[list-users] 失败：${err.message}`);
  process.exit(1);
});
