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
  checkUndo: '标记「{title}」为已完成', detailTitle: '任务详情', notFound: '任务不存在',
  done: '已完成', cancelled: '已取消', notStarted: '未开始', inProgress: '进行中', unconfirmed: '未确认',
  prevMonth: '上个月', nextMonth: '下个月', levelYear: '年', levelMonth: '月', levelWeek: '周',
  back: '返回', and: '和', termsTitle: '用户协议', privacyTitle: '隐私政策',
  settingsTitle: '设置', defaultNickname: '用户', balance: '{balance} 点', topUpInApp: '充值请用手机 App',
  assistantAvatar: '秘书头像', assistantName: '秘书名字', changeNickname: '修改昵称', changeMyAvatar: '更换我的头像',
  pickMyAvatar: '选择我的头像', pickAssistantAvatar: '选择秘书头像', cancel: '取消', confirm: '确认', save: '保存', clear: '清除',
  close: '关闭', nameEnter: '请输入名字', nameTooLong: '名字最多 20 个字符', nameBadChars: '名字不能包含换行',
  saveFailed: '保存失败，请稍后重试', habit: '助手记住的习惯',
  habitEmpty: '助手还没有记住你的习惯。聊天时告诉它你的偏好，它会自己记下来。',
  habitClearHint: '清除后助手不再带着这些内容，之后聊天时还会重新记下新的习惯。', habitConfirm: '确认清除这些内容吗？',
  habitCleared: '已清除助手记住的习惯', habitClearFailed: '清除失败，请稍后重试',
  morningTime: '晨间问候', nightTime: '晚间总结', sleepStart: '睡眠开始', sleepEnd: '睡眠结束', workStart: '工作开始',
  workEnd: '工作结束', language: '语言', logoutRow: '退出登录', logoutConfirm: '确认退出吗？退出后需重新登录',
  deleteAccount: '注销账户', deleteConfirm: '确认注销', deleteFailed: '注销失败，请稍后重试',
  deleteWarning: '注销后账户立即停用，聊天记录、任务和日历数据将被清除，此操作不可逆。充值订单和点数流水会匿名保留。确认注销吗？',
  testBannerText: '测试账户 · 每天 04:00 自动清空', testBannerSwitchBack: '切回我的账户', switchToTest: '切换到测试账户',
  switchFailed: '切换失败，请稍后重试', resetTestData: '清空测试数据', resetTestAction: '清空', resetTestDone: '测试数据已清空',
  resetTestConfirm: '测试账户里的聊天、任务和已安装的插件都会被删除，点数恢复到初始值。确认清空吗？',
  resetTestFailed: '清空失败，请稍后重试',
  greetingTitle: '设置问候时间', greetingHint: '助手会在合适的时间主动为你打招呼', scheduleTitle: '设置时间段',
  scheduleHint: '自动排期时将默认避开这两个时段（除非你明确指定）', next: '下一步', finish: '完成设置',
  notSaved: '没记', didIt: '做了', didNot: '没做',
  copy: '复制', copied: '已复制', copyFailed: '复制失败', notes: '备注',
  feedback: '意见反馈', feedbackBody: '遇到的问题或想要的功能，都可以告诉我们', feedbackHint: '请描述你遇到的问题或建议',
  category: '分类', categoryBug: '问题', categoryIdea: '建议', categoryOther: '其他', submit: '提交',
  feedbackNotice: '内容会匿名公开在 GitHub，请勿填写个人信息', feedbackSent: '已收到，感谢反馈', feedbackFailed: '提交失败，请稍后重试',
  aboutUs: '关于我们', productName: '私人秘书', productTagline: '您的智能日程管理助手',
  productBody: '私人秘书是一款以自然语言对话为核心的智能日程管理应用。您只需用日常语言告诉助手您的计划，它便会自动拆解任务、合理安排时间。\n\n无论是年度目标、项目计划还是今天的待办事项，私人秘书都能帮您从容应对。',
  featureNatural: '自然语言', featureNaturalHint: '用日常对话管理任务', featureBreakdown: 'AI 拆解', featureBreakdownHint: '自动分解复杂目标',
  contactEmail: '联系邮箱', copyright: '© 2026 我的秘书开源项目  保留所有权利',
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
  done: 'Done', cancelled: 'Cancelled', notStarted: 'Not started', inProgress: 'In progress',
  unconfirmed: 'Unconfirmed', back: 'Back', prevMonth: 'Previous month', nextMonth: 'Next month', levelYear: 'Year',
  levelMonth: 'Month', levelWeek: 'Week',
  and: ' and ', termsTitle: 'Terms of Service', privacyTitle: 'Privacy Policy',
  settingsTitle: 'Settings', defaultNickname: 'User', balance: 'Points: {balance}', topUpInApp: 'Top up in the mobile app',
  assistantAvatar: 'Assistant avatar', assistantName: 'Assistant name', changeNickname: 'Change nickname',
  changeMyAvatar: 'Change my avatar', pickMyAvatar: 'Choose your avatar', pickAssistantAvatar: "Choose the assistant's avatar",
  cancel: 'Cancel', confirm: 'Confirm', save: 'Save', clear: 'Clear', close: 'Close', nameEnter: 'Enter a name',
  nameTooLong: 'Names can be at most 20 characters', nameBadChars: "Names can't contain line breaks",
  saveFailed: "Couldn't save. Please try again later.", habit: 'Habits the assistant remembers',
  habitEmpty: "The assistant hasn't learned your habits yet. Tell it your preferences in chat and it'll remember them.",
  habitClearHint: "After clearing, the assistant won't use these preferences. It'll build a new profile as you chat.",
  habitConfirm: 'Clear these preferences?', habitCleared: 'Cleared saved preferences.',
  habitClearFailed: "Couldn't clear. Please try again later.", morningTime: 'Morning greeting', nightTime: 'Evening summary',
  sleepStart: 'Sleep starts', sleepEnd: 'Sleep ends', workStart: 'Work starts', workEnd: 'Work ends', language: 'Language',
  logoutRow: 'Log out', logoutConfirm: "Log out? You'll need to log in again.", deleteAccount: 'Delete account',
  deleteConfirm: 'Delete account', deleteFailed: "Couldn't delete the account. Please try again later.",
  deleteWarning: 'Your account will be deactivated immediately. Chat history, tasks, and calendar data will be deleted. This cannot be undone. Orders and credit history will be kept anonymously. Delete your account?',
  greetingTitle: 'Set greeting times', greetingHint: 'The assistant greets you at a good time', scheduleTitle: 'Set time blocks',
  scheduleHint: 'The assistant avoids these blocks when scheduling (unless you specify otherwise)', next: 'Next',
  finish: 'Finish setup',
  notSaved: 'Nothing saved', didIt: 'Done', didNot: 'Not done',
  copy: 'Copy', copied: 'Copied', copyFailed: "Couldn't copy", notes: 'Notes',
  feedback: 'Feedback', feedbackBody: "Tell us about any issues or features you'd like.", feedbackHint: 'Describe your issue or idea',
  category: 'Category', categoryBug: 'Problem', categoryIdea: 'Suggestion', categoryOther: 'Other', submit: 'Submit',
  feedbackNotice: 'Content will be posted anonymously on GitHub. Do not include personal information.',
  feedbackSent: 'Received, thanks for the feedback.', feedbackFailed: "Couldn't submit. Please try again later.",
  aboutUs: 'About us', productName: 'mysecretary', productTagline: 'Your smart schedule assistant',
  productBody: "mysecretary is a smart scheduling app built around natural conversation. Just tell the assistant your plans in everyday language and it breaks them into tasks and arranges your time.\n\nWhether it's a yearly goal, a project plan, or today's to-do list, mysecretary helps you stay on top of it.",
  featureNatural: 'Natural language', featureNaturalHint: 'Manage tasks by chatting', featureBreakdown: 'AI breakdown',
  featureBreakdownHint: 'Splits big goals into steps', contactEmail: 'Email',
  copyright: '© 2026 mysecretary open-source project. All rights reserved.',
  testBannerText: 'Test account · cleared daily at 04:00', testBannerSwitchBack: 'Back to my account',
  switchToTest: 'Switch to test account', switchFailed: "Couldn't switch. Please try again later.",
  resetTestData: 'Clear test data', resetTestAction: 'Clear', resetTestDone: 'Test data cleared',
  resetTestConfirm: 'Chats, tasks and installed plugins in the test account will be deleted and points restored to the starting balance. Clear now?',
  resetTestFailed: "Couldn't clear. Please try again later.",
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
