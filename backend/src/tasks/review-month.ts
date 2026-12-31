import { BadRequestException } from '@nestjs/common';
import { t } from '../i18n/messages';

export const MONTH_PATTERN = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

// 参数类型写 unknown：查询串里同一个参数写两次时拿到的是数组
export function requireMonth(value: unknown): string {
  if (typeof value !== 'string' || !MONTH_PATTERN.test(value)) throw new BadRequestException(t('task.badMonth'));
  return value;
}
