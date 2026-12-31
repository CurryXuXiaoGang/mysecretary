import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { currentLanguage } from '../../i18n/language-context';
import { t } from '../../i18n/messages';
import { User } from '../../users/entities/user.entity';
import type { PluginActionResult, PluginPage } from '../plugin-output';
import { PluginActionDto } from '../plugins.dto';
import { MarketService } from './market.service';
import { ReviewPages } from './review-pages';

// 审核页和插件页面接口同一个形状，两端用现有的插件页打开 /plugin/market-review。
// 不是审核账户一律当作没有这个页面
@ApiTags('插件市场')
@ApiBearerAuth()
@Controller('plugins/market-review')
export class MarketReviewController {
  constructor(
    private readonly market: MarketService,
    private readonly pages: ReviewPages,
  ) {}

  private assertReviewer(user: User): void {
    if (!this.market.canReview(user)) throw new NotFoundException(t('plugin.notFound'));
  }

  @Get('page')
  @ApiOperation({ summary: '审核页首页：等审核、已上架、有人反映问题的' })
  page(@CurrentUser() user: User): Promise<PluginPage> {
    this.assertReviewer(user);
    return this.pages.home(currentLanguage());
  }

  @Post('actions')
  @HttpCode(200)
  @ApiOperation({ summary: '审核页上的动作：看某一份、试用、通过、不通过、下架、清掉问题' })
  async act(@CurrentUser() user: User, @Body() body: PluginActionDto): Promise<PluginActionResult> {
    this.assertReviewer(user);
    if (Buffer.byteLength(JSON.stringify(body.payload ?? {}), 'utf8') > 4096) {
      throw new BadRequestException(t('plugin.payloadTooLarge'));
    }
    return this.pages.act(user, body, currentLanguage());
  }
}
