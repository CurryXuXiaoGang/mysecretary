import type { EventName } from './events';
import type { UsageTracker } from './tracker';

// 各处记使用统计都从这里走。tracker 只在生产构建有（见 setup.ts），没有时什么都不做
export const usage: { tracker?: UsageTracker } = {};

export const record = (name: EventName, props?: Record<string, unknown>) => usage.tracker?.record(name, props);

// 业务请求都带上：后端记的事件据此归到同一个会话。开发构建只带 X-Usage: off，后端什么都不记
export const usageHeaders = (): Record<string, string> => usage.tracker?.headers ?? { 'X-Usage': 'off' };
