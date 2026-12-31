import {
  BadGatewayException, BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, HttpException,
  HttpStatus, NotFoundException, Optional, Param, Post, Put, Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { User } from '../../users/entities/user.entity';
import { currentLanguage } from '../../i18n/language-context';
import { t } from '../../i18n/messages';
import { toHttpException } from '../plugin-errors';
import { PlanDraftDto, RecipeTryDto, type RecipePreviewDto } from '../plugins.dto';
import { RemotePluginsService } from '../remote/remote-plugins.service';
import { PlanDraftError } from './plan-draft';
import {
  RecipeForbiddenError, RecipeInvalidError, RecipeNoCreditsError, RecipeTryFailedError, UserPluginsService,
} from './user-plugins.service';

// 不在白名单 403；插件包不合格 400（message 是第一条原因，issues 是全部，App 直接显示 message）；
// 试写、起草时点数不够 402（code 和聊天一样）、没写出来 502；
// 找不到 404 等其他插件错误交给 toHttpException（不认识的错误它会原样抛出）
function toRecipeHttpException(err: unknown): HttpException {
  if (err instanceof RecipeForbiddenError) return new ForbiddenException({ message: t('recipe.forbidden') });
  if (err instanceof RecipeInvalidError) return new BadRequestException({ message: err.issues[0]?.reason, issues: err.issues });
  if (err instanceof RecipeNoCreditsError) {
    return new HttpException({ message: t('recipe.noCredits'), code: 'INSUFFICIENT_CREDITS' }, HttpStatus.PAYMENT_REQUIRED);
  }
  if (err instanceof RecipeTryFailedError) return new BadGatewayException({ message: t('recipe.tryFailed') });
  if (err instanceof PlanDraftError) return new BadGatewayException({ message: t('recipe.draftFailed') });
  return toHttpException(err);
}

// /plugins/mine 开头的接口和 PluginsController 的路由段数或方法都不同，自建插件编号又都以 u- 开头，不会撞
@ApiTags('自建插件')
@ApiBearerAuth()
@Controller('plugins/mine')
export class UserPluginsController {
  constructor(
    private readonly userPlugins: UserPluginsService,
    @Optional() private readonly remote?: RemotePluginsService,
  ) {}

  @Post('preview')
  @HttpCode(200)
  @ApiOperation({ summary: '按草稿生成建好以后的样子，按用户会遇到的场合排（不调模型、不扣点、不写库）' })
  async preview(@CurrentUser() user: User, @Body() body: unknown): Promise<RecipePreviewDto> {
    try {
      return await this.userPlugins.preview(user, body, currentLanguage());
    } catch (err) {
      throw toRecipeHttpException(err);
    }
  }

  @Post('try')
  @HttpCode(200)
  @ApiOperation({ summary: '按写给 AI 的要求试写一次：调一次模型、按输出扣点，不保存；点数不够 402，没写出来 502（不扣点）' })
  async tryWrite(@CurrentUser() user: User, @Body() body: RecipeTryDto): Promise<{ text: string }> {
    try {
      return await this.userPlugins.tryWrite(user, body, currentLanguage());
    } catch (err) {
      throw toRecipeHttpException(err);
    }
  }

  @Post('plan-draft')
  @HttpCode(200)
  @ApiOperation({ summary: '按一句话起草练习计划：调一次模型、按输出扣点，不保存；点数不够 402，没起草出来 502（不扣点）；请求断开就停，不扣点' })
  async draftPlan(@CurrentUser() user: User, @Body() body: PlanDraftDto, @Res() res: Response): Promise<void> {
    const left = new AbortController();
    res.on('close', () => { if (!res.writableEnded) left.abort(); });
    // 登录守卫查库的时候人就走了的，上面等不到 close
    if (res.destroyed) left.abort();
    try {
      res.json(await this.userPlugins.draftPlan(user, body, currentLanguage(), left.signal));
    } catch (err) {
      // 人走了，没有人收，什么都不回
      if (err instanceof PlanDraftError && err.kind === 'aborted') return;
      throw toRecipeHttpException(err);
    }
  }

  @Post()
  @ApiOperation({ summary: '新建自建插件：检查、20 个上限、自动装上，返回编号' })
  async create(@CurrentUser() user: User, @Body() body: unknown): Promise<{ id: string }> {
    try {
      return await this.userPlugins.create(user, body, currentLanguage());
    } catch (err) {
      throw toRecipeHttpException(err);
    }
  }

  @Get(':id')
  @ApiOperation({ summary: '取插件包给编辑用（只有主人；读不出来的也给）' })
  async getOne(
    @CurrentUser() user: User,
    @Param('id') id: string,
  ): Promise<{ id: string; package: unknown; needsFix: boolean; hasRecords: boolean }> {
    const found = await this.userPlugins.getPackage(id, user.id);
    if (!found) throw new NotFoundException(t('plugin.notFound'));
    return { id, ...found };
  }

  @Put(':id')
  @HttpCode(204)
  @ApiOperation({ summary: '保存修改：有记录时已有字段不能删、不能改类型，选项只能加' })
  async update(@CurrentUser() user: User, @Param('id') id: string, @Body() body: unknown): Promise<void> {
    try {
      await this.userPlugins.update(user, id, body, currentLanguage());
    } catch (err) {
      throw toRecipeHttpException(err);
    }
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: '删除自建插件和它记下的全部内容（不看白名单）' })
  async remove(@CurrentUser() user: User, @Param('id') id: string): Promise<void> {
    // 两端列表里「删除」走的就是这个接口，外部服务插件也认
    const removed = id.startsWith('r-') ? await this.remote?.remove(id, user.id) : await this.userPlugins.remove(id, user.id);
    if (!removed) throw new NotFoundException(t('plugin.notFound'));
  }
}
