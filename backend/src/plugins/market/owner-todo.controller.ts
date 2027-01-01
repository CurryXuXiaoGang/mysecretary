import { Controller, ForbiddenException, Get, Header, Headers, UnauthorizedException } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { t } from '../../i18n/messages';
import { OWNER_AUDIENCE, TokenVerifier } from '../../session/token-verifier';
import { TEST_ACCOUNT_ID } from '../../test-account/test-account.constants';
import { MarketService } from './market.service';

const LIMIT = 50;

// 站长后台（curryxu.com/admin）经登录服务来取「要我做的」。不认用户令牌和 Cookie，只认登录服务签的
// 后台取数令牌（受众 mysecretary-owner）。回应里不放账号编号、插件编号和反映的内容
@Controller('internal/owner')
export class OwnerTodoController {
  constructor(
    private readonly tokens: TokenVerifier,
    private readonly market: MarketService,
  ) {}

  @Public()
  @Get('todo')
  @Header('Cache-Control', 'no-store')
  async todo(@Headers('authorization') authorization?: string) {
    await this.assertOwner(authorization);
    const { pending, reported, counts, latest } = await this.market.reviewQueue(TEST_ACCOUNT_ID);
    const reports = reported
      .map(r => ({ name: r.name, count: counts.get(r.id)!, latestAt: latest.get(r.id)!.toISOString() }))
      .sort((a, b) => b.latestAt.localeCompare(a.latestAt));
    return {
      plugins: pending.slice(0, LIMIT).map(r => ({
        name: r.name,
        authorName: r.pendingAuthorName ?? r.authorName,
        submittedAt: r.submittedAt!.toISOString(),
        isUpdate: r.state === 'listed' && !!r.package,
      })),
      pluginsTotal: pending.length,
      reports: reports.slice(0, LIMIT),
      reportsTotal: reports.length,
    };
  }

  private async assertOwner(authorization?: string): Promise<void> {
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException(t('auth.missingAuthHeader'));
    const claims = await this.tokens.verify(authorization.slice(7), OWNER_AUDIENCE);
    // 校验库放过没有 exp 的令牌，这里要求必须有
    if (typeof claims.exp !== 'number' || claims.type !== 'owner.query') {
      throw new UnauthorizedException(t('auth.tokenInvalid'));
    }
    const sub = String(claims.sub);
    if (!this.market.canReview({ id: sub, isTest: sub === TEST_ACCOUNT_ID })) throw new ForbiddenException();
  }
}
