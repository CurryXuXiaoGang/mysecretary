import { Injectable, CanActivate, ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { setUserLanguage } from '../../i18n/language-context';
import { t } from '../../i18n/messages';
import { publicUrl } from '../../session/auth-urls';
import { SessionService, TEST_ACCOUNT_HEADER } from '../../session/session.service';

export const ACCESS_COOKIE = 'cx_access';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function cookie(header: string | undefined, name: string): string | undefined {
  const pair = header?.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
  return pair?.slice(name.length + 1) || undefined;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly ownOrigin: string;

  constructor(
    private readonly reflector: Reflector,
    private readonly session: SessionService,
    config: ConfigService,
  ) {
    this.ownOrigin = publicUrl(config);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const { user, account } = await this.session.resolve(this.tokenOf(request), request.headers[TEST_ACCOUNT_HEADER]);
    request.user = user;
    request.account = account;
    setUserLanguage(user.language);
    return true;
  }

  // 带了 Authorization 头就只看它（App）；否则用登录 Cookie（网页），写请求要求 Origin 是自己
  private tokenOf(request: { method: string; headers: Record<string, string | undefined> }): string {
    const authorization = request.headers['authorization'];
    if (authorization !== undefined) {
      if (!authorization.startsWith('Bearer ')) throw new UnauthorizedException(t('auth.missingAuthHeader'));
      return authorization.slice(7);
    }
    const token = cookie(request.headers['cookie'], ACCESS_COOKIE);
    if (!token) throw new UnauthorizedException(t('auth.missingAuthHeader'));
    if (!SAFE_METHODS.has(request.method) && request.headers['origin'] !== this.ownOrigin) {
      throw new ForbiddenException(t('auth.badOrigin'));
    }
    return token;
  }
}
