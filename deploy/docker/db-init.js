'use strict';

// 一次性任务：应用自己的库里一张表都没有时才初始化（按实体建表）；有任何一张表就什么都不改。
// production 下应用自己的 synchronize 是关的，对已有数据的库跑 synchronize 可能按实体差异删列；
// 只看某一张表（比如 users）不够：它被改名或删掉后，别的表里还有数据。

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { DataSource } = require('typeorm');

async function main() {
  const configPath = process.env.CONFIG_PATH || '/app/config.yaml';
  const appRoot = process.env.APP_ROOT || path.resolve(__dirname, '..');
  const config = yaml.load(fs.readFileSync(configPath, 'utf8'));

  const dataSource = new DataSource({
    type: 'postgres',
    url: config.database.url,
    entities: [path.join(appRoot, 'dist', '**', '*.entity.js')],
    synchronize: false,
  });
  await dataSource.initialize();
  try {
    // EXPECTED_DB_NAME 只给测试用；线上库名固定是 mysecretary（见 cfn/app.yaml 的 DB_NAME）
    const expected = process.env.EXPECTED_DB_NAME || 'mysecretary';
    const [{ name, tables }] = await dataSource.query(
      "select current_database() as name, (select count(*)::int from pg_tables where schemaname = 'public') as tables",
    );
    if (name !== expected) {
      throw new Error(`当前连的是库 ${name}，不是 ${expected}，拒绝建表。`);
    }
    if (tables > 0) {
      console.log(`[db-init] 已初始化（库里已有 ${tables} 张表），跳过，没有改动任何东西。`);
      return;
    }
    await dataSource.synchronize();
    const [{ count }] = await dataSource.query(
      "select count(*)::int as count from information_schema.tables where table_schema = 'public'",
    );
    console.log(`[db-init] 初始化完成，现在有 ${count} 张表。`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((err) => {
  console.error(`[db-init] 失败：${err.message}`);
  process.exit(1);
});
