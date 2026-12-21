import { Provider } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { setupApp } from '../../app.setup';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User } from '../../users/entities/user.entity';
import { AiNewsDigest } from '../ai-news/entities/ai-news-digest.entity';
import { PluginInstallation } from '../entities/plugin-installation.entity';
import { PluginConnection } from '../entities/plugin-connection.entity';
import { PluginOAuthState } from '../entities/plugin-oauth-state.entity';
import { FeishuNotesTarget } from '../feishu-notes/entities/feishu-notes-target.entity';
import { PluginInstallationsService } from '../plugin-installations.service';
import { PluginRegistry } from '../plugin-registry';
import { PluginRuntime } from '../plugin-runtime';
import { PLUGIN_PROVIDERS, type PluginProvider } from '../plugin.types';
import { PluginsController } from '../plugins.controller';
import { PluginConnectionService } from '../plugin-connection.service';
import { PLUGIN_TOKEN_CRYPTO } from '../token-crypto';

export const PLUGINS_ENTITIES = [User, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget];

// 用线上同款的 HTTP 配置和真实全局登录守卫起一个仅含插件控制器的应用
// providers：传入的假插件方列表，注入为 PLUGIN_PROVIDERS
// extraProviders：可追加额外依赖，如 { provide: PLUGIN_RUNTIME_TIMEOUT, useValue: 100 }
export async function createPluginsApp(
  ds: DataSource,
  providers: PluginProvider[] = [],
  extraProviders: Provider[] = [],
) {
  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({})],
    controllers: [PluginsController],
    providers: [
      PluginRegistry,
      PluginInstallationsService,
      PluginRuntime,
      { provide: PLUGIN_PROVIDERS, useFactory: () => providers },
      { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
      { provide: DataSource, useValue: ds },
      { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
      PluginConnectionService,
      { provide: PLUGIN_TOKEN_CRYPTO, useValue: null },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
      ...extraProviders,
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);

  const jwt = moduleRef.get(JwtService);
  return {
    app,
    baseUrl: await app.getUrl(),
    tokenFor: (userId: string) => jwt.sign({ sub: userId }, { secret: 'default-secret' }),
  };
}

// 清空两张表并建两个用户，返回 [userAId, userBId]
export async function resetPluginsDb(ds: DataSource): Promise<[string, string]> {
  await ds.query('TRUNCATE plugin_feishu_notes_targets, plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE');
  const ids: string[] = [];
  for (const email of ['a@example.com', 'b@example.com']) {
    const rows = await ds.query(`INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id`, [email]);
    ids.push(String(rows[0].id));
  }
  return [ids[0], ids[1]];
}
