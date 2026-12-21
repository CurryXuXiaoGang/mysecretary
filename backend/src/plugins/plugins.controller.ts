import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRegistry } from './plugin-registry';
import { PluginRuntime } from './plugin-runtime';
import { PluginActionDto, toDetail, toSummary, type PluginDetailDto, type PluginSummaryDto } from './plugins.dto';
import { toHttpException } from './plugin-errors';
import { currentLanguage } from '../i18n/language-context';
import { t } from '../i18n/messages';

@ApiTags('插件')
@ApiBearerAuth()
@Controller('plugins')
export class PluginsController {
  constructor(
    private readonly registry: PluginRegistry,
    private readonly installations: PluginInstallationsService,
    private readonly runtime: PluginRuntime,
  ) {}

  @Get()
  @ApiOperation({ summary: '获取当前用户可用的全部插件列表（含安装状态）' })
  async getAll(@CurrentUser() user: User): Promise<PluginSummaryDto[]> {
    const providers = this.registry.availableTo(user.id);
    const installedIds = await this.installations.installedIds(user.id);
    return providers.map(p => toSummary(p.manifest, installedIds.has(p.manifest.id), currentLanguage()));
  }

  // ⚠️ 此方法必须声明在 @Get(':id') 之前，否则 Express 会把 /daily-cards 当成插件编号
  @Get('daily-cards')
  @ApiOperation({ summary: '获取所有已安装且有每日卡片的插件卡片，单个出错只少那张' })
  async getDailyCards(@CurrentUser() user: User) {
    return this.runtime.dailyCards(user);
  }

  @Get(':id')
  @ApiOperation({ summary: '获取插件详情（含安装状态）' })
  async getOne(@CurrentUser() user: User, @Param('id') id: string): Promise<PluginDetailDto> {
    try {
      const provider = this.registry.getAvailable(id, user.id);
      const installed = await this.installations.isInstalled(user.id, id);
      return toDetail(provider.manifest, installed, currentLanguage());
    } catch (err) {
      throw toHttpException(err);
    }
  }

  @Post(':id/installation')
  @HttpCode(200)
  @ApiOperation({ summary: '安装插件（幂等）' })
  async install(@CurrentUser() user: User, @Param('id') id: string): Promise<{ installed: true }> {
    try {
      this.registry.getAvailable(id, user.id); // 插件不存在抛 PluginNotFoundError
      await this.installations.install(user.id, id);
      return { installed: true };
    } catch (err) {
      throw toHttpException(err);
    }
  }

  @Delete(':id/installation')
  @ApiOperation({ summary: '卸载插件（幂等）' })
  async uninstall(@CurrentUser() user: User, @Param('id') id: string): Promise<{ installed: false }> {
    try {
      const provider = this.registry.getAvailable(id, user.id);
      await this.installations.uninstall(user.id, provider);
      return { installed: false };
    } catch (err) {
      throw toHttpException(err);
    }
  }

  @Get(':id/page')
  @ApiOperation({ summary: '获取插件页面说明书，可选参数 name 指定页面（缺省首页）' })
  async getPage(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Query('name') name = 'home',
  ) {
    try {
      return await this.runtime.getPage(user, id, name);
    } catch (err) {
      throw toHttpException(err);
    }
  }

  @Post(':id/actions')
  @HttpCode(200)
  @ApiOperation({ summary: '执行插件动作，附带数据超 4 KB 或文字超 2000 字返回 400' })
  async handleAction(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() body: PluginActionDto,
  ) {
    // class-validator 已检查 action 长度和 text 长度；payload 字节数须在控制器里单独判断
    if (body.payload !== undefined) {
      const bytes = Buffer.byteLength(JSON.stringify(body.payload), 'utf8');
      if (bytes > 4096) {
        throw new BadRequestException(t('plugin.payloadTooLarge'));
      }
    }
    try {
      return await this.runtime.handleAction(user, id, {
        action: body.action,
        payload: body.payload,
        text: body.text,
      });
    } catch (err) {
      throw toHttpException(err);
    }
  }
}
