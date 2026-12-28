import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { t } from '../i18n/messages';

export const ACCESS_COOKIE = 'cx_access';

function cookie(header: string | undefined, name: string): string | undefined {
  const pair = header?.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
  return pair?.slice(name.length + 1) || undefined;
}

// 普通请求和语音握手共用。带了 Authorization 头就只看它（App）；否则用登录 Cookie（网页）。
// ownOrigin 只在要求来源时给：Cookie 对所有子域有效，不看来源的话，兄弟子域的脚本能用用户的身份发请求
export function requestToken(headers: Record<string, string | string[] | undefined>, ownOrigin?: string): string {
  const authorization = headers['authorization'] as string | undefined;
  if (authorization !== undefined) {
    if (!authorization.startsWith('Bearer ')) throw new UnauthorizedException(t('auth.missingAuthHeader'));
    return authorization.slice(7);
  }
  const token = cookie(headers['cookie'] as string | undefined, ACCESS_COOKIE);
  if (!token) throw new UnauthorizedException(t('auth.missingAuthHeader'));
  if (ownOrigin !== undefined && headers['origin'] !== ownOrigin) throw new ForbiddenException(t('auth.badOrigin'));
  return token;
}
