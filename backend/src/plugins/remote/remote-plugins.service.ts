import { randomInt } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { CreditService } from '../../billing/credit.service';
import { errorKind } from '../../common/error.util';
import { dateToCN } from '../../common/date.util';
import type { Language } from '../../i18n/language';
import { TestAccountOwners } from '../../test-account/test-account-owners';
import type { User } from '../../users/entities/user.entity';
import { delistBySource } from '../market/market-store';
import { PluginInstallationsService } from '../plugin-installations.service';
import { validateChatCard, type PluginChatCard } from '../plugin-output';
import { validateProviders } from '../plugin-registry';
import type { PluginProvider } from '../plugin.types';
import { unavailableProvider } from '../unavailable';
import { RECIPE_CHAT_MODEL, type RecipeModel } from '../recipes/recipe-model';
import { PLUGIN_TOKEN_CRYPTO, type TokenCrypto } from '../token-crypto';
import { MCP_CLIENT, McpAuthError, McpUnavailableError, type McpClient, type McpTool } from './contracts';
import type { DelegateInput } from './delegate';
import { authSchema, checkAddress, parseRemotePackage, REMOTE_LIMITS, RemotePackageError, toolSchema, type RemoteAuth, type RemotePackage } from './remote-package';
import { remoteServer, RemoteProvider, type RemoteDeps, type RemoteState } from './remote.provider';
import { UnsafeAddressError } from './safe-fetch';

export class RemoteForbiddenError extends Error {}
export class RemoteNoCreditsError extends Error {}
export class RemoteNoKeyStoreError extends Error {}
/** 连不上，而且用户填了密钥：有的服务密钥错了也只回一段看不懂的内容，提示里要把密钥也说进去 */
export class RemoteKeyedUnavailableError extends McpUnavailableError {}

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const newRemoteId = () => `r-${Array.from({ length: 8 }, () => ID_CHARS[randomInt(ID_CHARS.length)]).join('')}`;

const connectSchema = z.object({ url: z.string().max(500), auth: authSchema, key: z.string().max(2000).optional() });
const draftSchema = z.object({
  name: z.string().trim().min(1).max(REMOTE_LIMITS.name),
  glyph: z.string().max(8),
  color: z.string(),
  url: z.string().max(500),
  auth: authSchema,
  tools: z.array(z.string()).min(1).max(REMOTE_LIMITS.tools),
  /** 对方没标只读、用户标成「只是查」的 */
  readOnlyTools: z.array(z.string()).max(REMOTE_LIMITS.tools).optional(),
});
const createSchema = z.object({ draft: draftSchema, key: z.string().max(2000).optional() });
const trySchema = createSchema.extend({ message: z.string().trim().min(1).max(REMOTE_LIMITS.message) });

export interface ListedTool { name: string; description: string; readOnly: boolean; canMark: boolean }

function parse<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const result = schema.safeParse(raw);
  if (!result.success) throw new RemotePackageError(String([...result.error.issues[0]?.path ?? []].pop() ?? 'package'));
  return result.data;
}

/** 密钥要能放进请求头 */
function keyFor(auth: RemoteAuth, key: string | undefined): string | undefined {
  if (auth.type === 'none') return undefined;
  const value = key?.trim() ?? '';
  if (!/^[\x21-\x7e][\x20-\x7e]*$/.test(value)) throw new RemotePackageError('key');
  return value;
}

@Injectable()
export class RemotePluginsService {
  private readonly logger = new Logger(RemotePluginsService.name);

  private readonly state: RemoteState = {
    disabled: async (userId, pluginId) => {
      const rows: { tool: string }[] = await this.dataSource.query(
        'SELECT tool FROM remote_plugin_disabled WHERE user_id = $1 AND plugin_id = $2', [userId, pluginId]);
      return new Set(rows.map((r) => r.tool));
    },
    disable: async (userId, pluginId, tools) => {
      for (const tool of tools) {
        await this.dataSource.query(
          'INSERT INTO remote_plugin_disabled (user_id, plugin_id, tool) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, pluginId, tool]);
      }
    },
    enable: async (userId, pluginId, tool) => {
      await this.dataSource.query('DELETE FROM remote_plugin_disabled WHERE user_id = $1 AND plugin_id = $2 AND tool = $3', [userId, pluginId, tool]);
    },
    save: async (pluginId, pkg) => {
      await this.dataSource.query('UPDATE remote_plugins SET package = $1 WHERE id = $2', [JSON.stringify(pkg), pluginId]);
    },
  };

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly credits: CreditService,
    private readonly installations: PluginInstallationsService,
    @Inject(MCP_CLIENT) private readonly client: McpClient,
    @Inject(RECIPE_CHAT_MODEL) private readonly model: RecipeModel,
    @Inject(PLUGIN_TOKEN_CRYPTO) private readonly crypto: TokenCrypto | null,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}

  /** 配置 remote_plugins.allowed_user_ids：编号数组，或 ["*"]；没配时对所有人关闭。测试账户跟着主人 */
  allowed(userId: string, isTest = false): boolean {
    const ids = (this.config.get<Array<string | number>>('remote_plugins.allowed_user_ids') ?? []).map(String);
    if (ids.includes('*') || ids.includes(String(userId))) return true;
    return isTest && (this.testAccountOwners?.all() ?? []).some((owner) => ids.includes(owner));
  }

  private deps(editable: boolean, state: RemoteState = this.state): RemoteDeps {
    return { client: this.client, model: this.model as unknown as DelegateInput['model'], credits: this.credits, state, editable };
  }

  /** 读不出来的（比如地址规则后来收紧）跳过并记一条 */
  private build(row: { id: string; package: unknown }): RemoteProvider[] {
    try {
      return [new RemoteProvider(row.id, parseRemotePackage(row.package), this.deps(true))];
    } catch (err) {
      this.logger.error(`外部服务插件 ${row.id} 读不出来：${(err as RemotePackageError).reason ?? errorKind(err)}`);
      return [];
    }
  }

  async providersFor(userId: string, isTest = false): Promise<RemoteProvider[]> {
    if (!this.allowed(userId, isTest)) return [];
    const rows: { id: string; package: unknown }[] = await this.dataSource.query(
      'SELECT id, package FROM remote_plugins WHERE user_id = $1 ORDER BY created_at', [userId]);
    return rows.flatMap((row) => this.build(row));
  }

  /** 自己接入的里面用不了、但还存着东西的：移出名单后是全部，在名单里是插件包读不出来的那些。好让人删掉 */
  async stranded(userId: string, isTest = false): Promise<PluginProvider[]> {
    const rows: { id: string; package: unknown }[] = await this.dataSource.query(
      'SELECT id, package FROM remote_plugins WHERE user_id = $1 ORDER BY created_at', [userId]);
    const listed = this.allowed(userId, isTest);
    return rows.filter((row) => !listed || this.build(row).length === 0).map((row) => {
      const pkg = (row.package ?? {}) as { name?: string; glyph?: string; color?: string; auth?: { type?: string } };
      const both = (s: string) => ({ zh: s, en: s });
      const name = both(pkg.name ?? row.id);
      const needsAccount = !!pkg.auth?.type && pkg.auth.type !== 'none';
      return unavailableProvider({
        manifest: {
          id: row.id, name, icon: { glyph: both(pkg.glyph ?? '?'), color: pkg.color ?? '#4B5563' }, needsAccount,
        } as PluginProvider['manifest'],
        ...(needsAccount ? {
          account: {
            serviceName: name,
            connector: { kind: 'key', guide: { url: '', steps: [], label: name }, verify: async () => { throw new RemoteForbiddenError(); } },
          },
        } : {}),
        onUninstall: async (user, manager) => {
          await manager.query('DELETE FROM remote_plugin_disabled WHERE user_id = $1 AND plugin_id = $2', [user, row.id]);
        },
      });
    });
  }

  private async live(url: string, auth: RemoteAuth, key: string | undefined): Promise<{ transport: 'http' | 'sse'; tools: McpTool[] }> {
    checkAddress(url);
    for (const transport of ['http', 'sse'] as const) {
      try {
        return { transport, tools: await this.client.listTools(remoteServer(url, transport, auth, key)) };
      } catch (err) {
        if (err instanceof McpAuthError || err instanceof UnsafeAddressError) throw err;
        this.logger.warn(`外部服务列功能失败（${transport}）：${errorKind(err)}`);
      }
    }
    if (auth.type !== 'none') throw new RemoteKeyedUnavailableError('protocol');
    throw new McpUnavailableError('protocol');
  }

  async listTools(user: User, raw: unknown): Promise<{ tools: ListedTool[] }> {
    if (!this.allowed(user.id, user.isTest)) throw new RemoteForbiddenError();
    const { url, auth, key } = parse(connectSchema, raw);
    const { tools } = await this.live(url, auth, keyFor(auth, key));
    // 名字、说明超限的和参数结构太大的不给选
    return {
      tools: tools.filter((tool) => toolSchema.safeParse(tool).success).slice(0, REMOTE_LIMITS.listed)
        .map(({ name, description, readOnly }) => ({ name, description, readOnly: readOnly === true, canMark: readOnly === undefined })),
    };
  }

  /** 按此刻对方给的功能造出插件包 */
  private async assemble(draft: z.infer<typeof draftSchema>, key: string | undefined, language: Language): Promise<RemotePackage> {
    const { transport, tools } = await this.live(draft.url, draft.auth, key);
    const chosen = draft.tools.map((name) => {
      const found = tools.find((tool) => tool.name === name);
      if (!found) throw new RemotePackageError('tools');
      return draft.readOnlyTools?.includes(name) ? { ...found, markedReadOnly: true } : found;
    });
    return parseRemotePackage({ ...draft, kind: 'remote', language, transport, tools: chosen });
  }

  /** 试一次：和聊天里走同一套，什么都不保存 */
  async tryOnce(user: User, raw: unknown, language: Language): Promise<{ card: PluginChatCard }> {
    if (!this.allowed(user.id, user.isTest)) throw new RemoteForbiddenError();
    const { draft, key, message } = parse(trySchema, raw);
    const value = keyFor(draft.auth, key);
    const pkg = await this.assemble(draft, value, language);
    if (!(await this.credits.hasBalance(user.id))) throw new RemoteNoCreditsError();
    const nothing: RemoteState = { disabled: async () => new Set(), disable: async () => {}, enable: async () => {}, save: async () => {} };
    const provider = new RemoteProvider('r-try', pkg, this.deps(false, nothing));
    const capability = provider.capabilities[provider.capabilities.length - 1]; // 有会改数据的功能就走 do，和聊天里用户明确要改一样
    const { card } = await capability.invoke({
      userId: user.id, timezone: user.timezone || 'Asia/Shanghai', language, now: new Date(), userMessage: message,
      ...(value ? { account: { status: 'connected', access: { token: async () => value, invalidate: async () => {} } } } : {}),
    }, {});
    if (!card) throw new (draft.auth.type === 'none' ? McpUnavailableError : RemoteKeyedUnavailableError)('protocol');
    return { card: validateChatCard(card) };
  }

  async create(user: User, raw: unknown, language: Language): Promise<{ id: string }> {
    if (!this.allowed(user.id, user.isTest)) throw new RemoteForbiddenError();
    const { draft, key } = parse(createSchema, raw);
    const value = keyFor(draft.auth, key);
    if (value && !this.crypto) throw new RemoteNoKeyStoreError();
    const [{ count }] = await this.dataSource.query('SELECT count(*)::int AS count FROM remote_plugins WHERE user_id = $1', [user.id]);
    if (count >= REMOTE_LIMITS.plugins) throw new RemotePackageError('limit');
    const pkg = await this.assemble(draft, value, language);
    const id = newRemoteId();
    validateProviders([new RemoteProvider(id, pkg, this.deps(true))]);
    await this.dataSource.transaction(async (manager) => {
      await manager.query('INSERT INTO remote_plugins (id, user_id, package) VALUES ($1, $2, $3)', [id, user.id, JSON.stringify(pkg)]);
      if (value) {
        await manager.query(
          `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, consented_at)
           VALUES ($1, $2, 'connected', $3, now())`, [user.id, id, this.crypto!.encrypt(value)]);
      }
    });
    await this.installations.install(user.id, id);
    return { id };
  }

  /** 市场「申请上架」取作者自己那份；插件包里本来就没有密钥 */
  async sourceOf(userId: string, pluginId: string): Promise<unknown | null> {
    if (!pluginId.startsWith('r-') || !this.allowed(userId)) return null;
    const rows: { package: unknown }[] = await this.dataSource.query(
      'SELECT package FROM remote_plugins WHERE id = $1 AND user_id = $2', [pluginId, userId]);
    return rows[0]?.package ?? null;
  }

  /** 从市场装的：不能自己确认对方的改动，名单外的账户看不到 */
  installedProvider(id: string, pkg: RemotePackage): RemoteProvider {
    return new RemoteProvider(id, pkg, { ...this.deps(false), availableTo: (userId, isTest) => this.allowed(userId, isTest) });
  }

  /** 删除不看名单。不是自己的或不存在返回 false */
  async remove(id: string, userId: string): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const [, affected] = await manager.query('DELETE FROM remote_plugins WHERE id = $1 AND user_id = $2', [id, userId]);
      if (!affected) return false;
      for (const table of ['remote_plugin_disabled', 'plugin_installations', 'plugin_connections']) {
        await manager.query(`DELETE FROM ${table} WHERE user_id = $1 AND plugin_id = $2`, [userId, id]);
      }
      await delistBySource(manager, userId, id);
      return true;
    });
  }
}
