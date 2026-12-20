import { BadRequestException } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { t } from '../i18n/messages';

// 邮箱统一存 trim + 小写后的值；格式不对抛 400
export function normalizeEmail(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!value || value.length > 254 || !isEmail(value)) {
    throw new BadRequestException(t('auth.invalidEmail'));
  }
  return value;
}

export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; driverError?: { code?: string } };
  return e?.code === '23505' || e?.driverError?.code === '23505';
}
