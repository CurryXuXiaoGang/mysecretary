import { BadRequestException } from '@nestjs/common';
import { t } from '../i18n/messages';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;

// 返回 null 表示合规，否则返回给用户看的提示（按当前请求语言）
export function passwordRuleError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return t('auth.passwordTooShort', { min: PASSWORD_MIN_LENGTH });
  if (password.length > PASSWORD_MAX_LENGTH) return t('auth.passwordTooLong', { max: PASSWORD_MAX_LENGTH });
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return t('auth.passwordNeedsBoth');
  return null;
}

export function assertValidPassword(password: string): void {
  const error = passwordRuleError(password);
  if (error) throw new BadRequestException(error);
}
