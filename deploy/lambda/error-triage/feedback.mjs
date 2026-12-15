// 用户反馈入口：后端同步调用 Lambda，事件形如 { type: 'feedback', id, category, content, platform, appVersion, createdAt }。
// 反馈正文不进任何日志和错误消息：这个文件里所有 throw 的消息都不含内容。

import { redactRecord, withholdIfSuspicious } from './redact.mjs';
import { buildFeedbackIssue } from './github.mjs';
import { CLAIM_STALE_MS, QUOTA_TTL_SECONDS, TTL_SECONDS, shanghaiDate } from './triage.mjs';

export const MAX_FEEDBACK_CHARS = 2000;

const CATEGORIES = new Set(['bug', 'idea', 'other']);
const PLATFORMS = new Set(['android', 'ios']);
const VERSION = /^[0-9A-Za-z.+_-]{1,32}$/;
const ID = /^[1-9][0-9]{0,17}$/;

export function validateFeedbackEvent(event) {
  const id = String(event?.id ?? '');
  if (!ID.test(id)) throw new Error('反馈请求缺少合法的反馈编号');
  if (!CATEGORIES.has(event.category)) throw new Error('反馈请求的分类不合法');
  const content = typeof event.content === 'string' ? event.content.trim() : '';
  if (content.length < 1 || content.length > MAX_FEEDBACK_CHARS) throw new Error(`反馈内容必须是 1 到 ${MAX_FEEDBACK_CHARS} 个字符`);
  if (event.platform != null && !PLATFORMS.has(event.platform)) throw new Error('反馈请求的平台不合法');
  if (event.appVersion != null && !VERSION.test(event.appVersion)) throw new Error('反馈请求的版本号不合法');
  const createdAt = new Date(event.createdAt);
  if (Number.isNaN(createdAt.getTime())) throw new Error('反馈请求缺少合法的提交时间');
  return { id, category: event.category, content, platform: event.platform ?? null, appVersion: event.appVersion ?? null, createdAt };
}

// 与错误分诊同一套脱敏和兜底闸门；反馈没有堆栈和上下文
export function renderFeedbackIssue(project, fb) {
  const rec = withholdIfSuspicious(redactRecord({ context: '', message: fb.content, stack: '' }));
  const issue = buildFeedbackIssue({
    project,
    id: fb.id,
    category: fb.category,
    platform: fb.platform,
    appVersion: fb.appVersion,
    createdAt: fb.createdAt,
    message: rec.message,
    truncated: rec.truncated,
    withheld: rec.withheld,
  });
  return { issue, rec };
}

// 处理一条反馈：占位（保证同一条只开一个）→ 渲染 → 开 Issue → 记录 → 通知。
// 外部依赖都从 deps 传入。日志里只有反馈编号和 Issue 编号，不含反馈内容。
export async function handleFeedback({ project, event, deps, config }) {
  const { store, github, notify, now, log } = deps;
  const fb = validateFeedbackEvent(event);
  const nowMs = now();
  const nowSec = Math.floor(nowMs / 1000);
  const pk = `fb#${project}#${fb.id}`;

  let item = await store.get(pk);
  if (item && item.expires_at <= nowSec) item = undefined;
  if (item?.state === 'open') {
    log(`FEEDBACK exists fb=${fb.id} issue=${item.issue_number}`);
    return { status: 'exists', issueNumber: item.issue_number, issueUrl: item.issue_url };
  }
  if (item?.state === 'creating' && nowMs - item.claimed_at < CLAIM_STALE_MS) {
    log(`FEEDBACK skipped fb=${fb.id} reason=being-created`);
    return { status: 'in_progress' };
  }

  const claimed = await store.claim(
    pk,
    { pk, project, fb: fb.id, state: 'creating', claimed_at: nowMs, expires_at: nowSec + TTL_SECONDS },
    { nowSec, staleBeforeMs: nowMs - CLAIM_STALE_MS },
  );
  if (!claimed) {
    log(`FEEDBACK skipped fb=${fb.id} reason=claim-lost`);
    return { status: 'in_progress' };
  }

  const quotaPk = `quota#${project}#feedback#${shanghaiDate(nowMs)}`;
  const limit = config.feedbackDailyLimit;
  // DynamoDB 的条件是「还没有计数，或计数小于上限」，上限为 0 时第一次会被误放行，所以 0 单独处理
  if (limit === 0 || !(await store.takeQuota(quotaPk, limit, nowSec + QUOTA_TTL_SECONDS))) {
    await store.release(pk, nowMs);
    log(`TRIAGE_QUOTA_EXCEEDED project=${project} kind=feedback fb=${fb.id} limit=${limit}`);
    return { status: 'quota_exceeded' };
  }

  const { issue, rec } = renderFeedbackIssue(project, fb);

  let created;
  try {
    created = await github.createIssue(issue);
  } catch (err) {
    log(`FEEDBACK failed fb=${fb.id}`);
    await store.release(pk, nowMs);
    await store.returnQuota(quotaPk);
    throw err;
  }

  await store.finalize(pk, { state: 'open', issue_number: created.number, issue_url: created.url, title: issue.title });
  log(`FEEDBACK opened fb=${fb.id} issue=${created.number}${rec.withheld ? ` withheld=${rec.checks.join(',')}` : ''}`);

  await notify({ subject: `[${project}] new feedback issue #${created.number}`, message: `${issue.title}\n${created.url}` });
  return { status: 'created', issueNumber: created.number, issueUrl: created.url };
}
