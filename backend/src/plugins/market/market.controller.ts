import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, HttpException, Param, Post, Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { currentLanguage } from '../../i18n/language-context';
import { User } from '../../users/entities/user.entity';
import { toHttpException } from '../plugin-errors';
import { PluginInstallationsService } from '../plugin-installations.service';
import { toSummary } from '../plugins.dto';
import { MarketChangedError, MarketForbiddenError, MarketInvalidError } from './market-errors';
import { mt } from './market-texts';
import { MarketService } from './market.service';

function toMarketHttpException(err: unknown): HttpException {
  if (err instanceof MarketForbiddenError) return new ForbiddenException({ message: mt('forbidden', currentLanguage()) });
  if (err instanceof MarketInvalidError) return new BadRequestException({ message: err.message });
  if (err instanceof MarketChangedError) return new BadRequestException({ message: mt('changed', currentLanguage()) });
  return toHttpException(err);
}

// 必须登记在 PluginsController 之前，不然 /plugins/market 会被 :id 吃掉
@ApiTags('插件市场')
@ApiBearerAuth()
@Controller('plugins/market')
export class MarketController {
  constructor(
    private readonly market: MarketService,
    private readonly installations: PluginInstallationsService,
  ) {}

  private async run<T>(job: () => Promise<T>): Promise<T> {
    try {
      return await job();
    } catch (err) {
      throw toMarketHttpException(err);
    }
  }

  @Get()
  @ApiOperation({ summary: '市场里和界面语言相同的插件；审核账户另带待审核数和问题反映数' })
  async list(@CurrentUser() user: User) {
    return this.run(async () => {
      const language = currentLanguage();
      const providers = await this.market.listed(user, language);
      const installed = await this.installations.installedIds(user.id);
      const canReview = this.market.canReview(user);
      const queue = canReview ? await this.market.reviewQueue() : null;
      return {
        items: providers.map(p => toSummary(p.manifest, installed.has(p.manifest.id), language)),
        canReview,
        pending: queue?.pending.length ?? 0,
        reports: queue ? [...queue.counts.values()].reduce((a, b) => a + b, 0) : 0,
      };
    });
  }

  @Get('mine/:sourceId')
  @ApiOperation({ summary: '作者看自己一个插件的上架状态' })
  status(@CurrentUser() user: User, @Param('sourceId') sourceId: string) {
    return this.run(() => this.market.status(user.id, sourceId));
  }

  @Put('mine/:sourceId/submission')
  @HttpCode(204)
  @ApiOperation({ summary: '申请上架（或交新版）' })
  submit(@CurrentUser() user: User, @Param('sourceId') sourceId: string, @Body('authorName') authorName: unknown) {
    return this.run(() => this.market.submit(user, sourceId, authorName));
  }

  @Delete('mine/:sourceId/submission')
  @HttpCode(204)
  @ApiOperation({ summary: '撤回申请' })
  withdraw(@CurrentUser() user: User, @Param('sourceId') sourceId: string) {
    return this.run(() => this.market.withdraw(user.id, sourceId));
  }

  @Delete('mine/:sourceId/listing')
  @HttpCode(204)
  @ApiOperation({ summary: '作者下架' })
  unlist(@CurrentUser() user: User, @Param('sourceId') sourceId: string) {
    return this.run(() => this.market.unlist(user.id, sourceId));
  }

  @Post(':id/report')
  @HttpCode(204)
  @ApiOperation({ summary: '装的人反映问题，只有审核账户看得到' })
  report(@CurrentUser() user: User, @Param('id') id: string, @Body('text') text: unknown) {
    return this.run(() => this.market.report(user.id, id, text));
  }
}
