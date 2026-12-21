import { NotFoundException } from '@nestjs/common';
import { t } from '../i18n/messages';

// 删除接口的 404 带稳定的 code：客户端靠它区分「任务已经不在了」和别的 404（例如服务端还没有这个接口）
export const TASK_NOT_FOUND_CODE = 'task_not_found';

export function taskNotFound(): NotFoundException {
  return new NotFoundException({ statusCode: 404, message: t('task.notFound'), error: 'Not Found', code: TASK_NOT_FOUND_CODE });
}
