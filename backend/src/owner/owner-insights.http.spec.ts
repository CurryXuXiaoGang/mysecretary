import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { createHmac } from 'crypto';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { jwks, sessionConfig, signToken } from '../testing/session';
import { TokenVerifier } from '../session/token-verifier';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../plugins/testing/plugins-http-fixture';
import { FakePluginProvider } from '../plugins/testing/fake-plugin';
import { testAnalytics, TEST_SUBJECT_KEY } from '../analytics/testing/analytics-stub';
import { insertUsage, type UsageFixture } from '../analytics/testing/usage-events';
import { UsageEvent } from '../analytics/entities/usage-event.entity';
import { UsageDaily } from '../analytics/entities/usage-daily.entity';
import { OwnerInsightsController } from './owner-insights.controller';
import { OwnerInsightsService } from './owner-insights.service';
import { OwnerTokenGuard } from './owner-token.guard';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([...PLUGINS_ENTITIES, UsageEvent, UsageDaily]);
afterAll(async () => { await destroyTestDataSource(ds); });

// 北京时间 2027-01-13（周三）12:00
const NOW = new Date('2027-01-13T12:00:00+08:00');

let ctx: Awaited<ReturnType<typeof createPluginsApp>> | undefined;
let a: string;
let b: string;
let boss: string;

async function start(key = TEST_SUBJECT_KEY) {
  await ctx?.app.close();
  ctx = await createPluginsApp(ds!, [new FakePluginProvider({ id: 'ai-news', name: '每日AI新闻' })], [
    { provide: TokenVerifier, useFactory: () => new TokenVerifier(sessionConfig(), jwks) },
    OwnerInsightsService,
    OwnerTokenGuard,
  ], { reviewers: [boss], analytics: testAnalytics(ds!, key) }, [OwnerInsightsController]);
}

beforeEach(async () => {
  if (!ds) return;
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  [a, b] = await resetPluginsDb(ds);
  await ds.query('TRUNCATE usage_events, usage_daily');
  const rows = await ds.query('INSERT INTO users (nickname) VALUES (NULL) RETURNING id');
  boss = String(rows[0].id);
  await start();
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await ctx?.app.close();
  ctx = undefined;
});

const token = (sub = boss) => signToken({ sub, type: 'owner.query' }, { audience: 'mysecretary-owner', expiresIn: 60 });
const url = (path: string) => `${ctx!.baseUrl}/api/internal/owner/${path}`;
const auth = (t = token()) => ({ Authorization: `Bearer ${t}` });
const overview = (query = '') => request(url(`overview${query}`)).get('').set(auth());
const users = (ids: unknown) => request(url('users')).post('').set(auth()).send({ ids });
const user = (id: unknown) => request(url('user')).post('').set(auth()).send({ id });

const subject = (id: string) => createHmac('sha256', TEST_SUBJECT_KEY).update(id).digest('hex');
const usage = (id: string, rows: Omit<UsageFixture, 'who'>[]) => insertUsage(ds!, rows.map(r => ({ who: subject(id), ...r })));
const daily = (day: string, name: string, n: number) =>
  ds!.query(`INSERT INTO usage_daily (day, name, platform, events, users) VALUES ($1, $2, 'all', $3, $3)`, [day, name, n]);
const testAccount = () => ds!.query(`INSERT INTO users (id, nickname, is_test) VALUES (0, '测试账户', true) ON CONFLICT (id) DO NOTHING`);

describe.skipIf(!ds)('认证', () => {
  const calls = (headers: Record<string, string>) => [
    request(url('overview')).get('').set(headers),
    request(url('users')).post('').set(headers).send({ ids: ['1'] }),
    request(url('user')).post('').set(headers).send({ id: '1' }),
  ];

  it('没带令牌、访问令牌、只带 Cookie：401', async () => {
    for (const headers of [{}, auth(signToken({ sub: boss })), { Cookie: `cx_access=${token()}` }] as Record<string, string>[]) {
      for (const call of calls(headers)) expect((await call).status).toBe(401);
    }
  });

  it('不是审核人、测试账户：403', async () => {
    for (const sub of [a, '0']) {
      for (const call of calls(auth(token(sub)))) expect((await call).status).toBe(403);
    }
  });

  it('成功是 200，不缓存', async () => {
    for (const call of calls(auth())) {
      const res = await call;
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });
});

describe.skipIf(!ds)('GET overview', () => {
  it('什么都没有', async () => {
    const { body } = await overview('?days=7');

    expect(body).toEqual({
      from: '2027-01-06', to: '2027-01-12', activeYesterday: 0, active7d: 0, retention7d: { kept: 0, cohort: 0 },
      daily: ['06', '07', '08', '09', '10', '11', '12'].map(d => ({ date: `2027-01-${d}`, users: 0 })),
      actions: [], hours: [],
    });
  });

  it('days 缺省 30，只认 7、30、90', async () => {
    expect((await overview()).body.daily).toHaveLength(30);
    expect((await overview('?days=90')).body.daily).toHaveLength(90);
    for (const q of ['?days=14', '?days=', '?days=7&days=30', '?days=07']) expect((await overview(q)).status, q).toBe(400);
  });

  it('活跃取每日汇总；昨天还没汇总时按原始记录算，只算有会话的', async () => {
    await daily('2027-01-11', '_active', 5);
    await usage(a, [{ at: '2027-01-12T09:00:00' }, { at: '2027-01-08T09:00:00' }]);
    await usage(b, [{ at: '2027-01-12T10:00:00' }]);
    await usage(boss, [{ at: '2027-01-07T09:00:00' }, { at: '2027-01-12T09:00:00', session: null }, { at: '2027-01-13T09:00:00' }]);

    const { body } = await overview('?days=7');

    expect([body.activeYesterday, body.active7d]).toEqual([2, 3]);
    expect(body.daily.slice(-2)).toEqual([{ date: '2027-01-11', users: 5 }, { date: '2027-01-12', users: 2 }]);
  });

  it('汇总里的数比原始记录大（有人删过记录）时用汇总的', async () => {
    await daily('2027-01-12', '_active', 4);
    await daily('2027-01-12', '_active_7d', 9);

    const { body } = await overview('?days=7');

    expect([body.activeYesterday, body.active7d, body.daily[6].users]).toEqual([4, 9, 4]);
  });

  it('留存只算第 7 天过完并汇总了的那几批', async () => {
    await daily('2026-12-13', '_new', 50); // 30 天范围从 12-14 起，范围外
    await daily('2026-12-13', '_kept_7d', 50);
    await daily('2026-12-14', '_new', 100);
    await daily('2026-12-14', '_kept_7d', 30);
    await daily('2027-01-05', '_new', 4); // 第 7 天是 01-12，刚过完
    await daily('2027-01-05', '_kept_7d', 1);
    await daily('2027-01-04', '_new', 3); // 没有 _kept_7d 行：还没汇总到
    await daily('2027-01-06', '_new', 2); // 第 7 天是今天
    await daily('2027-01-06', '_kept_7d', 2);

    expect((await overview('?days=30')).body.retention7d).toEqual({ kept: 31, cohort: 104 });
    // 7 天范围里的人都还没过第 7 天
    expect((await overview('?days=7')).body.retention7d).toEqual({ kept: 0, cohort: 0 });
  });

  it('常做的事按人数，时段按星期和钟点；范围外不算', async () => {
    await usage(a, [
      { at: '2027-01-11T09:05:00', name: 'message_sent', props: { input: 'voice' } }, // 周一
      { at: '2027-01-11T09:30:00', name: 'message_sent', props: { input: 'text' } },
      { at: '2027-01-12T09:00:00', name: 'calendar_viewed' }, // 周二
      { at: '2027-01-12T11:00:00', name: 'task_completion_toggled', props: { done: false } },
      { at: '2027-01-12T11:00:00', name: 'tool_used', props: { tool: 'create_task' } },
    ]);
    await usage(b, [
      { at: '2027-01-10T23:30:00', name: 'message_sent', props: { input: 'text' } }, // 周日
      { at: '2027-01-11T09:00:00', name: 'task_completion_toggled', props: { done: true } },
      { at: '2027-01-11T09:00:00', name: 'tool_used', props: { tool: 'plugin_custom__add_record' } },
      { at: '2027-01-11T09:00:00', name: 'review_viewed' },
      { at: '2027-01-05T09:00:00', name: 'plugin_action' }, // 范围外
      { at: '2027-01-13T09:00:00', name: 'plugin_action' }, // 今天
    ]);

    const { body } = await overview('?days=7');

    expect(body.actions).toEqual([
      { label: '聊天', users: 2 },
      { label: '语音输入', users: 1 },
      { label: '勾掉任务', users: 1 },
      { label: '看日历', users: 1 },
      { label: '看复盘', users: 1 },
      { label: '用插件', users: 1 },
    ]);
    expect(body.hours).toEqual([
      { weekday: 1, hour: 9, users: 2 },
      { weekday: 2, hour: 9, users: 1 },
      { weekday: 2, hour: 11, users: 1 },
      { weekday: 7, hour: 23, users: 1 },
    ]);
  });
});

describe.skipIf(!ds)('POST users', () => {
  it('请求里的每个编号一项', async () => {
    await testAccount();
    await usage(a, [
      { at: '2027-01-13T09:00:00', name: 'message_sent' },
      { at: '2027-01-13T10:00:00', name: 'message_sent' },
      { at: '2026-12-15T00:10:00', name: 'message_sent' }, // 含今天往前 30 天的第一天
      { at: '2026-12-14T23:50:00', name: 'message_sent' }, // 第 31 天
      { at: '2027-01-12T03:00:00', name: 'task_created', session: null },
    ]);
    await usage(b, [{ at: '2027-01-12T09:00:00' }]);
    await ds!.query('UPDATE users SET usage_stats = false WHERE id = $1', [b]);
    await usage('0', [{ at: '2027-01-12T09:00:00' }]);

    const res = await users([a, b, boss, '0', '999']);

    expect(res.body).toEqual({
      users: {
        [a]: { usage: 'on', activeDays: 2, messages: 3 },
        [b]: { usage: 'off' },
        [boss]: { usage: 'none' },
        '0': { usage: 'none' },
        '999': { usage: 'none' },
      },
    });
  });

  it('只有 30 天前的记录：on，数是 0；注销的账号是 none', async () => {
    await usage(a, [{ at: '2026-11-01T09:00:00' }]);
    await usage(b, [{ at: '2027-01-12T09:00:00' }]);
    await ds!.query('UPDATE users SET status = 2 WHERE id = $1', [b]);

    expect((await users([a, b])).body.users).toEqual({ [a]: { usage: 'on', activeDays: 0, messages: 0 }, [b]: { usage: 'none' } });
  });

  it('1 到 50 个编号字符串，别的 400', async () => {
    const fifty = Array.from({ length: 50 }, (_, i) => String(i + 1));
    expect((await users(fifty)).status).toBe(200);
    for (const ids of [undefined, [], [...fifty, '51'], '1', [1], ['x'], ['-1'], ['01'], ['1'.repeat(19)]]) {
      expect((await users(ids)).status, JSON.stringify(ids)).toBe(400);
    }
  });

  it('没配置使用统计密钥：503', async () => {
    await start('');

    expect((await users([a])).status).toBe(503);
    expect((await user(a)).status).toBe(503);
    expect((await overview()).status).toBe(200);
  });
});

describe.skipIf(!ds)('POST user', () => {
  const install = (id: string, plugin: string) =>
    ds!.query('INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)', [id, plugin]);

  it('关掉开关只回 off，插件也不带', async () => {
    await usage(a, [{ at: '2027-01-12T09:00:00' }]);
    await install(a, 'ai-news');
    await ds!.query('UPDATE users SET usage_stats = false WHERE id = $1', [a]);

    expect((await user(a)).body).toEqual({ usage: 'off' });
  });

  it('没有记录、没有账号、测试账户：none', async () => {
    await testAccount();
    await install(a, 'ai-news');
    for (const id of [a, '999', '0']) expect((await user(id)).body, id).toEqual({ usage: 'none' });
  });

  it('id 不合格：400', async () => {
    for (const id of [undefined, 1, 'x', ['1']]) expect((await user(id)).status, JSON.stringify(id)).toBe(400);
  });

  it('汇总', async () => {
    const s1 = '11111111-1111-1111-1111-111111111111';
    const s2 = '22222222-2222-2222-2222-222222222222';
    const s3 = '33333333-3333-3333-3333-333333333333';
    await install(a, 'ai-news');
    await install(a, 'u-abc123');
    await install(a, 'm-secret');
    await usage(a, [
      // 20 点只在一天里出现三次，9 点出现了两天：9 点排前面
      { at: '2027-01-10T20:00:00', name: 'message_sent', props: { input: 'text' }, session: s1 },
      { at: '2027-01-10T20:01:00', name: 'message_sent', props: { input: 'text' }, session: s1 },
      { at: '2027-01-10T20:02:00', name: 'message_sent', props: { input: 'voice' }, session: s1 },
      { at: '2027-01-11T09:00:00', name: 'calendar_viewed', platform: 'ios', session: s2 },
      { at: '2027-01-12T09:00:00', name: 'calendar_viewed', platform: 'web', session: s3 },
      { at: '2027-01-12T15:00:00', name: 'calendar_viewed', platform: 'web', session: s3 },
      { at: '2027-01-12T16:00:00', name: 'app_open', platform: 'web', session: s3 },
      { at: '2026-12-01T09:00:00', name: 'message_sent', props: { input: 'text' } }, // 30 天外
    ]);

    const { body } = await user(a);
    const { steps, ...rest } = body;

    expect(rest).toEqual({
      usage: 'on',
      actions: [{ label: '聊天', count: 3 }, { label: '看日历', count: 3 }, { label: '语音输入', count: 1 }],
      commonHours: [9, 20, 15],
      platforms: { android: 1, ios: 1, web: 1 },
      inputs: { text: 2, voice: 1 },
      daysPerWeek: 1,
      plugins: { builtin: ['每日AI新闻'], others: 2 },
      stepsTruncated: false,
    });
    expect(steps).toHaveLength(7);
    expect(steps[0]).toEqual({ at: '2027-01-12T08:00:00.000Z', text: '打开了网页版' });
    expect((await user(a)).text).not.toMatch(/u-abc123|m-secret|message_sent|calendar_viewed/);
  });

  it('句子', async () => {
    const cases: [string, Record<string, unknown>, string, string?][] = [
      ['app_open', { source: 'icon' }, '打开了 App（点图标）'],
      ['app_open', { source: 'task_reminder' }, '打开了 App（从任务提醒进来）'],
      ['app_open', { source: 'plugin_reminder' }, '打开了 App（从插件提醒进来）'],
      ['app_open', { source: 'web' }, '打开了网页版', 'web'],
      ['app_open', {}, '打开了网页版', 'web'],
      ['screen_view', { screen: '/calendar' }, '看了「日历」页'],
      ['screen_view', { screen: '/task/:id' }, '看了「任务」页'],
      ['screen_view', { screen: '/plugins/:id/edit' }, '看了「插件」页'],
      ['screen_view', { screen: '/legal/privacy' }, '看了「协议」页'],
      ['screen_view', { screen: '/onboarding' }, '看了一个页面'],
      ['screen_view', {}, '看了一个页面'],
      ['app_error', { kind: 'js' }, '程序出了一次错'],
      ['account_first_seen', {}, '第一次使用'],
      ['onboarding_step', { step: 'calendar', result: 'skipped' }, '做了一步初始设置（跳过）'],
      ['permission_result', { permission: 'microphone', granted: false }, '没允许了麦克风权限'],
      ['permission_result', { granted: true }, '允许了权限'],
      ['signed_out', {}, '退出登录'],
      ['setting_changed', { key: 'nickname' }, '改了一项设置'],
      ['message_sent', { input: 'voice', length_bucket: '21_100' }, '发了一条消息（语音，21 到 100 个字）'],
      ['message_sent', { input: 'text' }, '发了一条消息（打字）'],
      ['message_sent', {}, '发了一条消息'],
      ['reply_finished', { ok: false, output_tokens: 5 }, '秘书回复失败'],
      ['reply_blocked', { reason: 'insufficient_credits' }, '点数不够，秘书没有回复'],
      ['tool_used', { tool: 'web_search', ok: true }, '秘书上网搜索（成功）'],
      ['tool_used', { tool: 'plugin_feishu_notes__add_note', ok: false }, '秘书用了插件（失败）'],
      ['tool_used', { tool: '__proto__' }, '做了一个新的操作'],
      ['voice_input', { result: 'filled' }, '用语音输入（填进去了）'],
      ['reply_spoken', {}, '听了一次朗读'],
      ['text_copied', { what: 'email' }, '复制了一段文字'],
      ['task_created', { level: 5 }, '新建了 1 个任务'],
      ['task_created', { level: 4, via: 'chat' }, '新建了 1 个任务'],
      ['task_created', { level: 4, via: 'nightly' }, '秘书在夜里排了 1 个任务'],
      ['task_changed', { change: 'rescheduled' }, '改期了 1 个任务'],
      ['task_changed', {}, '修改了 1 个任务'],
      ['task_completion_toggled', { done: true, days_from_plan: -2 }, '勾掉了 1 个任务（比计划早 2 天）'],
      ['task_completion_toggled', { done: false, days_from_plan: 3 }, '取消勾选了 1 个任务（比计划晚 3 天）'],
      ['task_completion_toggled', { done: true, days_from_plan: 0 }, '勾掉了 1 个任务'],
      ['task_deleted', {}, '删了 1 个任务'],
      ['change_undone', {}, '撤销了一次改动'],
      ['overdue_moved', { count: 4 }, '秘书把 4 个过期任务挪后了'],
      ['overdue_moved', { count: '<b>' }, '秘书把过期任务挪后了'],
      ['calendar_viewed', { view: 'month' }, '看了日历（按月）'],
      ['calendar_synced', { ok: true }, '同步日历成功'],
      ['reminder_opened', { kind: 'plugin' }, '点开了插件提醒'],
      ['review_viewed', {}, '看了复盘'],
      ['plugin_installed', { plugin: 'ai-news' }, '装了每日AI新闻'],
      ['plugin_uninstalled', { plugin: 'custom' }, '卸了一个插件'],
      ['plugin_action', { plugin: 'ai-news' }, '在每日AI新闻里做了一个操作'],
      ['plugin_action', { plugin: 'u-abc' }, '在一个插件里做了一个操作'],
      ['plugin_builder_step', { step: 'purpose' }, '做自建插件走了一步'],
      ['plugin_created', {}, '做好了一个自建插件'],
      ['plugin_record_added', {}, '在插件里记了一条'],
      ['account_connection', { result: 'denied' }, '连接外部账号没成功'],
      ['billing_viewed', {}, '看了充值页'],
      ['order_created', {}, '下了一个充值订单'],
      ['order_paid', {}, '充值成功'],
      ['order_refunded', {}, '订单退款'],
      ['feedback_submitted', {}, '提交了一条反馈'],
      ['something_new', { secret: '原始字段' }, '做了一个新的操作'],
    ];
    const base = Date.parse('2027-01-12T09:00:00+08:00');
    // 越靠前的越新，接口新的在前，顺序和表一致
    await usage(a, cases.map(([name, props, , platform], i) => ({ name, props, platform: platform ?? 'android', at: new Date(base - i * 1000) })));
    await usage(a, [{ name: 'app_background', at: '2027-01-12T10:00:00' }, { name: 'credits_charged', at: '2027-01-12T10:00:00' }]);

    const { body } = await user(a);

    expect(body.steps.map((s: { text: string }) => s.text)).toEqual(cases.map(c => c[2]));
  });

  it('一晚排的任务合成一句，排在那晚最后一条的位置，不占 200 条的名额', async () => {
    const night = (at: string) => ({ at, name: 'task_created', props: { level: 4, via: 'nightly' }, platform: null, session: null });
    await usage(a, [
      night('2027-01-11T02:00:01'),
      night('2027-01-12T02:00:01'),
      { at: '2027-01-12T02:00:02', name: 'overdue_moved', props: { count: 2 }, platform: null, session: null },
      night('2027-01-12T02:00:03'),
      { at: '2027-01-12T09:00:00', name: 'task_created', props: { level: 4, via: 'chat' } },
      // 同一晚超过 200 条
      ...Array.from({ length: 201 }, () => night('2027-01-10T02:00:00')),
      { at: '2027-01-09T09:00:00', name: 'signed_out' },
    ]);

    const { body } = await user(a);

    expect(body.steps).toEqual([
      { at: '2027-01-12T01:00:00.000Z', text: '新建了 1 个任务' },
      { at: '2027-01-11T18:00:03.000Z', text: '秘书在夜里排了 2 个任务' },
      { at: '2027-01-11T18:00:02.000Z', text: '秘书把 2 个过期任务挪后了' },
      { at: '2027-01-10T18:00:01.000Z', text: '秘书在夜里排了 1 个任务' },
      { at: '2027-01-09T18:00:00.000Z', text: '秘书在夜里排了 201 个任务' },
      { at: '2027-01-09T01:00:00.000Z', text: '退出登录' },
    ]);
    expect(body.stepsTruncated).toBe(false);
  });

  it('每一步只要近 7 天，最多 200 条', async () => {
    await usage(a, [{ at: '2027-01-06T23:59:00' }, { at: '2027-01-07T00:00:00' }]);
    expect((await user(a)).body).toMatchObject({ steps: [{ at: '2027-01-06T16:00:00.000Z' }], stepsTruncated: false });

    await usage(a, Array.from({ length: 200 }, (_, i) => ({ at: new Date(Date.parse('2027-01-08T00:00:00+08:00') + i * 1000) })));
    const { body } = await user(a);
    expect(body.steps).toHaveLength(200);
    expect(body.stepsTruncated).toBe(true);
  });

  it('日志里没有账号编号和结果', async () => {
    await usage(a, [{ at: '2027-01-12T09:00:00', name: 'message_sent' }]);
    const logged: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => { logged.push(JSON.stringify(args)); });
    }

    await users([a]);
    await user(a);
    await overview();

    expect(logged).toEqual([]);
  });
});
