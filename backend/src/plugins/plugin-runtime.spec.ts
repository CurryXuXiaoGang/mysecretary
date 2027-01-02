import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { collectLogs } from '../testing/logs';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOAuthState } from './entities/plugin-oauth-state.entity';
import { PluginAppFlow } from './entities/plugin-app-flow.entity';
import { PluginNotFoundError, PluginNotInstalledError, PluginUnavailableError } from './plugin-errors';
import { PluginOutputError } from './plugin-output';
import { PluginInstallationsService } from './plugin-installations.service';
import { officialDirectory } from './testing/official-directory';
import { PluginRuntime } from './plugin-runtime';
import { FAKE_CHAT_CARD, FAKE_PAGE, FakePluginProvider, makeFakeCapability } from './testing/fake-plugin';
import { runWithLanguage } from '../i18n/language-context';
import { testAnalytics } from '../analytics/testing/analytics-stub';

// vitest globals: true，vi 不需要显式导入
vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, PluginInstallation, PluginConnection, PluginOAuthState, PluginAppFlow]);

describe.skipIf(!ds)('PluginRuntime', () => {
  let installations: PluginInstallationsService;
  let userId: string;

  beforeEach(async () => {
    await ds!.query('TRUNCATE plugin_app_flows, plugin_connections, plugin_oauth_states, plugin_installations, users RESTART IDENTITY CASCADE');
    const rows = await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`);
    userId = String(rows[0].id);
    installations = new PluginInstallationsService(ds!, testAnalytics());
  });
  afterAll(async () => { await destroyTestDataSource(ds); });

  function makeRuntime(providers: FakePluginProvider[], timeoutMs?: number) {
    return new PluginRuntime(officialDirectory(providers), installations, testAnalytics(), timeoutMs);
  }

  function makeUser(id = userId): User {
    const u = new User();
    u.id = id;
    u.timezone = 'Asia/Shanghai';
    return u;
  }

  // ── installedProviders ──────────────────────────────────────────────

  it('installedProviders：只返回已安装且可用的，按登记顺序', async () => {
    const a = new FakePluginProvider({ id: 'a' });
    const b = new FakePluginProvider({ id: 'b' });
    const c = new FakePluginProvider({ id: 'c', isAvailableToFn: () => false });
    const runtime = makeRuntime([a, b, c]);

    await installations.install(userId, 'a');
    await installations.install(userId, 'c');

    const result = await runtime.installedProviders(makeUser());
    expect(result.map(p => p.manifest.id)).toEqual(['a']);
  });

  // ── getPage ─────────────────────────────────────────────────────────

  it('getPage：未安装抛 PluginNotInstalledError', async () => {
    const runtime = makeRuntime([new FakePluginProvider({ id: 'p' })]);
    await expect(runtime.getPage(makeUser(), 'p', 'home')).rejects.toBeInstanceOf(PluginNotInstalledError);
  });

  it('getPage：插件不存在抛 PluginNotFoundError', async () => {
    const runtime = makeRuntime([]);
    await expect(runtime.getPage(makeUser(), 'no-such', 'home')).rejects.toBeInstanceOf(PluginNotFoundError);
  });

  it('getPage：超时抛 PluginUnavailableError（使用 50ms 超时）', async () => {
    const provider = new FakePluginProvider({ id: 'slow', getPageResult: 'hang' });
    const runtime = makeRuntime([provider], 50);
    await installations.install(userId, 'slow');
    await expect(runtime.getPage(makeUser(), 'slow', 'home')).rejects.toBeInstanceOf(PluginUnavailableError);
  });

  it('getPage：输出不合格抛 PluginOutputError', async () => {
    const provider = new FakePluginProvider({ id: 'bad', getPageResult: { notAPage: true } });
    const runtime = makeRuntime([provider]);
    await installations.install(userId, 'bad');
    await expect(runtime.getPage(makeUser(), 'bad', 'home')).rejects.toBeInstanceOf(PluginOutputError);
  });

  it('getPage：插件方抛错被包装成 PluginUnavailableError', async () => {
    const provider = new FakePluginProvider({ id: 'err', getPageResult: new Error('内部故障') });
    const runtime = makeRuntime([provider]);
    await installations.install(userId, 'err');
    await expect(runtime.getPage(makeUser(), 'err', 'home')).rejects.toBeInstanceOf(PluginUnavailableError);
  });

  it('getPage：合格输出正常返回', async () => {
    const provider = new FakePluginProvider({ id: 'ok', getPageResult: FAKE_PAGE });
    const runtime = makeRuntime([provider]);
    await installations.install(userId, 'ok');
    const page = await runtime.getPage(makeUser(), 'ok', 'home');
    expect(page.title).toBe('页面');
  });

  it('getPage：输出不合格时记 warn（插件编号 + 原因），仍抛 PluginOutputError', async () => {
    const provider = new FakePluginProvider({ id: 'bad-warn-page', getPageResult: { notAPage: true } });
    const runtime = makeRuntime([provider]);
    const warnSpy = vi.spyOn((runtime as any).logger, 'warn');
    await installations.install(userId, 'bad-warn-page');

    await expect(runtime.getPage(makeUser(), 'bad-warn-page', 'home')).rejects.toBeInstanceOf(PluginOutputError);

    expect(warnSpy).toHaveBeenCalledOnce();
    const warnMsg = warnSpy.mock.calls[0][0] as string;
    expect(warnMsg).toContain('bad-warn-page');
    expect(warnMsg).toContain('页面不合格');
    expect(warnMsg).toMatch(/：.+/); // reason 在冒号后面，非空
  });

  // ── handleAction ─────────────────────────────────────────────────────

  it('handleAction：输出不合格时记 warn（插件编号 + 原因），仍抛 PluginOutputError', async () => {
    const provider = new FakePluginProvider({
      id: 'bad-warn-action',
      handleActionResult: { page: { title: '结果', blocks: [{ type: 'invalid-block' }] } },
    });
    const runtime = makeRuntime([provider]);
    const warnSpy = vi.spyOn((runtime as any).logger, 'warn');
    await installations.install(userId, 'bad-warn-action');

    await expect(
      runtime.handleAction(makeUser(), 'bad-warn-action', { action: 'test' }),
    ).rejects.toBeInstanceOf(PluginOutputError);

    expect(warnSpy).toHaveBeenCalledOnce();
    const warnMsg = warnSpy.mock.calls[0][0] as string;
    expect(warnMsg).toContain('bad-warn-action');
    expect(warnMsg).toContain('动作结果不合格');
    expect(warnMsg).toMatch(/：.+/); // reason 在冒号后面，非空
  });

  // ── invokeCapability ─────────────────────────────────────────────────

  it('invokeCapability：卡片不合格时 card 为 null，result 照常返回', async () => {
    const cap = makeFakeCapability('c', { result: { ok: true }, card: { badCard: 1 } });
    const provider = new FakePluginProvider({ id: 'cp', capabilities: [cap] });
    const runtime = makeRuntime([provider]);
    await installations.install(userId, 'cp');
    const out = await runtime.invokeCapability(makeUser(), provider, cap, {});
    expect(out.result).toEqual({ ok: true });
    expect(out.card).toBeNull();
  });

  it('invokeCapability：合格卡片正常返回', async () => {
    const cap = makeFakeCapability('c', { result: { ok: true }, card: FAKE_CHAT_CARD });
    const provider = new FakePluginProvider({ id: 'cp2', capabilities: [cap] });
    const runtime = makeRuntime([provider]);
    await installations.install(userId, 'cp2');
    const out = await runtime.invokeCapability(makeUser(), provider, cap, {});
    expect(out.card).not.toBeNull();
    expect(out.card!.title).toBe('卡片');
  });

  it('invokeCapability：超时抛 PluginUnavailableError（50ms）', async () => {
    const cap = makeFakeCapability('c', 'hang');
    const provider = new FakePluginProvider({ id: 'slow2', capabilities: [cap] });
    const runtime = makeRuntime([provider], 50);
    await expect(runtime.invokeCapability(makeUser(), provider, cap, {})).rejects.toBeInstanceOf(PluginUnavailableError);
  });

  // ── dailyCards ────────────────────────────────────────────────────────

  it('dailyCards：已安装且有每日卡片的插件返回卡片记录', async () => {
    const provider = new FakePluginProvider({ id: 'daily', hasDailyCard: true, dailyCardResult: FAKE_CHAT_CARD });
    const runtime = makeRuntime([provider]);
    await installations.install(userId, 'daily');
    const cards = await runtime.dailyCards(makeUser());
    expect(cards).toHaveLength(1);
    expect(cards[0].pluginId).toBe('daily');
    expect(cards[0].card.title).toBe('卡片');
  });

  it('dailyCards：某个插件出错，其余照常返回', async () => {
    const good = new FakePluginProvider({ id: 'good', hasDailyCard: true, dailyCardResult: FAKE_CHAT_CARD });
    const bad = new FakePluginProvider({ id: 'bad2', hasDailyCard: true, dailyCardResult: new Error('挂了') });
    const runtime = makeRuntime([good, bad]);
    await installations.install(userId, 'good');
    await installations.install(userId, 'bad2');
    const cards = await runtime.dailyCards(makeUser());
    expect(cards.map(c => c.pluginId)).toEqual(['good']);
  });

  it('dailyCards：出错时日志只写种类，原话里的用户内容不写；我们自己写的原因照旧写', async () => {
    class InternalServerError extends Error {}
    const daily = (id: string, dailyCardResult: unknown) => new FakePluginProvider({ id, hasDailyCard: true, dailyCardResult: dailyCardResult as never });
    const said = Object.assign(new InternalServerError('500 每天写一句话，提醒我膝盖有旧伤'), { status: 500 });
    const runtime = makeRuntime([daily('ai', said), daily('shape', { title: 1, blocks: [] }), daily('slow', 'hang')], 50);
    for (const id of ['ai', 'shape', 'slow']) await installations.install(userId, id);

    const printed = collectLogs();
    const cards = await runtime.dailyCards(makeUser()).finally(() => vi.restoreAllMocks());
    expect(cards).toEqual([]);
    expect(printed).toEqual([
      ['warn', '插件 ai 每日卡片出错：InternalServerError 500'],
      ['warn', expect.stringMatching(/^插件 shape 每日卡片出错：插件输出不合格：./)],
      ['warn', '插件 slow 每日卡片出错：超时'],
    ]);
  });

  it('dailyCards：没有安装插件返回空列表', async () => {
    const runtime = makeRuntime([new FakePluginProvider({ id: 'x', hasDailyCard: true })]);
    expect(await runtime.dailyCards(makeUser())).toEqual([]);
  });

  // ── uninstall 事务 ───────────────────────────────────────────────────

  it('uninstall：删除安装行并调用钩子，两者同一事务（钩子成功时安装行已消失）', async () => {
    let hookCalled = false;
    const provider = new FakePluginProvider({
      id: 'tx-ok',
      onUninstallFn: async (uid, _mgr) => { hookCalled = true; expect(uid).toBe(userId); },
    });
    await installations.install(userId, 'tx-ok');
    await installations.uninstall(userId, provider);

    expect(hookCalled).toBe(true);
    expect(await installations.isInstalled(userId, 'tx-ok')).toBe(false);
  });

  it('uninstall：钩子抛错时事务回滚，安装行仍在', async () => {
    const provider = new FakePluginProvider({
      id: 'tx-fail',
      onUninstallFn: async () => { throw new Error('钩子故障'); },
    });
    await installations.install(userId, 'tx-fail');
    await expect(installations.uninstall(userId, provider)).rejects.toThrow('钩子故障');
    expect(await installations.isInstalled(userId, 'tx-fail')).toBe(true);
  });

  it('uninstall 未安装的插件：成功且钩子不调用', async () => {
    let hookCalled = false;
    const provider = new FakePluginProvider({
      id: 'not-installed',
      onUninstallFn: async () => { hookCalled = true; },
    });
    await expect(installations.uninstall(userId, provider)).resolves.toBeUndefined();
    expect(hookCalled).toBe(false);
  });
});

describe('PluginRuntime.contextFor 带上请求语言', () => {
  it('请求语言为英文时 language 为 en，没有请求上下文时为 zh', async () => {
    const runtime = new PluginRuntime({} as never, {} as never, testAnalytics(), 100);
    const user = { id: 'u1', timezone: 'Asia/Shanghai' } as never;
    const ctxEn = await runWithLanguage('en', () => runtime.contextFor(user));
    expect(ctxEn.language).toBe('en');
    const ctxZh = await runtime.contextFor(user);
    expect(ctxZh.language).toBe('zh');
  });
});
