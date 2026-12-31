import { Language } from '../../i18n/language';
import type { ChatPageContext } from '../chat-context';

export interface PromptContext {
  date: string;
  time: string;
  sleepStart: string;
  sleepEnd: string;
  workStart: string;
  workEnd: string;
  habit: string | null;
  assistantName: string; // 已解析成生效的名字、已去掉控制字符
  userName?: string | null; // 用户的昵称；还没有昵称时为空
  searchEnabled?: boolean;
  // 用户此刻正在看的日期、任务或者哪个月的复盘（日历页、任务详情页、复盘页的聊天框带来的），或者正在回答的插件提问；没有时提示词与不带这个功能时逐字相同
  pageContext?: ChatPageContext;
  // 已安装插件段（见 PluginChatBridge.promptSection），没有装插件时为空串
  pluginSection?: string;
}

// 中文沿用改动前的写法（黄金文件保证逐字不变）；英文固定 24 小时制，和提示词里的 HH:MM 一致
export function formatNow(now: Date, timezone: string, language: Language): { date: string; time: string } {
  const dateOptions: Intl.DateTimeFormatOptions = { timeZone: timezone, year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' };
  if (language === 'en') {
    return {
      date: now.toLocaleDateString('en-US', dateOptions),
      time: now.toLocaleTimeString('en-US', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    };
  }
  return {
    date: now.toLocaleDateString('zh-CN', dateOptions),
    time: now.toLocaleTimeString('zh-CN', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }),
  };
}
