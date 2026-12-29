import { PluginCardRecord } from './plugins/types';

export type User = {
  id: string; nickname: string | null; assistantName: string; timezone: string; language: 'zh' | 'en';
  morningGreetingTime: string; nightSummaryTime: string; sleepStartTime: string; sleepEndTime: string;
  workStartTime: string; workEndTime: string; assistantAvatar: string | null; userAvatar: string | null;
  isTestAccount: boolean; canUseTestAccount: boolean;
  usageStats: boolean; // 使用数据统计开关
  needsOnboarding: boolean;
};
// PATCH /users/me/settings 能改的字段
export type Settings = Partial<Pick<User, 'nickname' | 'assistantName' | 'language' | 'assistantAvatar' | 'userAvatar'
  | 'morningGreetingTime' | 'nightSummaryTime' | 'sleepStartTime' | 'sleepEndTime' | 'workStartTime' | 'workEndTime' | 'usageStats'>>
  & { onboardingCompleted?: boolean };
export type Task = {
  id: string; level: number; title: string; description: string | null; periodStart: string; periodEnd: string;
  startTime: string | null; endTime: string | null; estimatedDurationMin: number | null; status: number; updatedAt?: string;
};
export type Message = {
  id: string; role: 1 | 2; content: string; createdAt: string; isProactiveGreeting?: boolean; pluginCards?: PluginCardRecord[] | null;
  isDailyCard?: boolean; // 每日卡片：只在本页的列表里，不进聊天记录
};
export type Context = { type: 'calendar'; date: string } | { type: 'task'; taskId: string };
