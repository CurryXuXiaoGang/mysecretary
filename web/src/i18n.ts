import { useSyncExternalStore } from 'react';
import { builderEn, builderZh } from './builder/texts';

const zh = {
  appName: '我的秘书',
  nickname: '昵称',
  logout: '退出',

  longNickname: '昵称最多 20 个字符',
  errorGeneric: '操作失败，请稍后重试', errorNetwork: '网络连接失败，请检查网络后重试', errorThrottled: '操作太频繁，请稍后再试',
  errorValidation: '请检查输入内容是否完整、格式是否正确', retry: '重试', loading: '加载中…',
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
  back: '返回', siteHome: 'curryxu.com 主页', termsTitle: '用户协议', privacyTitle: '隐私政策',
  settingsTitle: '设置', defaultNickname: '用户', balance: '{balance} 点', topUpInApp: '充值请用手机 App',
  assistantAvatar: '秘书头像', assistantName: '秘书名字', changeNickname: '修改昵称', changeMyAvatar: '更换我的头像',
  pickMyAvatar: '选择我的头像', pickAssistantAvatar: '选择秘书头像', cancel: '取消', confirm: '确认', save: '保存', clear: '清除',
  close: '关闭', nameEnter: '请输入名字', nameTooLong: '名字最多 20 个字符', nameBadChars: '名字不能包含换行',
  saveFailed: '保存失败，请稍后重试', habit: '助手记住的习惯',
  habitEmpty: '助手还没有记住你的习惯。聊天时告诉它你的偏好，它会自己记下来。',
  habitClearHint: '清除后助手不再带着这些内容，之后聊天时还会重新记下新的习惯。', habitConfirm: '确认清除这些内容吗？',
  habitCleared: '已清除助手记住的习惯', habitClearFailed: '清除失败，请稍后重试',
  morningTime: '晨间问候', nightTime: '晚间总结', sleepStart: '睡眠开始', sleepEnd: '睡眠结束', workStart: '工作开始',
  workEnd: '工作结束', language: '语言', usageStats: '使用数据统计', usageStatsHint: '记录用了哪些功能，不记内容', logoutRow: '退出登录', logoutConfirm: '确认退出吗？退出后需重新登录',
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
  pluginsTitle: '插件', pluginsEmpty: '还没有安装插件', pluginsInstalled: '已安装', pluginsNotInstalled: '还没安装', pluginManage: '管理',
  pluginKindPlan: '方案', pluginTagMine: '我建的', pluginTagNeedsFix: '需要修改', pluginNeedsAccount: '需要连接账号',
  pluginStatusConnected: '已连接', pluginStatusNotConnected: '未连接', pluginStatusNeedsReauth: '需要重新连接',
  pluginNotFound: '插件不存在', pluginDataLocation: '数据存在哪', pluginWillDo: '它会', pluginCannotDo: '它碰不到',
  pluginInstall: '安装', pluginOpen: '打开', pluginUninstall: '卸载', pluginUninstallTitle: '卸载 {name}',
  pluginUninstallConfirm: '卸载后，这个插件为你保存的数据会被删除',
  pluginUninstallConfirmPlan: '卸载后不会删除已经排好的任务，之后按普通目标继续排',
  pluginConnect: '同意并连接{service}', pluginConnected: '已连接{service}', pluginNeedsReauthWarning: '授权已失效，需要重新连接{service}',
  pluginDisconnect: '断开连接',
  pluginDisconnectConfirm: '断开后秘书不能再读写你在{service}里的内容，已经存进去的不会被删除。要彻底取消授权，请到{service}里操作。',
  pluginDeleteConfirm: '删除后，这个插件和它记下的内容都会删除',
  pluginNeedsFixHint: '这个插件的内容读不出来，可以删除它', linkOpenFailed: '打不开这个链接',
  viewOriginal: '查看原文', search: '搜索', pluginDailyCardLabel: '每日卡片', pluginOpenPlugin: '打开插件',
  connectDenied: '你在{service}里取消了授权', connectUnavailable: '{service}暂时连不上，请稍后再试',
  connectSetupFailed: '在{service}里准备笔记表失败，请稍后重试', connectExpired: '链接已失效，请重新连接',
  // 下面的键和手机 frontend/lib/l10n/ 里的同名，文字也一样
  chatTimeYesterday: '昨天 {time}', inlineChatExpand: '展开对话', inlineChatCollapse: '收起对话', settingsReviewHint: '按月看完成情况和延期', settingsEstimatedReplies: '≈ {count} 条 AI 回复', pluginsInstalledCount: '{count} 个插件',
  reviewTitle: '复盘', reviewSoFar: '到今天为止', reviewTotal: '安排 {planned} 件，打勾 {done} 件',
  reviewHintNow: '今天还没打勾的先不算。做了但忘了打勾的，去日历补上，这里会跟着变。',
  reviewHintPast: '做了但忘了打勾的，去日历补上，这里会跟着变。', reviewPeriodsTitle: '什么时候最容易做完',
  reviewMorning: '早上', reviewMorningHours: '12 点前', reviewAfternoon: '下午', reviewAfternoonHours: '12 到 18 点',
  reviewEvening: '晚上', reviewEveningHours: '18 点后', reviewUntimed: '没定时间', reviewCount: '{done} / {planned} 件',
  reviewPostponedTitle: '延期最多的', reviewPostponedLine: '原定 {date} · 延期 {count} 次',
  reviewPostponedLineDone: '原定 {date} · 延期 {count} 次 · 已打勾', reviewEmpty: '这个月没有可以复盘的任务',
  reviewEmptyHint: '过了原定日子的任务，或者打了勾的任务，才会算进来',
  voiceStatusProcessing: '正在整理…', voiceErrorBusy: '语音服务繁忙，请稍后再试或改用键盘输入', voiceErrorNoSound: '没听到声音，请再说一次',
  voiceErrorUnavailable: '语音识别暂时不可用，请改用键盘输入', voiceErrorEmpty: '没听清，请再说一次', voiceErrorLimit: '已达到 60 秒上限',
  aboutFeatureVoice: '语音交互', aboutFeatureVoiceHint: '语音输入与播报',
  pluginAskTitle: '提醒', pluginAskHint: '回一句就行', pluginAskGone: '没找到这个提醒，插件可能已经卸载或者改过了',
  ...builderZh,
  // 只有网页才有的说明
  voiceStart: '语音输入', voiceFinish: '说完了', voiceAsking: '正在打开麦克风…', voiceRecording: '正在录音 {seconds} 秒', voiceRecordingNow: '正在录音',
  voiceNotAllowed: '需要麦克风权限才能语音输入，请在浏览器里允许', voiceNoMic: '没有找到麦克风，接上后再试',
  readAloud: '朗读', readNoVoice: '这台设备没有能在本机朗读的声音',
  pluginBuilderRemindOnPhone: '到点手机上的 App 会响。保存以后，手机下次打开 App 就排上',
  remindHere: '在这台电脑上提醒我', remindHereHint: '任务开始、插件到点时弹通知。网页开着才响，手机照常响',
  remindHereBlocked: '浏览器没让弹通知，现在不会响。点地址栏左边的图标，把通知改成允许；Safari 在「设置 › 网站 › 通知」里改',
  remindHereOn: '网页开着时，这台电脑也响。', remindHereOff: '这台电脑没有打开提醒。', remindHereGo: '去设置',
  pluginBuilderOpenOnWeb: '点主页右上角的"插件"，再点"{name}"', leaveTitle: '还没保存，要离开吗？', leaveBody: '离开以后，填过的内容不会留着。', leaveStay: '留下', leaveGo: '离开',
  pluginStopsLater: '手机下次打开 App 以后才不再响', deleteExpired: '登录已失效，账户还没有注销。重新登录后再注销一次。', goToLogin: '去登录',
};
export type Key = keyof typeof zh;
export type Lang = 'zh' | 'en';

const en: Record<Key, string> = {
  appName: 'mysecretary',
  nickname: 'Nickname',
  logout: 'Log out',


  longNickname: 'Nickname can be at most 20 characters',
  errorGeneric: 'Something went wrong. Please try again later.',
  errorNetwork: 'Network connection failed. Check your connection and try again.', errorThrottled: 'Too many attempts. Please try again later.',
  errorValidation: 'Please check that everything is filled in correctly.', retry: 'Retry', loading: 'Loading…',
  idle: 'Here whenever you need me', thinking: 'Thinking…', inputHint: 'What would you like to plan…',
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
  siteHome: 'curryxu.com home page', termsTitle: 'Terms of Service', privacyTitle: 'Privacy Policy',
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
  sleepStart: 'Sleep starts', sleepEnd: 'Sleep ends', workStart: 'Work starts', workEnd: 'Work ends', language: 'Language', usageStats: 'Usage statistics', usageStatsHint: 'Records which features you use, never what you write',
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
  pluginsTitle: 'Plugins', pluginsEmpty: 'No plugins installed yet', pluginsInstalled: 'Installed', pluginsNotInstalled: 'Not installed',
  pluginManage: 'Manage', pluginKindPlan: 'Plan', pluginTagMine: 'Mine', pluginTagNeedsFix: 'Needs editing',
  pluginNeedsAccount: 'Requires connecting an account', pluginStatusConnected: 'Connected', pluginStatusNotConnected: 'Not connected',
  pluginStatusNeedsReauth: 'Reconnect required', pluginNotFound: 'Plugin not found', pluginDataLocation: 'Where your data is stored',
  pluginWillDo: 'What it does', pluginCannotDo: "What it can't access", pluginInstall: 'Install', pluginOpen: 'Open',
  pluginUninstall: 'Uninstall', pluginUninstallTitle: 'Uninstall {name}',
  pluginUninstallConfirm: 'Uninstalling deletes the data this plugin saved for you.',
  pluginUninstallConfirmPlan: "Uninstalling won't delete tasks already scheduled. The goal will keep being scheduled as a regular goal.",
  pluginConnect: 'Agree and connect {service}', pluginConnected: 'Connected to {service}',
  pluginNeedsReauthWarning: 'Authorization expired, reconnect {service}', pluginDisconnect: 'Disconnect',
  pluginDisconnectConfirm: 'After disconnecting, the assistant can no longer read or write in your {service}. Content already saved there will not be deleted. To revoke access completely, do it in {service}.',
  pluginDeleteConfirm: 'Deleting removes this plugin and everything it recorded.',
  pluginNeedsFixHint: "This plugin can't be read. You can delete it", linkOpenFailed: "Couldn't open this link",
  viewOriginal: 'View original', search: 'Search', pluginDailyCardLabel: 'Daily card', pluginOpenPlugin: 'Open plugin',
  connectDenied: 'You cancelled authorization in {service}',
  connectUnavailable: '{service} is temporarily unavailable. Please try again later',
  connectSetupFailed: "Couldn't set things up in {service}. Please try again later",
  connectExpired: 'The link has expired. Please connect again',
  chatTimeYesterday: 'Yesterday {time}', inlineChatExpand: 'Expand chat', inlineChatCollapse: 'Collapse chat', settingsReviewHint: 'What you finished and postponed each month',
  settingsEstimatedReplies: '≈ {count, plural, one{{count} AI reply} other{{count} AI replies}}',
  pluginsInstalledCount: '{count, plural, one{{count} plugin} other{{count} plugins}}',
  reviewTitle: 'Review', reviewSoFar: 'So far this month', reviewTotal: '{planned} planned, {done} checked off',
  reviewHintNow: "Tasks you haven't checked off today don't count yet. If you did something but forgot to check it off, do it in the calendar and these numbers will update.",
  reviewHintPast: 'If you did something but forgot to check it off, do it in the calendar and these numbers will update.',
  reviewPeriodsTitle: 'When you get things done', reviewMorning: 'Morning', reviewMorningHours: 'before 12:00',
  reviewAfternoon: 'Afternoon', reviewAfternoonHours: '12:00 to 18:00', reviewEvening: 'Evening', reviewEveningHours: 'after 18:00',
  reviewUntimed: 'No set time', reviewCount: '{done} / {planned}', reviewPostponedTitle: 'Postponed the most',
  reviewPostponedLine: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}}',
  reviewPostponedLineDone: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}} · checked off',
  reviewEmpty: 'Nothing to review this month', reviewEmptyHint: 'Tasks count once their day has passed or once you check them off',
  voiceStatusProcessing: 'Processing…', voiceErrorBusy: 'Voice service is busy. Try again later or use the keyboard.',
  voiceErrorNoSound: 'Nothing heard. Please try again.', voiceErrorUnavailable: 'Voice recognition is temporarily unavailable. Use the keyboard instead.',
  voiceErrorEmpty: "Couldn't catch that. Please try again.", voiceErrorLimit: '60-second limit reached',
  aboutFeatureVoice: 'Voice', aboutFeatureVoiceHint: 'Voice input and replies',
  pluginAskTitle: 'Reminder', pluginAskHint: 'Just reply here', pluginAskGone: 'This reminder is gone. The plugin may have been removed or changed.',
  ...builderEn,
  voiceStart: 'Voice input', voiceFinish: 'Finish speaking', voiceAsking: 'Turning on the microphone…', voiceRecording: 'Recording {seconds}s', voiceRecordingNow: 'Recording',
  voiceNotAllowed: 'Microphone access is required for voice input. Please allow it in your browser.', voiceNoMic: 'No microphone found. Connect one and try again.',
  readAloud: 'Read aloud', readNoVoice: 'This device has no voice that can read aloud offline',
  pluginBuilderRemindOnPhone: "The app on your phone rings at that time. After you save, it's set the next time you open the app.",
  remindHere: 'Remind me on this computer', remindHereHint: 'Shows a notification when a task starts or a plugin asks. Only while this site is open; your phone still rings',
  remindHereBlocked: "Your browser isn't allowing notifications, so nothing will show. Click the icon to the left of the address and allow notifications. In Safari, go to Settings › Websites › Notifications",
  remindHereOn: 'This computer rings too while the site is open.', remindHereOff: "Reminders aren't turned on for this computer.", remindHereGo: 'Settings',
  pluginBuilderOpenOnWeb: 'Tap "Plugins" at the top right of the home page, then "{name}"', leaveTitle: 'Leave without saving?', leaveBody: "What you've filled in won't be kept.", leaveStay: 'Stay', leaveGo: 'Leave',
  pluginStopsLater: 'Your phone stops reminding you the next time you open the app',
  deleteExpired: 'Your login has expired and your account has not been deleted. Log in again, then delete it.', goToLogin: 'Log in',
};

export const dict = { zh, en };
const listeners = new Set<() => void>();
const stored = () => localStorage.getItem('lang') as Lang | null;
let current: Lang = stored() ?? (navigator.language.startsWith('zh') ? 'zh' : 'en');
const show = () => {
  document.documentElement.lang = current;
  document.title = dict[current].appName; // 标签页的标题
};
show();

export const getLang = () => current;
export const hasExplicitLang = () => stored() !== null;
export function setLang(lang: Lang, explicit: boolean) {
  current = lang;
  if (explicit) {
    try { localStorage.setItem('lang', lang); } catch { /* 浏览器里存不下了：这一次照样生效 */ }
  }
  show();
  listeners.forEach((f) => f());
}
export const useLang = () =>
  useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, getLang);
// 英文单复数，和手机文案的写法一样：{count, plural, one{{count} time} other{{count} times}}
const PLURAL = /\{(\w+), plural, (?:one|=1)\{((?:[^{}]|\{\w+\})*)\} other\{((?:[^{}]|\{\w+\})*)\}\}/g;
export const t = (key: Key, vars?: Record<string, string | number>) => tIn(current, key, vars);
// 按指定的语言取：替用户写的句子跟插件的语言，不跟界面的
export function tIn(lang: Lang, key: Key, vars: Record<string, string | number> = {}): string {
  return dict[lang][key].replace(PLURAL, (_, name, one, other) => (vars[name] === 1 ? one : other))
    .replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''));
}
