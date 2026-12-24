import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, HttpException,
  NotFoundException, Param, Post, Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { User } from '../../users/entities/user.entity';
import { currentLanguage } from '../../i18n/language-context';
import { t } from '../../i18n/messages';
import { toHttpException } from '../plugin-errors';
import type { RecipePreviewDto } from '../plugins.dto';
import { RecipeForbiddenError, RecipeInvalidError, UserPluginsService } from './user-plugins.service';

// 不在白名单 403；插件包不合格 400（message 是第一条原因，issues 是全部，App 直接显示 message）；
// 找不到 404 等其他插件错误交给 toHttpException（不认识的错误它会原样抛出）
function toRecipeHttpException(err: unknown): HttpException {
  if (err instanceof RecipeForbiddenError) return new ForbiddenException({ message: t('recipe.forbidden') });
  if (err instanceof RecipeInvalidError) return new BadRequestException({ message: err.issues[0]?.reason, issues: err.issues });
  return toHttpException(err);
}

// /plugins/mine 开头的接口和 PluginsController 的路由段数或方法都不同，自建插件编号又都以 u- 开头，不会撞
@ApiTags('自建插件')
@ApiBearerAuth()
@Controller('plugins/mine')
export class UserPluginsController {
  constructor(private readonly userPlugins: UserPluginsService) {}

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
    if (!(await this.userPlugins.remove(id, user.id))) throw new NotFoundException(t('plugin.notFound'));
  }
}
