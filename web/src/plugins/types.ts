// 插件接口的类型。字段名与 backend/src/plugins/plugins.dto.ts、plugin-output.ts 一致
export type Connection = 'none' | 'connected' | 'needs_reauth';
export type PluginSummary = {
  id: string; name: string; icon: { glyph: string; color: string }; intro: string; needsAccount: boolean;
  hasDailyCard: boolean; installed: boolean; serviceName: string | null; connection: Connection | null;
  kind: 'plugin' | 'plan' | 'recipe'; mine: boolean; needsFix: boolean;
};
export type PluginDetail = PluginSummary & { description: string; dataLocation: string; willDo: string[]; cannotDo: string[] };

export type PluginAction = { id: string; payload?: Record<string, unknown> };
export type PluginCardItem = {
  title?: string; body?: string; meta?: string; tags?: string[]; link?: { url: string; label?: string };
  action?: PluginAction; copy_text?: string;
};
export type PluginBlock =
  | { type: 'section'; title: string }
  | { type: 'text'; text: string; copyable?: boolean }
  | { type: 'card_list'; items: PluginCardItem[] }
  | { type: 'buttons'; buttons: { label: string; style: 'primary' | 'secondary'; action: PluginAction }[] }
  | { type: 'search'; placeholder: string; value?: string; action: PluginAction }
  | { type: 'input'; placeholder: string; multiline: boolean; submitLabel: string; action: PluginAction }
  | { type: 'empty'; title: string; body?: string }
  | { type: 'notice'; tone: 'info' | 'warning'; text: string };
export type PluginPageSpec = { title: string; blocks: PluginBlock[] };
export type PluginCardRecord = { pluginId: string; pluginName: string; card: { title?: string; blocks: PluginBlock[] } };
