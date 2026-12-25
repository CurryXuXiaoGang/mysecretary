export type User = {
  id: string; nickname: string | null; assistantName: string; timezone: string; language: 'zh' | 'en';
  morningGreetingTime: string; nightSummaryTime: string;
};
export type Task = {
  id: string; level: number; title: string; description: string | null; periodStart: string; periodEnd: string;
  startTime: string | null; endTime: string | null; estimatedDurationMin: number | null; status: number;
};
export type CardBlock = { type: string; title?: string; text?: string; items?: { title?: string; body?: string; meta?: string }[] };
export type Message = {
  id: string; role: 1 | 2; content: string; createdAt: string; isProactiveGreeting?: boolean;
  pluginCards?: { pluginId: string; pluginName: string; card: { title?: string; blocks: CardBlock[] } }[] | null;
};
export type Context = { type: 'calendar'; date: string } | { type: 'task'; taskId: string };
