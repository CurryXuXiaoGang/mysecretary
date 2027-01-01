import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { t } from '../i18n/messages';
import { MarketService } from '../plugins/market/market.service';
import { OWNER_AUDIENCE, TokenVerifier } from '../session/token-verifier';
import { TEST_ACCOUNT_ID } from '../test-account/test-account.constants';

// 站长后台（curryxu.com/admin）的取数接口用，接口另标 @Public()：不认用户令牌和 Cookie，
// 只认登录服务签的后台取数令牌（受众 mysecretary-owner），主体要在插件审核人名单里
@Injectable()
export class OwnerTokenGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenVerifier,
    private readonly market: MarketService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const authorization: string | undefined = context.switchToHttp().getRequest().headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException(t('auth.missingAuthHeader'));
    const claims = await this.tokens.verify(authorization.slice(7), OWNER_AUDIENCE);
    // 校验库放过没有 exp 的令牌，这里要求必须有
    if (typeof claims.exp !== 'number' || claims.type !== 'owner.query') {
      throw new UnauthorizedException(t('auth.tokenInvalid'));
    }
    const sub = String(claims.sub);
    if (!this.market.canReview({ id: sub, isTest: sub === TEST_ACCOUNT_ID })) throw new ForbiddenException();
    return true;
  }
}
