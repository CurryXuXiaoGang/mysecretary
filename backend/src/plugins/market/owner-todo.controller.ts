import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { OwnerTokenGuard } from '../../owner/owner-token.guard';
import { TEST_ACCOUNT_ID } from '../../test-account/test-account.constants';
import { MarketService } from './market.service';

const LIMIT = 50;

// 站长后台（curryxu.com/admin）经登录服务来取「要我做的」，认证见 OwnerTokenGuard。
// 回应里不放账号编号、插件编号和反映的内容
@Controller('internal/owner')
export class OwnerTodoController {
  constructor(private readonly market: MarketService) {}

  @Public()
  @UseGuards(OwnerTokenGuard)
  @Get('todo')
  @Header('Cache-Control', 'no-store')
  async todo() {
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
}
