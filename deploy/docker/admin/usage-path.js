'use strict';

// 按先后列出一个账号的使用记录（由 deploy/stats.sh path 起的一次性任务运行）。
// 密钥只在这个进程里用来把账号编号换成摘要；密钥、摘要、账号编号都不打印。

const fs = require('fs');
const { createHmac } = require('crypto');
const yaml = require('js-yaml');
const { Client } = require('pg');

const LIMIT = 2000;
const USAGE = '用法：usage-path.js 账号编号 [起 2026-12-01] [止 2026-12-28]';

// 解析配置出错时，原来的报错会带上出错那一行的内容，所以换成固定的话
function loadConfig() {
  try {
    return yaml.load(fs.readFileSync(process.env.CONFIG_PATH || '/app/config.yaml', 'utf8'));
  } catch {
    throw new Error('读不了配置文件');
  }
}

async function main(args) {
  const [user, from = null, to = null] = args;
  const isDate = (d) => d === null || /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (args.length > 3 || !/^[1-9]\d{0,18}$/.test(user || '') || !isDate(from) || !isDate(to)) throw new Error(USAGE);

  const config = loadConfig();
  // 和 backend/src/analytics/analytics.service.ts 同一个算法、同一个最短长度
  const key = String(config.analytics?.subject_key ?? '').trim();
  if (key.length < 32) throw new Error('没有配置 analytics.subject_key，或不到 32 个字符，查不了单个账号');
  const subject = createHmac('sha256', key).update(user).digest('hex');

  const client = new Client({ connectionString: config.database.url });
  await client.connect();
  try {
    const { rows } = await client.query(
      `WITH r AS (
         SELECT COALESCE($3::date, (now() AT TIME ZONE 'Asia/Shanghai')::date) AS last
       )
       SELECT to_char(occurred_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS.MS') AS at,
              platform, app_version, left(session_id::text, 8) AS session, seq, name, props
         FROM usage_events, r
        WHERE subject = $1
          AND occurred_at >= COALESCE($2::date, r.last - 6)::timestamp AT TIME ZONE 'Asia/Shanghai'
          AND occurred_at < (r.last + 1)::timestamp AT TIME ZONE 'Asia/Shanghai'
        ORDER BY occurred_at, seq
        LIMIT ${LIMIT + 1}`,
      [subject, from, to],
    );
    for (const r of rows.slice(0, LIMIT)) {
      const props = Object.keys(r.props).length > 0 ? ` ${JSON.stringify(r.props)}` : '';
      const session = r.session ? `${r.session}${r.seq === null ? '' : ` #${r.seq}`}` : '-';
      console.log(`${r.at}  ${r.platform ?? '-'} ${r.app_version ?? '-'}  ${session}  ${r.name}${props}`);
    }
    console.log(rows.length > LIMIT ? `只列了最早的 ${LIMIT} 条，后面还有更多，请把日期范围改小。` : `共 ${rows.length} 条`);
  } finally {
    await client.end();
  }
}

main(process.argv.slice(2)).catch((err) => {
  console.error(`[usage-path] 失败：${err.message}`);
  process.exit(1);
});
