// 插件接口的类型。字段名与 backend/src/plugins/plugins.dto.ts、plugin-output.ts 一致
export type Connection = 'none' | 'connected' | 'needs_reauth';
export type PluginSummary = {
  id: string; name: string; icon: { glyph: string; color: string }; intro: string; needsAccount: boolean;
  hasDailyCard: boolean; installed: boolean; serviceName: string | null; connection: Connection | null;
  unavailable?: boolean; // 移出名单了，只能断开、卸载、删除
  kind: 'plugin' | 'plan' | 'recipe'; mine: boolean; needsFix: boolean; hasPlan: boolean;
  reminder?: { times: string[]; days: number[]; text: string; schedule: string } | null; // 到点提醒：几点（HH:MM）、周几（1 是周一）、说什么
  authorName?: string | null; // 市场插件带作者名
};
// planStart：想开始练时对秘书说的话，没有的是 null；旧后端不给
// market：m- 编号的插件带市场状态
export type PluginDetail = PluginSummary & {
  description: string; dataLocation: string; willDo: string[]; cannotDo: string[]; planStart?: string | null;
  keyGuide?: KeyGuide | null;
  market?: { authorName: string; state: 'listed' | 'delisted' | 'blocked'; reason: string | null };
  appConnect?: AppConnect | null;
};

// 在用户自己的飞书里建应用来连接。字都由服务端按请求语言给；null（或旧后端没给）走原来的跳转授权
export type AppConnect = {
  notes: string[]; buttonLabel: string; disconnectNote: string;
  uninstallNote: string | null; // 有值时在卸载确认框里另起一段
  flow: Flow | null; // 进行中或刚失败的连接
};
export type Flow = {
  state: 'waiting' | 'failed' | 'connected';
  step: 1 | 2; totalSteps: 1 | 2;
  title: string; text: string; notice: string | null;
  link: string | null; openLabel: string; checkLabel: string; scanHint: string; expiresText: string | null;
  retryLabel: string | null; // 只有 failed 有
  reason: null | 'expired' | 'denied' | 'blocked' | 'approval' | 'lark' | 'scope' | 'unreachable' | 'setup';
  pollAfterMs: number | null; // 非 null：页面开着就过这么久查一次
};

// 填密钥连接的插件：去哪拿、怎么拿、这串东西叫什么；走授权跳转的是 null
export type KeyGuide = { url: string; steps: string[]; label: string };

// 市场列表
export type MarketItem = PluginSummary & { authorName: string };
export type MarketList = { items: MarketItem[]; canReview: boolean; pending: number; reports: number };

// 作者的上架状态（GET /plugins/market/mine/:pluginId）
export type MineMarketStatus = {
  id: string | null;
  state: 'none' | 'listed' | 'delisted' | 'blocked';
  pending: boolean;
  rejectReason: string | null;
  blockReason: string | null;
  authorName: string | null;
};

export type PluginAction = { id: string; payload?: Record<string, unknown> };
export type PluginCardItem = {
  title?: string; body?: string; meta?: string; tags?: string[]; link?: { url: string; label?: string };
  action?: PluginAction; copy_text?: string; clamp?: boolean; copyable?: boolean;
};
// 图：数、文字和刻度都是服务端算好的。points 只有有数的日子，格子（month）里 1 是做了、0 是没做
export type ChartBlock = {
  type: 'chart'; kind: 'line' | 'bar' | 'month'; title?: string; value: string; suffix?: string; unit?: string; note?: string;
  from: string; to: string; ticks?: number[]; points: { day: string; value: number }[];
};
export type PluginBlock =
  | { type: 'section'; title: string }
  | { type: 'text'; text: string; copyable?: boolean }
  | { type: 'card_list'; items: PluginCardItem[] }
  | { type: 'buttons'; buttons: { label: string; style: 'primary' | 'secondary'; action: PluginAction }[] }
  | { type: 'search'; placeholder: string; value?: string; action: PluginAction }
  | { type: 'input'; placeholder: string; multiline: boolean; submitLabel: string; action: PluginAction }
  | { type: 'empty'; title: string; body?: string }
  | { type: 'notice'; tone: 'info' | 'warning'; text: string; copyable?: boolean }
  | ChartBlock;
export type PluginPageSpec = { title: string; blocks: PluginBlock[] };
export type PluginCardRecord = { pluginId: string; pluginName: string; card: { title?: string; blocks: PluginBlock[] } };
