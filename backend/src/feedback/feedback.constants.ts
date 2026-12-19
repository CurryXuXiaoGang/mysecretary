import { MESSAGES } from '../i18n/messages';

export const FEEDBACK_CATEGORIES = ['bug', 'idea', 'other'] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_PLATFORMS = ['android', 'ios'] as const;

// 按 UTF-16 码元计数，与客户端（Dart String.length）和 Lambda（JS string.length）一致
export const MAX_FEEDBACK_LENGTH = 2000;

export const DAILY_SUBMIT_LIMIT = 5;

// 版本号会原样出现在公开的 Issue 里，不能夹带格式或链接
export const APP_VERSION_PATTERN = /^[0-9A-Za-z.+_-]{1,32}$/;

export const DAILY_LIMIT_MESSAGE = MESSAGES['feedback.dailyLimit'].zh;
