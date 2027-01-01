import { PluginCardRecord } from './plugins/types';

export type User = {
  id: string; nickname: string | null; assistantName: string; timezone: string; language: 'zh' | 'en';
  languageRev: number; // 账号语言的次数；0 表示账号没选过或暂时用不了
  morningGreetingTime: string; nightSummaryTime: string; sleepStartTime: string; sleepEndTime: string;
  workStartTime: string; workEndTime: string; assistantAvatar: string | null; userAvatar: string | null;
  isTestAccount: boolean; canUseTestAccount: boolean;
  usageStats: boolean; // 使用数据统计开关
  needsOnboarding: boolean;
};
// PATCH /users/me/settings 能改的字段
export type Settings = Partial<Pick<User, 'nickname' | 'assistantName' | 'assistantAvatar' | 'userAvatar'
  | 'morningGreetingTime' | 'nightSummaryTime' | 'sleepStartTime' | 'sleepEndTime' | 'workStartTime' | 'workEndTime' | 'usageStats'>>
  & { onboardingCompleted?: boolean; accountLanguage?: User['language'] }; // accountLanguage 只有用户点选才发
export type Task = {
  id: string; level: number; title: string; description: string | null; periodStart: string; periodEnd: string;
  startTime: string | null; endTime: string | null; estimatedDurationMin: number | null; status: number; updatedAt?: string;
  outcomeNote?: string | null; // 没做到的原因
  planStopped?: boolean; // 市场插件里的练习计划停用了
  parentId?: string | null;
};
export type GoalBrief = { id: string; title: string; level: number; outcome?: 'achieved' | 'missed'; };
// GET /tasks/:id 多返回的：日级任务带归属，目标带拆不拆、结果和归到它的事
export type TaskDetail = Task & {
  goals?: (GoalBrief & { from: 'split' | 'link'; locked?: boolean })[]; goalOptions?: GoalBrief[];
  split?: boolean; outcome?: string; practices?: number;
  upperGoal?: GoalBrief | null; upperOptions?: GoalBrief[]; // 目标算在哪个更大的目标里，和可以选的
  linked?: { total: number; done: number; tasks: Pick<Task, 'id' | 'title' | 'periodStart' | 'status'>[] };
};
export type Message = {
  id: string; role: 1 | 2; content: string; createdAt: string; isProactiveGreeting?: boolean; pluginCards?: PluginCardRecord[] | null;
  isDailyCard?: boolean; // 每日卡片：只在本页的列表里，不进聊天记录
  isAsked?: boolean; // 插件问的那句，下面一句是回答；还没换成服务端存的
};
export type Context = { type: 'calendar'; date: string } | { type: 'task'; taskId: string } | { type: 'plugin'; pluginId: string } | { type: 'review'; period: string };
// 插件到点在问的那句。visit 是哪一次点开的，回过没有按它记；at 是什么时候问的（ISO 时间）
export type Question = { visit: string; pluginId: string; text: string; at: string };
