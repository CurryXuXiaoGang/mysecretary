import { Controller, Get, Logger, Query, Res, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { PluginConnectionService, WEB_STATE_PREFIX } from './plugin-connection.service';
import { PluginRegistry } from './plugin-registry';
import { renderCallbackPage } from './plugin-callback-page';
import { t, type MessageKey } from '../i18n/messages';
import { pick } from './plugin.types';

/** 跳回网页版。地址只由站内路径、数据库里的插件编号和固定的几种结果拼成，请求里带来的内容不进地址 */
function redirectToWeb(res: Response, pluginId: string | null, connect: string): void {
  const path = pluginId ? `/plugins/${encodeURIComponent(pluginId)}` : '/plugins';
  res.header('Cache-Control', 'no-store').redirect(302, `${path}?connect=${connect}`);
}

// ThrottlerGuard is resolved from the global DI container: @nestjs/throttler v6 decorates
// ThrottlerModule with @Global(), so its providers are available application-wide once
// AuthModule imports ThrottlerModule.forRootAsync(). No local import needed in PluginsModule.
@UseGuards(ThrottlerGuard)
@Controller('plugins/oauth')
export class PluginOAuthController {
  private readonly logger = new Logger(PluginOAuthController.name);

  constructor(
    private readonly connectionService: PluginConnectionService,
    private readonly registry: PluginRegistry,
  ) {}

  /**
   * Public OAuth callback — no JWT required.
   * Started from the web (state has WEB_STATE_PREFIX): 302 back to the site, outcome in ?connect=.
   * Otherwise always returns 200 with HTML; errors are communicated in the page body.
   * Headers: Content-Type text/html, CSP (no scripts), Cache-Control no-store.
   */
  @Get('callback')
  @Public()
  async callback(
    @Query('code') code: string | undefined,
    // unknown：写成 string，全局管道会先把数组、对象硬转成字符串，下面就分辨不出来了
    @Query('state') rawState: unknown,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const state = typeof rawState === 'string' ? rawState : undefined;
    const fromWeb = state?.startsWith(WEB_STATE_PREFIX) ?? false;
    try {
      const result = await this.connectionService.handleCallback({ code, state, error });
      if (fromWeb) {
        const reasonKey = result.reasonKey ?? 'plugin.connect.linkExpired';
        redirectToWeb(res, result.pluginId, result.ok ? 'ok' : reasonKey.replace('plugin.connect.', ''));
        return;
      }
      const lang = result.language;

      const backLabel = t('plugin.connect.back', {}, lang);

      // Resolve the localised service name for {service} placeholders.
      // We look up the provider by ID without user filtering because the user's
      // identity was already verified by the state token inside handleCallback.
      let service = '';
      if (result.pluginId) {
        const provider = this.registry.all().find(p => p.manifest.id === result.pluginId);
        if (provider?.account) {
          service = pick(provider.account.serviceName, lang);
        }
      }

      // Title must be computed AFTER service is known so {service} is replaced.
      const title = t('plugin.connect.title', { service }, lang);

      let message: string;
      if (result.ok) {
        message = t('plugin.connect.connected', { service }, lang);
      } else {
        const reasonKey = (result.reasonKey ?? 'plugin.connect.linkExpired') as MessageKey;
        message = t(reasonKey, { service }, lang);
      }

      const html = renderCallbackPage({
        ok: result.ok,
        pluginId: result.pluginId,
        message,
        backLabel,
        title,
        failReason: result.reasonKey,
      });

      res
        .header('Content-Type', 'text/html; charset=utf-8')
        .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
        .header('Cache-Control', 'no-store')
        .send(html);
    } catch (err) {
      // Infrastructure-level exception (DB unreachable, unexpected throw).
      // The JSDoc guarantee — a redirect for the web, 200 HTML otherwise — must hold even here.
      this.logger.error(`OAuth callback unexpected error: ${(err as Error).message}`);
      if (res.headersSent) return;
      if (fromWeb) {
        redirectToWeb(res, null, 'unavailable');
        return;
      }
      const html = renderCallbackPage({
        ok: false,
        pluginId: null,
        message: t('plugin.connect.linkExpired', {}, 'zh'),
        backLabel: t('plugin.connect.back', {}, 'zh'),
        title: t('plugin.connect.title', { service: '' }, 'zh'),
        failReason: 'plugin.connect.linkExpired',
      });
      res
        .status(200)
        .header('Content-Type', 'text/html; charset=utf-8')
        .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
        .header('Cache-Control', 'no-store')
        .send(html);
    }
  }
}
