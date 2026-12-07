'use strict';

// 在生产库上执行一份 SQL。SQL 以 base64 放在环境变量 SQL_BASE64 里（由 admin-run-sql.sh 传入）。
// 不额外包事务：文件里要事务就自己写 BEGIN / COMMIT。多条语句用简单查询协议一次发送。

const fs = require('fs');
const yaml = require('js-yaml');
const { Client } = require('pg');

async function main() {
  if (!process.env.SQL_BASE64) throw new Error('没有收到 SQL（环境变量 SQL_BASE64 为空）');
  const sql = Buffer.from(process.env.SQL_BASE64, 'base64').toString('utf8');

  const config = yaml.load(fs.readFileSync(process.env.CONFIG_PATH || '/app/config.yaml', 'utf8'));
  const client = new Client({ connectionString: config.database.url });
  await client.connect();
  try {
    const result = await client.query(sql);
    for (const r of Array.isArray(result) ? result : [result]) {
      console.log(`${r.command} ${r.rowCount ?? ''}`.trim());
      for (const row of r.rows || []) console.log(JSON.stringify(row));
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(`[run-sql] 失败：${err.message}`);
  process.exit(1);
});
