import { parseErrorEvent } from './parse.mjs';
import { redactRecord, withholdIfSuspicious } from './redact.mjs';
import { fingerprint } from './fingerprint.mjs';
import { buildIssue, buildComment } from './github.mjs';

const DAY = 86_400;
export const TTL_SECONDS = 90 * DAY;
export const QUOTA_TTL_SECONDS = 7 * DAY;
const COMMENT_INTERVAL_MS = 6 * 3600_000;
export const CLAIM_STALE_MS = 10 * 60_000;
const SHANGHAI_OFFSET_MS = 8 * 3600_000;

// 北京日期按 UTC+8 手算，不依赖进程时区
export const shanghaiDate = (ms) => new Date(ms + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);

// 一批日志里同一个错误只处理一次，次数合并
function groupErrors(project, events) {
  const groups = new Map();
  for (const event of events) {
    const parsed = parseErrorEvent(event.message);
    if (!parsed) continue;
    const redacted = redactRecord(parsed);
    // 指纹用闸门之前的内容：被扣留的错误再次出现仍是同一个指纹，照样去重；也不会把不同的被扣留错误合并成一个
    const fp = fingerprint({ project, ...redacted });
    const rec = withholdIfSuspicious(redacted);
    const g = groups.get(fp);
    if (g) {
      g.count += 1;
      g.first = Math.min(g.first, event.timestamp);
      g.last = Math.max(g.last, event.timestamp);
    } else {
      groups.set(fp, { fp, rec, count: 1, first: event.timestamp, last: event.timestamp });
    }
  }
  return [...groups.values()];
}

// 处理一批 ERROR 日志。外部依赖（记录存储、GitHub、通知、时钟、日志）都从 deps 传入。
// 一个错误失败不影响同一批里的其他错误，最后把失败汇总抛出，让 Lambda 报错并触发告警。
export async function triage({ project, logGroup, logStream, events, deps, config }) {
  const { store, github, notify, now, log } = deps;
  const dailyLimit = config.dailyLimit;
  const errors = [];

  for (const g of groupErrors(project, events)) {
    const nowMs = now();
    const nowSec = Math.floor(nowMs / 1000);
    const pk = `fp#${project}#${g.fp}`;
    const expiresAt = Math.floor(g.last / 1000) + TTL_SECONDS;

    try {
      let item = await store.get(pk);
      if (item && item.expires_at <= nowSec) item = undefined; // 过期记录当作不存在（DynamoDB 的 TTL 删除会滞后）

      if (item?.state === 'open') {
        const total = item.count + g.count;
        await store.addOccurrences(pk, { count: g.count, lastSeen: g.last, expiresAt });
        if (nowMs - (item.last_commented_at ?? 0) >= COMMENT_INTERVAL_MS) {
          const comment = buildComment({ newCount: total - (item.last_commented_count ?? 0), total, lastSeen: new Date(g.last) });
          await github.addComment(item.issue_number, comment);
          await store.markCommented(pk, { at: nowMs, count: total });
          log(`TRIAGE commented fp=${g.fp} issue=${item.issue_number} total=${total}`);
        } else {
          log(`TRIAGE counted fp=${g.fp} issue=${item.issue_number} total=${total}`);
        }
        continue;
      }

      if (item?.state === 'creating' && nowMs - item.claimed_at < CLAIM_STALE_MS) {
        log(`TRIAGE skipped fp=${g.fp} reason=being-created`);
        continue;
      }

      // 新错误：先占位，再占配额，再调 GitHub；任何一步失败都回滚前面的
      const claimed = await store.claim(
        pk,
        { pk, project, fp: g.fp, state: 'creating', claimed_at: nowMs, count: g.count, first_seen: g.first, last_seen: g.last, expires_at: expiresAt },
        { nowSec, staleBeforeMs: nowMs - CLAIM_STALE_MS },
      );
      if (!claimed) {
        log(`TRIAGE skipped fp=${g.fp} reason=claim-lost`);
        continue;
      }

      const quotaPk = `quota#${project}#${shanghaiDate(nowMs)}`;
      if (!(await store.takeQuota(quotaPk, dailyLimit, nowSec + QUOTA_TTL_SECONDS))) {
        await store.release(pk, nowMs);
        log(`TRIAGE_QUOTA_EXCEEDED project=${project} fp=${g.fp} limit=${dailyLimit}`);
        continue;
      }

      const issue = buildIssue({
        project,
        fingerprint: g.fp,
        context: g.rec.context,
        message: g.rec.message,
        stack: g.rec.stack,
        truncated: g.rec.truncated,
        withheld: g.rec.withheld,
        firstSeen: new Date(g.first),
        logGroup,
        logStream,
      });

      let created;
      try {
        created = await github.createIssue(issue);
      } catch (err) {
        await store.release(pk, nowMs);
        await store.returnQuota(quotaPk);
        throw err;
      }

      await store.finalize(pk, {
        state: 'open',
        issue_number: created.number,
        title: issue.title,
        last_commented_at: nowMs,
        last_commented_count: g.count,
      });
      log(`TRIAGE opened fp=${g.fp} issue=${created.number} count=${g.count}${g.rec.withheld ? ` withheld=${g.rec.checks.join(',')}` : ''}`);

      await notify({ subject: `[${project}] new triage issue #${created.number}`, message: `${issue.title}\n${created.url}` });
    } catch (err) {
      errors.push(err);
      log(`TRIAGE failed fp=${g.fp}`);
    }
  }

  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, `分诊有 ${errors.length} 个错误处理失败：${errors.map((e) => e.message).join('；')}`);
}
