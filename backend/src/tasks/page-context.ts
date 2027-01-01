// 聊天请求附带的「用户此刻正在看什么」，以及服务端查库后交给提示词的结构化结果

export const PAGE_CONTEXT_MAX_TASKS = 50;
export const PAGE_CONTEXT_MAX_DESCRIPTION = 500;

export interface PageContextRequest {
  type: 'calendar' | 'task';
  date?: string;
  taskId?: string;
}

export interface PageContextTaskBrief {
  id: string;
  title: string;
  startTime: string | null;
  endTime: string | null;
  estimatedDurationMin: number | null;
  status: number;
}

export interface PageContextTaskDetail extends PageContextTaskBrief {
  level: number;
  periodStart: string;
  periodEnd: string;
  description: string | null;
  descriptionTruncated: boolean;
  goalTitle?: string | null;
  autoSplit?: boolean | null;
}

export type ResolvedPageContext =
  | { kind: 'calendar'; date: string; tasks: PageContextTaskBrief[]; omitted: number }
  | { kind: 'task'; task: PageContextTaskDetail; ancestors: Array<{ level: number; title: string }> }
  | { kind: 'task-missing' };
