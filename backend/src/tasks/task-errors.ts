import { NotFoundException } from '@nestjs/common';
import { t } from '../i18n/messages';
import type { MessageKey } from '../i18n/messages';

// 删除接口的 404 带稳定的 code：客户端靠它区分「任务已经不在了」和别的 404（例如服务端还没有这个接口）
export const TASK_NOT_FOUND_CODE = 'task_not_found';

// 模型要改的内容不成立：写之前拦下，原因交给模型让它重来
export class TaskUpdateError extends Error {
  constructor(readonly key: MessageKey, readonly params?: Record<string, string>) {
    super(key);
  }
}

export function taskNotFound(): NotFoundException {
  return new NotFoundException({ statusCode: 404, message: t('task.notFound'), error: 'Not Found', code: TASK_NOT_FOUND_CODE });
}
