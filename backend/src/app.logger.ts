import { ConsoleLogger } from '@nestjs/common';

// 云端设置 LOG_FORMAT=json：每条日志是单行 JSON，堆栈在 stack 字段里，日志订阅才能把一次错误当作一条事件处理。
// 不设置时返回 undefined，沿用 Nest 默认的彩色文本日志（本地开发）。
export function createAppLogger(env: NodeJS.ProcessEnv = process.env): ConsoleLogger | undefined {
  return env.LOG_FORMAT === 'json' ? new ConsoleLogger({ json: true }) : undefined;
}
