import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { setUserLanguage } from '../../i18n/language-context';
import { publicUrl } from '../../session/auth-urls';
import { SessionService, TEST_ACCOUNT_HEADER } from '../../session/session.service';
import { requestToken } from '../request-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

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
    // 写请求要求来源是自己
    const token = requestToken(request.headers, SAFE_METHODS.has(request.method) ? undefined : this.ownOrigin);
    const { user, account, languageAccount, ownerId } = await this.session.resolve(token, request.headers[TEST_ACCOUNT_HEADER]);
    request.user = user;
    request.account = account;
    request.languageAccount = languageAccount;
    request.ownerId = ownerId;
    setUserLanguage(user.language);
    return true;
  }
}
