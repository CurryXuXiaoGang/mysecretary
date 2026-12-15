// 用户反馈入口：后端同步调用 Lambda，事件形如 { type: 'feedback', id, category, content, platform, appVersion, createdAt }。
// 反馈正文不进任何日志和错误消息：这个文件里所有 throw 的消息都不含内容。

import { redactRecord, withholdIfSuspicious } from './redact.mjs';
import { buildFeedbackIssue } from './github.mjs';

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
