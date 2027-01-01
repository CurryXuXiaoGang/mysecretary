import { describe, it, expect } from 'vitest';
import { getMetadataStorage } from 'class-validator';
import { readFileSync } from 'fs';
import { join } from 'path';
import { FEEDBACK_CATEGORIES } from '../feedback/feedback.constants';
import { AiNewsProvider } from '../plugins/ai-news/ai-news.provider';
import { FeishuNotesProvider } from '../plugins/feishu-notes/feishu-notes.provider';
import { youdaoNotesProvider } from '../plugins/youdao-notes/youdao.plugin';
import { yinxiangNotesProvider } from '../plugins/yinxiang-notes/yinxiang.plugin';
import { GoalPlanProvider } from '../plugins/goal-plans/goal-plan.provider';
import { GOAL_PLANS_DIR, loadGoalPlans } from '../plugins/goal-plans/plan-file';
import { toolNameFor } from '../plugins/plugin-chat.bridge';
import type { PluginProvider } from '../plugins/plugin.types';
import { recipePurposes } from '../plugins/recipes/recipe-purposes';
import { UpdateSettingsDto } from '../users/users.service';
import { cleanProps, EVENTS, OFFICIAL_PLUGINS, PAGES, usageToolName } from './event-manifest';

const values = (event: keyof typeof EVENTS, field: string) => EVENTS[event].fields[field].values;
const src = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

describe('清单本身', () => {
  const fields = Object.entries(EVENTS).flatMap(([event, d]) => Object.entries(d.fields).map(([f, def]) => ({ at: `${event}.${f}`, def })));

  it('只有五种字段类型，没有自由字符串；枚举都列出取值且不重复', () => {
    for (const { at, def } of fields) {
      expect(['enum', 'bool', 'int', 'page', 'plugin'], at).toContain(def.type);
      expect(Array.isArray(def.values), at).toBe(def.type === 'enum');
      if (def.values) expect(new Set(def.values).size, at).toBe(def.values.length);
    }
  });

  it('每个事件写明谁记、哪些端', () => {
    for (const [name, d] of Object.entries(EVENTS)) {
      expect(['client', 'server'], name).toContain(d.by);
      expect(d.platforms.length, name).toBeGreaterThan(0);
      expect(d.platforms.filter((p) => p !== 'app' && p !== 'web'), name).toEqual([]);
    }
  });
});

describe('取值和现有代码一致', () => {
  const official: PluginProvider[] = [
    new AiNewsProvider({} as never, {} as never),
    new FeishuNotesProvider({} as never, {} as never, {} as never),
    youdaoNotesProvider({} as never, [], {} as never),
    yinxiangNotesProvider({} as never, [], {} as never),
    ...loadGoalPlans(GOAL_PLANS_DIR, { warn: () => {}, error: () => {}, log: () => {} } as never).map((p) => new GoalPlanProvider(p)),
  ];

  it('官方插件编号', () => {
    expect([...OFFICIAL_PLUGINS].sort()).toEqual(official.map((p) => p.manifest.id).sort());
  });

  it('工具名：秘书自带的、官方插件的都在，自建插件的归成 custom', () => {
    // 测试账户的清空工具不在 llm.service 里写成 name: '...'，它的事件也不存
    const llm = (src('chat/llm.service.ts') + src('chat/plan-tools.ts')).replace(/\/\*[\s\S]*?\*\//g, '');
    const own = [...llm.matchAll(/^\s+name: '([a-z_]+)',$/gm)].map((m) => m[1]);
    const plugins = official.flatMap((p) => p.capabilities.map((c) => toolNameFor(p.manifest.id, c.name)));
    const custom = ['add_record', 'show_recent', 'ask_model', 'suggest_tasks', 'list_records', 'remove_records', 'view_plan', 'ask', 'do'].map((n) => `plugin_custom__${n}`);
    expect(own.length).toBeGreaterThan(5);
    expect([...values('tool_used', 'tool')].sort()).toEqual([...own, ...plugins, ...custom].sort());
  });

  it('设置字段名：和设置接口收的字段一样，只少引导完成标记和账号语言（它记成 language）', () => {
    const dto = getMetadataStorage()
      .getTargetValidationMetadatas(UpdateSettingsDto, '', false, false)
      .map((m) => m.propertyName);
    expect([...values('setting_changed', 'key')].sort()).toEqual([...new Set(dto)].filter((k) => k !== 'onboardingCompleted' && k !== 'accountLanguage').sort());
  });

  it('页面模板：正好是 App 和网页声明的全部路由', () => {
    const app = readFileSync(join(__dirname, '../../../frontend/lib/main.dart'), 'utf8');
    const web = readFileSync(join(__dirname, '../../../web/src/App.tsx'), 'utf8');
    const appRoutes = [...app.matchAll(/\bGoRoute\(\s*path: '([^']+)'/g)].map((m) => m[1]);
    const webRoutes = [...web.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]);
    // 换了写法就认不出了，个数对不上也要红
    expect(appRoutes.length).toBe([...app.matchAll(/\bGoRoute\(/g)].length);
    expect(webRoutes.length).toBe([...web.matchAll(/<Route\b/g)].length);
    expect([...PAGES].sort()).toEqual([...new Set([...appRoutes, ...webRoutes])].filter((p) => p !== '*').sort());
  });

  it('自建插件的用途、反馈种类、套餐', () => {
    const purposes = recipePurposes('zh').map((p) => p.id);
    expect(values('plugin_created', 'purpose')).toEqual(purposes);
    expect(values('plugin_builder_step', 'purpose')).toEqual(purposes);
    expect(values('feedback_submitted', 'category')).toEqual([...FEEDBACK_CATEGORIES]);
    const pricing = readFileSync(join(__dirname, '../../migrations/2026-12-02-alipay-package-pricing.sql'), 'utf8');
    const packages = [...pricing.matchAll(/^\s+\('(\w+)'/gm)].map((m) => m[1]);
    for (const e of ['order_created', 'order_paid', 'order_refunded'] as const) expect(values(e, 'package')).toEqual(packages);
  });
});

describe('usageToolName', () => {
  it.each([
    ['create_task', 'create_task'],
    ['plugin_ai_news__today', 'plugin_ai_news__today'],
    ['plugin_u_ab12cd34__add_record', 'plugin_custom__add_record'],
    ['plugin_u_ab12cd34__ask_model_2', 'plugin_custom__ask_model'],
    ['plugin_m_ab12cd34__ask_model', 'plugin_custom__ask_model'],
  ])('%s → %s', (name, expected) => {
    expect(usageToolName(name)).toBe(expected);
    expect(values('tool_used', 'tool')).toContain(expected);
  });
});

describe('cleanProps', () => {
  it('合规字段原样留下', () => {
    const props = { source: 'icon', cold: true };
    expect(cleanProps('app_open', props)).toEqual({ props, dropped: [] });
  });

  it('清单外的字段、不合规的字段丢掉，其余留下；只报字段名', () => {
    expect(cleanProps('app_open', { source: '我写的话', cold: false, title: '买菜' })).toEqual({ props: { cold: false }, dropped: ['source', 'title'] });
  });

  it.each(['planWish', 'planStages'])('新建插件走到按周练习的 %s：收下', (step) => {
    const props = { step, purpose: 'practice' };
    expect(cleanProps('plugin_builder_step', props)).toEqual({ props, dropped: [] });
  });

  it('原型上的名字不当成字段', () => {
    expect(cleanProps('app_open', JSON.parse('{"constructor":"x","__proto__":{"a":1}}')).props).toEqual({});
  });

  it.each([0, 1, 1e9])('整数 %s 收下', (n) => {
    expect(cleanProps('app_background', { duration_s: n }).props).toEqual({ duration_s: n });
  });
  it.each([-1, 1.5, 1e9 + 1, NaN, '3', null, true])('整数字段不收 %s', (n) => {
    expect(cleanProps('app_background', { duration_s: n }).props).toEqual({});
  });
  it('写了 min 的整数可以是负数：提前完成', () => {
    expect(cleanProps('task_completion_toggled', { done: true, days_from_plan: -2 }).props).toEqual({ done: true, days_from_plan: -2 });
  });
  it.each([1, 'true', null])('布尔字段不收 %s', (v) => {
    expect(cleanProps('app_open', { cold: v }).props).toEqual({});
  });

  it.each([
    ['/', '/'],
    ['/task/:id', '/task/:id'],
    ['/task/123', '/task/:id'],
    ['/plugins/u-abcdefgh/edit', '/plugins/:id/edit'],
    ['/plugins/ab12cd', '/plugins/:id'],
    ['/plugins/new', '/plugins/new'],
  ])('页面 %s 存成 %s', (page, stored) => {
    expect(cleanProps('screen_view', { screen: page }).props).toEqual({ screen: stored });
  });
  it.each(['chat', '/zhangsan-gmail-com', '/buy-milk-tomorrow', '/task/zhangsan-gmail-com', '/plugins/my-weight/edit', '/chat/', '/Chat', '/a b', '/任务', '/a?x=1', `/${'a'.repeat(61)}`, '/a\n', 3])('页面不收 %j', (page) => {
    expect(cleanProps('screen_view', { screen: page }).props).toEqual({});
  });

  it.each([
    ['ai-news', 'ai-news'],
    ['custom', 'custom'],
    ['u-ab12cd34', 'custom'],
    ['m-ab12cd34', 'custom'],
  ])('插件 %s 存成 %s', (id, stored) => {
    expect(cleanProps('plugin_installed', { plugin: id }).props).toEqual({ plugin: stored });
  });
  it.each(['我的体重', 'other', 5])('插件不收 %s', (id) => {
    expect(cleanProps('plugin_installed', { plugin: id }).props).toEqual({});
  });
});

it('外部服务和市场插件的编号、工具名也归到 custom', () => {
  for (const id of ['u-ab12', 'r-ab12', 'm-ab12']) expect(cleanProps('plugin_installed', { plugin: id }).props).toEqual({ plugin: 'custom' });
  for (const kind of ['u', 'r', 'm']) expect(usageToolName(`plugin_${kind}_ab12__add_record_2`)).toBe('plugin_custom__add_record');
  // 外部服务插件的两项能力记得下来，且不带任何用户或对方起的名字
  for (const name of ['ask', 'do']) {
    expect(cleanProps('tool_used', { tool: usageToolName(`plugin_r_ab12__${name}`), ok: true }).props).toEqual({ tool: `plugin_custom__${name}`, ok: true });
  }
});
