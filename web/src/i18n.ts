import { useSyncExternalStore } from 'react';

const zh = {
  appName: '我的秘书', tagline: '用自然语言管理你的任务与日程', email: '邮箱', password: '密码', newPassword: '新密码',
  nickname: '昵称', code: '邮箱验证码', getCode: '获取验证码', resendIn: '{seconds}s 后重发',
  codeSent: '验证码已发送，请查收邮件（可能在垃圾邮件里）', login: '登录', logout: '退出', goRegister: '注册新账号',
  forgot: '忘记密码？', registerTitle: '注册账号', registerSubmit: '注册并登录', forgotTitle: '重置密码',
  forgotDone: '密码已重置，请用新密码登录', agreePrefix: '我已阅读并同意', terms: '《用户协议》', privacy: '《隐私政策》',
  agreeFirst: '请先勾选同意《用户协议》和《隐私政策》', badEmail: '请输入正确的邮箱地址', needPassword: '请输入密码',
  needCode: '请输入邮箱收到的 6 位验证码', needNickname: '请输入昵称', longNickname: '昵称最多 20 个字符',
  shortPassword: '密码至少需要 8 位', longPassword: '密码最多 64 位', weakPassword: '密码需要同时包含字母和数字',
  errorGeneric: '操作失败，请稍后重试', errorNetwork: '网络连接失败，请检查网络后重试', errorThrottled: '操作太频繁，请稍后再试',
  errorValidation: '请检查输入内容是否完整、格式是否正确', retry: '重试', loading: '加载中…',
  reconfirmTitle: '协议更新', reconfirmBody: '我们更新了用户协议和隐私政策，请重新阅读并确认。', reconfirmSubmit: '确认并继续',
  idle: '随时为您服务', thinking: '正在思考…', inputHint: '有什么想安排的…', hintDay: '跟秘书说说这一天…',
  hintTask: '跟秘书说说这条任务…', send: '发送', tooLong: '内容太长，请精简或分成几条说', noCreditsHint: '点数不足，请先充值',
  noCreditsBanner: '点数不足，请在手机 App 里充值', smartGreeting: '智能问候',
  greetEvening: '好的，今天的安排都完成得怎么样了？我来帮你总结一下，也可以看看明天有什么需要提前准备的。',
  greetEmpty: '早上好！今天暂时还没有安排，想做点什么？告诉我，我来帮你规划。',
  greetProgress: '现在进行到哪里了？有需要调整今天安排的吗？',
  greetMorning: '早上好！今天有以下安排：\n{titles}{more}\n\n有什么需要调整的吗？', greetAt: '（{time}）', greetTotal: '…共{count}项',
  tabChat: '聊天', tabCalendar: '日历', today: '今天', progress: '{done} / {total} 项已完成', empty: '暂无安排',
  emptyHint: '通过聊天添加任务', about: '约{minutes}分钟', remove: '删除', checkDone: '「{title}」已完成，点击取消',
  checkUndo: '标记「{title}」为已完成', detailTitle: '任务详情', notFound: '任务不存在', ancestors: '来源链路',
  done: '已完成', cancelled: '已取消', notStarted: '未开始', inProgress: '进行中', unconfirmed: '未确认',
  prevMonth: '上个月', nextMonth: '下个月', levelYear: '年', levelMonth: '月', levelWeek: '周',
  back: '返回', and: '和', termsTitle: '用户协议', privacyTitle: '隐私政策',
};
export type Key = keyof typeof zh;
export type Lang = 'zh' | 'en';

const en: Record<Key, string> = {
  appName: 'mysecretary', tagline: 'Manage your tasks and schedule in plain language', email: 'Email', password: 'Password',
  newPassword: 'New password', nickname: 'Nickname', code: 'Email code', getCode: 'Get code', resendIn: 'Resend in {seconds}s',
  codeSent: 'Code sent. Check your email (it may be in spam).', login: 'Log in', logout: 'Log out', goRegister: 'Create an account',
  forgot: 'Forgot password?', registerTitle: 'Create account', registerSubmit: 'Sign up and log in', forgotTitle: 'Reset password',
  forgotDone: 'Password reset. Log in with your new password.', agreePrefix: 'I have read and agree to the ', terms: 'Terms of Service',
  privacy: 'Privacy Policy', agreeFirst: 'Please agree to the Terms of Service and Privacy Policy first',
  badEmail: 'Enter a valid email address', needPassword: 'Enter your password', needCode: 'Enter the 6-digit code from your email',
  needNickname: 'Enter a nickname', longNickname: 'Nickname can be at most 20 characters',
  shortPassword: 'Password must be at least 8 characters', longPassword: 'Password can be at most 64 characters',
  weakPassword: 'Password needs both letters and numbers', errorGeneric: 'Something went wrong. Please try again later.',
  errorNetwork: 'Network connection failed. Check your connection and try again.', errorThrottled: 'Too many attempts. Please try again later.',
  errorValidation: 'Please check that everything is filled in correctly.', retry: 'Retry', loading: 'Loading…',
  reconfirmTitle: 'Terms updated', reconfirmBody: "We've updated our Terms of Service and Privacy Policy. Please review and confirm.",
  reconfirmSubmit: 'Confirm and continue', idle: 'Here whenever you need me', thinking: 'Thinking…', inputHint: 'What would you like to plan…',
  hintDay: 'Tell your secretary about this day…', hintTask: 'Tell your secretary about this task…', send: 'Send',
  tooLong: "That's too long. Shorten it or split it into a few messages.", noCreditsHint: 'Not enough points. Top up first.',
  noCreditsBanner: 'Out of points. Top up in the mobile app.', smartGreeting: 'Smart greeting',
  greetEvening: 'How did today go? I can sum it up for you, and we can check what to prepare for tomorrow.',
  greetEmpty: "Good morning! Nothing planned for today yet. Tell me what you'd like to do and I'll plan it.",
  greetProgress: "How's it going? Anything to adjust in today's plan?",
  greetMorning: "Good morning! Here's your plan for today:\n{titles}{more}\n\nAnything to adjust?", greetAt: ' ({time})',
  greetTotal: '…{count} in total', tabChat: 'Chat', tabCalendar: 'Calendar', today: 'Today', progress: '{done} / {total} done',
  empty: 'Nothing planned', emptyHint: 'Add tasks by chatting', about: '~{minutes} min', remove: 'Delete',
  checkDone: '"{title}" is done. Tap to undo.', checkUndo: 'Mark "{title}" as done', detailTitle: 'Task detail', notFound: 'Task not found',
  ancestors: 'From', done: 'Done', cancelled: 'Cancelled', notStarted: 'Not started', inProgress: 'In progress',
  unconfirmed: 'Unconfirmed', back: 'Back', prevMonth: 'Previous month', nextMonth: 'Next month', levelYear: 'Year',
  levelMonth: 'Month', levelWeek: 'Week',
  and: ' and ', termsTitle: 'Terms of Service', privacyTitle: 'Privacy Policy',
};

const dict = { zh, en };
const listeners = new Set<() => void>();
const stored = () => localStorage.getItem('lang') as Lang | null;
let current: Lang = stored() ?? (navigator.language.startsWith('zh') ? 'zh' : 'en');
document.documentElement.lang = current;

export const getLang = () => current;
export const hasExplicitLang = () => stored() !== null;
export function setLang(lang: Lang, explicit: boolean) {
  current = lang;
  if (explicit) localStorage.setItem('lang', lang);
  document.documentElement.lang = lang;
  listeners.forEach((f) => f());
}
export const useLang = () =>
  useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, getLang);
export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return dict[current][key].replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''));
}
