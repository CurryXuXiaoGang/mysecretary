import manifest from './events.json';

export interface FieldDef {
  type: 'enum' | 'bool' | 'int' | 'page' | 'plugin';
  /** 只有 enum 有 */
  values?: readonly string[];
  /** 只有 int 有；不写是 0 */
  min?: number;
  /** 客户端可以不带 */
  optional?: boolean;
}

export interface EventDef {
  by: 'client' | 'server';
  platforms: readonly ('app' | 'web')[];
  fields: Readonly<Record<string, FieldDef>>;
}

export type EventName = keyof typeof manifest.events;
export type EventProps = Record<string, string | number | boolean>;

/** 唯一的事件清单（events.json） */
export const EVENTS = manifest.events as unknown as Readonly<Record<EventName, EventDef>>;
export const OFFICIAL_PLUGINS: readonly string[] = manifest.plugins;
/** App 和网页的全部路由模板；页面字段只存这里面的 */
export const PAGES: readonly string[] = manifest.pages;

const MAX_INT = 1e9;
// 自建插件编号 u- 开头、市场插件 m- 开头（见 plugins/plugin-registry.ts、plugins/market），都记成 custom
const CUSTOM_PLUGIN_RE = /^[um]-[a-z0-9-]+$/;

// 编译目标旧，没有 Object.hasOwn
const hasOwn = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

export function isEventName(name: unknown): name is EventName {
  return typeof name === 'string' && hasOwn(EVENTS, name);
}

// 页面模板里没有数字，带数字的段是编号；自建插件的编号不一定带数字，单独认
function pageOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const page = value.split('/').map((s) => (/\d/.test(s) || CUSTOM_PLUGIN_RE.test(s) ? ':id' : s)).join('/');
  return PAGES.includes(page) ? page : undefined;
}

function pluginOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (value === 'custom' || CUSTOM_PLUGIN_RE.test(value)) return 'custom';
  return OFFICIAL_PLUGINS.includes(value) ? value : undefined;
}

function valueOf(def: FieldDef, value: unknown): string | number | boolean | undefined {
  switch (def.type) {
    case 'enum': return def.values.includes(value as string) ? (value as string) : undefined;
    case 'bool': return typeof value === 'boolean' ? value : undefined;
    case 'int': return Number.isInteger(value) && (value as number) >= (def.min ?? 0) && (value as number) <= MAX_INT ? (value as number) : undefined;
    case 'page': return pageOf(value);
    case 'plugin': return pluginOf(value);
  }
}

/** 只留清单里有、值也合规的字段；dropped 是丢掉的字段名（可能是外来的字，别写进日志） */
export function cleanProps(name: EventName, raw: Record<string, unknown>): { props: EventProps; dropped: string[] } {
  const { fields } = EVENTS[name];
  const props: EventProps = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    const clean = hasOwn(fields, key) ? valueOf(fields[key], value) : undefined;
    if (clean === undefined) dropped.push(key);
    else props[key] = clean;
  }
  return { props, dropped };
}

/** 模型调用的工具名 → tool_used.tool 的取值：自建插件的工具名里有插件编号，换成 custom，同一种本事的序号也去掉 */
export function usageToolName(toolName: string): string {
  const custom = /^plugin_[um]_[a-z0-9_]+?__([a-z_]+?)(_\d+)?$/.exec(toolName);
  return custom ? `plugin_custom__${custom[1]}` : toolName;
}
