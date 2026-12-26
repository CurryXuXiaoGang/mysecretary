import { Controller, Headers, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { t } from '../i18n/messages';
import { EVENTS_AUDIENCE, TokenVerifier } from '../session/token-verifier';
import { AccountPurgeService } from './account-purge.service';

// 登录服务的账号注销通知。不认用户令牌和 Cookie，只认它签发的事件令牌（受众 mysecretary-events）。
// 清除本身可重复执行，所以同一事件（jti）重复到达不需要另外记录。
@Controller('internal/account-events')
export class AccountEventsController {
  constructor(
    private readonly tokens: TokenVerifier,
    private readonly purge: AccountPurgeService,
  ) {}

  @Public()
  @Post()
  @HttpCode(200)
  async receive(@Headers('authorization') authorization?: string) {
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException(t('auth.missingAuthHeader'));
    const claims = await this.tokens.verify(authorization.slice(7), EVENTS_AUDIENCE);
    if (claims.type !== 'account.deleted' || !claims.jti || !/^\d{1,18}$/.test(String(claims.sub))) {
      throw new UnauthorizedException(t('auth.tokenInvalid'));
    }
    // 0 是测试账户：收下但什么都不做
    if (claims.sub !== '0') await this.purge.purgeUser(claims.sub);
    return { success: true };
  }
}
