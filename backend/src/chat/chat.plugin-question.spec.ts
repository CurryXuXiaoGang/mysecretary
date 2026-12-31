import { describe, it, expect, afterAll, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { createPluginsApp, insertRecipe, PLUGINS_ENTITIES, resetPluginsDb } from '../plugins/testing/plugins-http-fixture';
import { PluginChatBridge } from '../plugins/plugin-chat.bridge';
import { RECIPE_COLORS, type RecipePackage } from '../plugins/recipes/recipe-package';
import { PUSHUPS } from '../plugins/testing/pushups';
import type { User } from '../users/entities/user.entity';
import { ChatMessage } from './entities/chat-message.entity';
import { ChatService } from './chat.service';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
const WEIGHT: RecipePackage = {
  version: 1, language: 'zh', name: '体重记录', icon: { glyph: '重', color: RECIPE_COLORS[1] }, intro: '体重，说一句就记下',
  record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] },
  abilities: [{ action: 'add_record', when: '用户说体重时' }, { action: 'show_recent', when: '用户问体重时' }],
  page: { show: 'records' },
  remind: { times: ['21:00'], days: EVERY_DAY, text: '今天体重多少？' },
};
const { remind: _remind, ...NO_REMIND } = WEIGHT;

const ds: DataSource | null = await createTestDataSource([...PLUGINS_ENTITIES, ChatMessage]);
afterAll(async () => { await destroyTestDataSource(ds); });

// 插件、安装记录和聊天记录都是真的库；模型和扣点是替身
describe.skipIf(!ds)('回答插件的提问', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let bridge: PluginChatBridge;
  let userA: string;
  let userB: string;
  const quota = { preCheck: vi.fn(), consumeAfterReply: vi.fn() };
  const streamChat = vi.fn();
  const userOf = (id: string) => ({ id, timezone: 'Asia/Shanghai', language: 'zh', isTest: false }) as unknown as User;
  const chat = () => new ChatService(ds!.getRepository(ChatMessage), { streamChat } as never, quota as never, { summarizeChanges: async () => new Map() } as never, testAnalytics(), bridge);

  beforeAll(async () => {
    ctx = await createPluginsApp(ds!);
    bridge = ctx.moduleRef.get(PluginChatBridge);
  });
  afterAll(async () => { await ctx?.app.close(); });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
    quota.preCheck.mockReset();
    quota.consumeAfterReply.mockReset();
    streamChat.mockReset().mockImplementation(async function* () {
      yield `data: ${JSON.stringify({ type: 'text', content: '记好了' })}\n\n`;
      yield `data: ${JSON.stringify({ type: 'done', outputTokens: 3 })}\n\n`;
    });
  });
  afterEach(() => { vi.useRealTimers(); });

  const say = async (content: string, pluginId: string, user = userA) => {
    for await (const _ of chat().handleMessage(userOf(user), content, 1, { type: 'plugin', pluginId })) void _;
  };
  const seen = async (user = userA) => (await chat().getHistory(user, '', 20)).map(m => [m.role, m.content]);

  it('Scenario 只回一个数；Scenario 换一台设备也看得到：聊天记录里依次是问的那句、用户的话和回复', async () => {
    const id = await insertRecipe(ds!, userA, WEIGHT, { install: true });
    await say('62.4', id);
    expect(await seen()).toEqual([[2, '今天体重多少？'], [1, '62.4'], [2, '记好了']]);
    // 问的那句不算扣点的消息，也不是问候；扣点只按回复扣一次
    const [question] = await chat().getHistory(userA, '', 20);
    expect(question).toMatchObject({ countedInQuota: false, isProactiveGreeting: false, pluginCards: null });
    expect(quota.consumeAfterReply).toHaveBeenCalledTimes(1);
    // 模型看到的历史里有问的那句，这一轮的说明里有是哪个插件、用哪个工具
    const [, message, history, , , context] = streamChat.mock.calls[0];
    expect(message).toBe('62.4');
    expect(history).toEqual([{ role: 'assistant', content: '今天体重多少？' }]);
    expect(context).toMatchObject({ kind: 'plugin-question', name: '体重记录', text: '今天体重多少？' });
    expect(context.tools).toEqual([`plugin_${id.replace('-', '_')}__add_record`, `plugin_${id.replace('-', '_')}__show_recent`]);
  });

  it('Scenario 插件已经删了：不存在的、别人的、没装的、没设提醒的，都当普通消息，不多出问的那句', async () => {
    const others = await insertRecipe(ds!, userB, WEIGHT, { install: true });
    const notInstalled = await insertRecipe(ds!, userA, WEIGHT);
    const noReminder = await insertRecipe(ds!, userA, NO_REMIND, { install: true });
    for (const id of ['u-gone0000', others, notInstalled, noReminder, 'ai-news']) {
      streamChat.mockClear();
      await say('62.4', id);
      expect(streamChat.mock.calls[0][5], id).toBeUndefined();
    }
    expect((await seen()).filter(([role]) => role === 2).every(([, content]) => content === '记好了')).toBe(true);
    expect(await seen(userB)).toEqual([]);
  });

  it('余额不够：一条都不存', async () => {
    const id = await insertRecipe(ds!, userA, WEIGHT, { install: true });
    quota.preCheck.mockRejectedValue(new Error('402'));
    await expect(say('62.4', id)).rejects.toThrow('402');
    expect(await seen()).toEqual([]);
    expect(streamChat).not.toHaveBeenCalled();
  });

  it('是哪天几点问的，按用户的时区算；过了零点才答的，是前一天那次', async () => {
    const id = await insertRecipe(ds!, userA, { ...WEIGHT, remind: { ...WEIGHT.remind!, times: ['23:30'] } }, { install: true });
    const at = async (iso: string) => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
      const { day, time, today } = (await bridge.questionOf(userOf(userA), id))!;
      return [day, time, today];
    };
    expect(await at('2026-12-27T15:40:00Z')).toEqual(['2026-12-27', '23:30', '2026-12-27']); // 上海 23:40
    expect(await at('2026-12-27T16:10:00Z')).toEqual(['2026-12-27', '23:30', '2026-12-28']); // 上海次日 0:10
  });

  it('零点响的、手机的钟快几分钟：算出来是明天，按今天算，因为明天还不能记', async () => {
    const id = await insertRecipe(ds!, userA, { ...WEIGHT, remind: { ...WEIGHT.remind!, times: ['00:00'] } }, { install: true });
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T15:58:00Z') }); // 上海 23:58
    expect(await bridge.questionOf(userOf(userA), id)).toMatchObject({ day: '2026-12-27', time: '00:00', today: '2026-12-27' });
  });

  it('Scenario 用提醒写周报：给的是"让 AI 写"那个工具，不是记一条的', async () => {
    const report: RecipePackage = {
      ...NO_REMIND, name: '周报助手', record: undefined, page: undefined,
      abilities: [{ action: 'ask_model', when: '用户要写周报时', prompt: '写成三段' }],
      remind: { times: ['17:00'], days: [5], text: '这周干了什么？' },
    };
    const id = await insertRecipe(ds!, userA, report, { install: true });
    await say('改了登录页，修了两个 bug', id);
    expect(streamChat.mock.calls[0][5]).toMatchObject({
      name: '周报助手', text: '这周干了什么？', saves: false, tools: [`plugin_${id.replace('-', '_')}__ask_model`],
    });
  });

  it('只提醒的插件：没有工具可用', async () => {
    const walk = { ...NO_REMIND, name: '起来走走', record: undefined, abilities: [], page: undefined, remind: { times: ['10:00'], days: EVERY_DAY, text: '起来走走' } };
    const id = await insertRecipe(ds!, userA, walk, { install: true });
    expect(await bridge.questionOf(userOf(userA), id)).toMatchObject({ name: '起来走走', text: '起来走走', tools: [] });
  });

  it('有练习计划的：看计划不算能用来回答的工具，不记东西的回一句"练完了"和只提醒的一样', async () => {
    const remind = { times: ['19:30'], days: EVERY_DAY, text: '该练俯卧撑了' };
    const planOnly = await insertRecipe(ds!, userA, { ...PUSHUPS, remind }, { install: true });
    expect(await bridge.questionOf(userOf(userA), planOnly)).toMatchObject({ text: '该练俯卧撑了', tools: [], saves: false });
    const saves = await insertRecipe(ds!, userA, { ...PUSHUPS, remind, record: WEIGHT.record, abilities: [WEIGHT.abilities[0]] }, { install: true });
    expect(await bridge.questionOf(userOf(userA), saves)).toMatchObject({ tools: [`plugin_${saves.replace('-', '_')}__add_record`], saves: true });
  });
});
