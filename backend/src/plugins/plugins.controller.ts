import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Optional, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginDirectory } from './plugin-directory';
import { PluginRuntime } from './plugin-runtime';
import { PluginActionDto, brokenSummary, toDetail, toSummary, type BuilderInfoDto, type PluginDetailDto, type PluginSummaryDto } from './plugins.dto';
import { toHttpException } from './plugin-errors';
import { PluginConnectionService } from './plugin-connection.service';
import { PluginAppService } from './plugin-app.service';
import { pick, audienceOf, isKeyConnector, type ConnectionStatus } from './plugin.types';
import { currentLanguage } from '../i18n/language-context';
import { t } from '../i18n/messages';
import { UserPluginsService } from './recipes/user-plugins.service';
import { recipePurposes } from './recipes/recipe-purposes';
import { RemotePluginsService } from './remote/remote-plugins.service';
import { RECIPE_COLORS, RECIPE_LIMITS } from './recipes/recipe-package';
import { MarketService } from './market/market.service';
import { MarketForbiddenError } from './market/market-errors';
import { mt } from './market/market-texts';

@ApiTags('插件')
@ApiBearerAuth()
@Controller('plugins')
export class PluginsController {
  constructor(
    private readonly directory: PluginDirectory,
    private readonly installations: PluginInstallationsService,
    private readonly runtime: PluginRuntime,
    private readonly userPlugins: UserPluginsService,
    @Optional() private readonly connections?: PluginConnectionService,
    @Optional() private readonly market?: MarketService,
    @Optional() private readonly remote?: RemotePluginsService,
    @Optional() private readonly apps?: PluginAppService,
  ) {}

  @Get()
  @ApiOperation({ summary: '获取当前用户可用的全部插件列表（含安装状态）：官方插件 + 自己建的插件' })
  async getAll(@CurrentUser() user: User): Promise<PluginSummaryDto[]> {
    const items = await this.directory.catalog(audienceOf(user), user.isTest === true);
    const installedIds = await this.installations.installedIds(user.id);
    const lang = currentLanguage();
    // 只对账号插件调用 statusFor
    const accountIds = items.filter(i => i.provider?.account).map(i => i.id);
    const statusMap = accountIds.length > 0 && this.connections
      ? await this.connections.statusFor(user.id, accountIds)
      : new Map<string, string>();
    return items.map(({ id, provider, mine, raw }) => {
      if (!provider) return brokenSummary(id, raw, installedIds.has(id), lang);
      const extra = provider.account
        ? { serviceName: pick(provider.account.serviceName, lang), connection: (statusMap.get(id) ?? 'none') as ConnectionStatus, mine }
        : { serviceName: null as null, connection: null as null, mine };
      return toSummary(provider.manifest, installedIds.has(id), lang, extra);
    });
  }

  // ⚠️ 此方法必须声明在 @Get(':id') 之前，否则 Express 会把 /daily-cards 当成插件编号
  @Get('daily-cards')
  @ApiOperation({ summary: '获取所有已安装且有每日卡片的插件卡片，单个出错只少那张' })
  async getDailyCards(@CurrentUser() user: User) {
    return this.runtime.dailyCards(user);
  }

  // ⚠️ 和 daily-cards 一样必须写在 @Get(':id') 之前，否则 /builder 会被当成插件编号
  @Get('builder')
  @ApiOperation({ summary: '新建插件表单要的东西：能不能建、各类用途和例子、颜色、上限' })
  getBuilder(@CurrentUser() user: User): BuilderInfoDto {
    return {
      canCreate: this.userPlugins.canCreate(user),
      market: this.market?.canUse(user) ?? false,
      canRemote: this.remote?.allowed(user.id, user.isTest) ?? false,
      purposes: recipePurposes(currentLanguage()),
      colors: RECIPE_COLORS,
      limits: RECIPE_LIMITS,
    };
  }

  @Get(':id')
  @ApiOperation({ summary: '获取插件详情（含安装状态）' })
  async getOne(@CurrentUser() user: User, @Param('id') id: string): Promise<PluginDetailDto> {
    try {
      const provider = await this.directory.getStored(id, audienceOf(user), user.isTest === true);
      const installed = await this.installations.isInstalled(user.id, id);
      const lang = currentLanguage();
      const mine = id.startsWith('u-') || id.startsWith('r-'); // 自建插件、外部服务插件只有主人查得到。不看类别：只有练习计划的，类别和官方方案一样
      let extra: { serviceName: string | null; connection: ConnectionStatus | null; mine: boolean };
      if (provider.account) {
        const statusMap = this.connections
          ? await this.connections.statusFor(user.id, [id])
          : new Map<string, string>();
        extra = {
          serviceName: pick(provider.account.serviceName, lang),
          connection: (statusMap.get(id) ?? 'none') as ConnectionStatus,
          mine,
        };
      } else {
        extra = { serviceName: null, connection: null, mine };
      }
      const connector = provider.account?.connector;
      const keyGuide = !provider.manifest.unavailable && connector && isKeyConnector(connector)
        ? {
          url: connector.guide.url,
          steps: connector.guide.steps.map((s) => pick(s, lang)),
          label: pick(connector.guide.label, lang),
        }
        : null;
      const appConnect = !provider.manifest.unavailable ? await this.apps?.describe(user.id, provider) ?? null : null;
      return toDetail(provider.manifest, installed, lang, { ...extra, keyGuide, appConnect });
    } catch (err) {
      throw toHttpException(err);
    }
  }

  @Post(':id/installation')
  @HttpCode(200)
  @ApiOperation({ summary: '安装插件（幂等）' })
  async install(@CurrentUser() user: User, @Param('id') id: string): Promise<{ installed: true }> {
    try {
      await this.directory.getAvailable(id, audienceOf(user), user.isTest === true); // 插件不存在抛 PluginNotFoundError
      if (id.startsWith('m-')) await this.market!.assertInstallable(user, id);
      await this.installations.install(user.id, id);
      return { installed: true };
    } catch (err) {
      if (err instanceof MarketForbiddenError) throw new ForbiddenException({ message: mt('forbidden', currentLanguage()) });
      throw toHttpException(err);
    }
  }

  @Delete(':id/installation')
  @ApiOperation({ summary: '卸载插件（幂等）' })
  async uninstall(@CurrentUser() user: User, @Param('id') id: string): Promise<{ installed: false }> {
    try {
      const provider = await this.directory.getStored(id, audienceOf(user), user.isTest === true);
      const revoke = await this.connections?.revoker(user.id, id);
      await this.installations.uninstall(user.id, provider);
      await revoke?.(); // 提交之后才通知对方撤销，失败不影响卸载
      return { installed: false };
    } catch (err) {
      throw toHttpException(err);
    }
  }

  @Post(':id/connection/start')
  @HttpCode(200)
  @ApiOperation({ summary: "发起第三方账号授权，返回授权地址；网页带 { client: 'web' }，授权结束后跳回网页" })
  async startConnection(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body('client') client: unknown,
  ): Promise<{ authorizeUrl: string }> {
    try {
      return await this.connections!.start(user, id, client === 'web' ? 'web' : undefined);
    } catch (err) {
      throw toHttpException(err);
    }
  }

  @Delete(':id/connection')
  @ApiOperation({ summary: '断开插件账号连接（幂等）' })
  async disconnectPlugin(
    @CurrentUser() user: User,
    @Param('id') id: string,
  ): Promise<{ connected: false }> {
    try {
      await this.directory.getStored(id, audienceOf(user), user.isTest === true); // 不看名单；插件不存在抛 PluginNotFoundError → 404
      if (this.connections) {
        await this.connections.disconnect(user.id, id);
      }
      return { connected: false };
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
