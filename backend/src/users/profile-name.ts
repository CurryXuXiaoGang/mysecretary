import { Transform } from 'class-transformer';
import { registerDecorator, ValidationOptions } from 'class-validator';
import { t } from '../i18n/messages';

export const PROFILE_NAME_MAX = 20;

// 控制字符（含换行、制表）和行/段分隔符：名字要放进提示词的一行里，不允许
const FORBIDDEN = /[\p{Cc}\p{Zl}\p{Zp}]/u;
const FORBIDDEN_GLOBAL = /[\p{Cc}\p{Zl}\p{Zp}]/gu;

// 昵称和秘书名字共用：合格返回去掉首尾空白后的名字，不合格返回 null；不截断
export function parseProfileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  const length = [...name].length;
  if (length < 1 || length > PROFILE_NAME_MAX) return null;
  if (FORBIDDEN.test(name)) return null;
  return name;
}

// 放进提示词前再清一遍，防库里已有的脏数据；清完为空返回 null
export function promptSafeName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(FORBIDDEN_GLOBAL, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || null;
}

// 校验名字并把字符串值去掉首尾空白；null、非字符串、缺失都算不合格（可选字段请配合 @ValidateIf 使用）
export function IsProfileName(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyKey) => {
    Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))(target, propertyKey);
    registerDecorator({
      name: 'isProfileName',
      target: target.constructor,
      propertyName: propertyKey as string,
      options: { message: () => t('user.nameInvalid'), ...options },
      validator: { validate: (value: unknown) => parseProfileName(value) !== null },
    });
  };
}
