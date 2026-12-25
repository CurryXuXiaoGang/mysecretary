export type User = {
  id: string; nickname: string | null; assistantName: string; timezone: string; language: 'zh' | 'en';
  morningGreetingTime: string; nightSummaryTime: string; sleepStartTime: string; sleepEndTime: string;
  workStartTime: string; workEndTime: string; assistantAvatar: string | null; userAvatar: string | null;
  isTestAccount: boolean; canUseTestAccount: boolean;
};
// PATCH /users/me/settings 能改的字段
export type Settings = Partial<Pick<User, 'nickname' | 'assistantName' | 'language' | 'assistantAvatar' | 'userAvatar'
  | 'morningGreetingTime' | 'nightSummaryTime' | 'sleepStartTime' | 'sleepEndTime' | 'workStartTime' | 'workEndTime'>>;
export type Task = {
  id: string; level: number; title: string; description: string | null; periodStart: string; periodEnd: string;
  startTime: string | null; endTime: string | null; estimatedDurationMin: number | null; status: number;
};
export type CardBlock = ChartBlock | { type: 'text' | 'notice'; text: string } | { type: 'card_list'; items: CardItem[] };
// 图：数、文字和刻度都是服务端算好的。points 只有有数的日子，格子（month）里 1 是做了、0 是没做
export type ChartBlock = {
  type: 'chart'; kind: 'line' | 'bar' | 'month'; title?: string; value: string; suffix?: string; unit?: string; note?: string;
  from: string; to: string; ticks?: number[]; points: { day: string; value: number }[];
};
// copy_text：专供复制的全文，不显示在卡片上
export type CardItem = { title?: string; body?: string; meta?: string; link?: { url: string }; copy_text?: string };
export type Message = {
  id: string; role: 1 | 2; content: string; createdAt: string; isProactiveGreeting?: boolean;
  pluginCards?: { pluginId: string; pluginName: string; card: { title?: string; blocks: CardBlock[] } }[] | null;
};
export type Context = { type: 'calendar'; date: string } | { type: 'task'; taskId: string };
