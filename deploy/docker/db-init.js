'use strict';

// 一次性任务：数据库里还没有应用的表时才初始化（按实体建表）；已经有就什么都不改。
// 之所以只在"没有 users 表"时才 synchronize：production 下应用自己的 synchronize 是关的，
// 而对已有数据的库再跑一次 synchronize 可能会按实体差异删列。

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
    const [{ exists }] = await dataSource.query("select to_regclass('public.users') is not null as exists");
    if (exists) {
      console.log('[db-init] 已初始化（users 表已存在），跳过，没有改动任何东西。');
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
