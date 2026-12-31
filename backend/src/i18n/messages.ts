import { currentLanguage } from './language-context';
import { Language } from './language';

type Entry = { zh: string; en: string };

export const MESSAGES = {
  'auth.invalidEmail': { zh: '邮箱格式不正确', en: 'Invalid email address' },
  'auth.loginFailed': { zh: '邮箱或密码错误', en: 'Incorrect email or password' },
  'auth.emailTaken': { zh: '该邮箱已注册', en: 'This email is already registered' },
  'auth.locked': {
    zh: '登录失败次数过多，账号已临时锁定，请 {minutes} 分钟后再试',
    en: 'Too many failed attempts. Your account is temporarily locked. Try again in {minutes} minutes.',
  },
  'auth.refreshExpired': { zh: 'refresh token 已过期，请重新登录', en: 'Your session has expired. Please log in again.' },
  'auth.codeInvalid': { zh: '验证码错误或已过期', en: 'The verification code is incorrect or has expired.' },
  'auth.codeTooFrequent': {
    zh: '发送太频繁，请 {seconds} 秒后再试',
    en: "You're requesting codes too fast. Try again in {seconds} seconds.",
  },
  'auth.codeTooMany': {
    zh: '该邮箱发送验证码次数过多，请稍后再试',
    en: 'Too many codes have been sent to this email. Please try again later.',
  },
  'auth.mailFailed': { zh: '邮件发送失败，请稍后重试', en: "Couldn't send the email. Please try again later." },
  'auth.passwordTooShort': { zh: '密码至少需要 {min} 位', en: 'Password must be at least {min} characters' },
  'auth.passwordTooLong': { zh: '密码最多 {max} 位', en: 'Password can be at most {max} characters' },
  'auth.passwordNeedsBoth': { zh: '密码需要同时包含字母和数字', en: 'Password needs both letters and numbers' },
  'auth.missingAuthHeader': { zh: '缺少 Authorization header', en: 'Missing Authorization header' },
  'auth.badOrigin': { zh: '请求来源不被允许', en: 'This request origin is not allowed' },
  'auth.unavailable': { zh: '登录服务暂时不可用，请稍后重试', en: 'Sign-in is temporarily unavailable. Please try again later.' },
  'auth.tokenInvalid': { zh: 'token 无效或已过期', en: 'Invalid or expired token' },
  'task.notFound': { zh: '任务不存在', en: 'Task not found' },
  'task.onlyDayCheckable': { zh: '只有日级任务可以勾选完成', en: 'Only day-level tasks can be checked off' },
  'task.cancelledNotCheckable': { zh: '已取消的任务不能勾选完成', en: "Cancelled tasks can't be checked off" },
  'task.onlyGoalMissed': { zh: '日级任务不能记成没做到，没做就保持未完成', en: "Day-level tasks can't be recorded as missed. Leave it not done." },
  'task.noteNeedsMissed': { zh: '只有没做到的目标才写原因，要同时把 status 设成 4', en: 'A reason only goes with a missed goal. Set status to 4 in the same call.' },
  'task.nothingToChange': { zh: '没有说要改什么', en: 'Nothing to change was given.' },
  'task.practicesRemoved': { zh: '一起删掉了 {count} 次还没做的练习，告诉用户', en: '{count} upcoming practice sessions were removed too. Tell the user.' },
  'task.badMonth': { zh: '月份格式不对，要写成 2026-12 这样', en: 'Invalid month. Use a format like 2026-12.' },
  'task.onlyDayDeletable': {
    zh: '只有日级任务可以在这里删除，年、月、周目标请对助手说',
    en: 'Only day-level tasks can be deleted here. For year, month or week goals, ask the assistant.',
  },
  'review.nothing': { zh: '这个月还没有可以复盘的任务和目标', en: 'There are no tasks or goals to review this month yet' },
  'review.noCredits': { zh: '点数不足，充值后再让秘书写', en: 'Not enough points. Top up to get advice' },
  'review.busy': { zh: '上一份还在写，过一会儿再来看', en: 'The last one is still being written. Check back in a moment' },
  'review.failed': {
    zh: '这次没写出来，没有扣点。稍后再试',
    en: "It couldn't be written this time and nothing was charged. Try again later",
  },
  'chat.tooLong': {
    zh: '内容太长，请精简或分成几条说',
    en: "That's too long. Shorten it or split it into a few messages.",
  },
  'chat.llmFailed': { zh: 'LLM 服务调用失败，请稍后重试', en: 'The assistant is unavailable right now. Please try again later.' },
  'chat.planningInProgress': {
    zh: '系统正在为你计算今日安排，请稍后再试',
    en: "We're working out today's schedule for you. Please try again shortly.",
  },
  'user.accountDeleted': { zh: '账户已注销，个人数据已清除', en: 'Account deleted. Your personal data has been erased.' },
  // 分不清这句话是在手机上还是网页上说的，两种都写上。手机从后台切回来不写，打开聊天页、日历页才写
  'calendar.syncNote': {
    zh: '系统日历由手机 App 写：在手机上说的，这次对话结束后自动写；在网页上说的，打开手机 App、切到「日历」看一眼，就会写进去。网页自己不会写系统日历。只写今天起 30 天内的任务；今天以前的不会写进手机日历，在日历页能看到',
    en: 'The phone app writes the system calendar: for things said on the phone, it writes automatically after this conversation; for things said on the web, open the phone app and go to its Calendar page, and they are written. The web itself never writes the system calendar. Only tasks from today through the next 30 days are written; tasks before today are not written to the phone calendar, they can be seen on the calendar page',
  },
  'testAccount.forbidden': { zh: '没有权限', en: 'Not allowed' },
  'testAccount.resetDone': { zh: '测试数据已清空，点数已恢复到初始值', en: 'Test data cleared and points restored to the starting balance' },
  'testAccount.syncCalendarNote': { zh: '测试账户不会写入系统日历，也不会发通知', en: 'The test account does not write to the system calendar or send notifications' },
  'user.nicknameSyncFailed': { zh: '昵称暂时保存不了，请稍后重试', en: "Couldn't save your nickname. Please try again later." },
  'user.languageSyncFailed': { zh: '语言暂时保存不了，请稍后重试', en: "Couldn't save your language. Please try again later." },
  'user.languageInvalid': { zh: '语言保存失败', en: "Couldn't save your language" },
  'user.nicknameWithLanguage': { zh: '昵称和语言不能同时保存', en: "Nickname and language can't be saved together" },
  'user.nameInvalid': {
    zh: '名字需要 1 到 20 个字符，不能包含换行',
    en: "Names must be 1 to 20 characters and can't contain line breaks",
  },
  'feedback.dailyLimit': {
    zh: '今天提交次数已达上限，请明天再试',
    en: "You've reached today's submission limit. Please try again tomorrow.",
  },
  'email.purpose.register': { zh: '注册「我的秘书」账号', en: 'signing up for a mysecretary account' },
  'email.purpose.reset_password': { zh: '重置「我的秘书」账号密码', en: 'resetting your mysecretary password' },
  'email.verification.subject': { zh: '【我的秘书】验证码', en: '[mysecretary] Verification code' },
  'email.verification.body': {
    zh: '您正在{purpose}，验证码是 {code}，10 分钟内有效。\n如非本人操作，请忽略这封邮件。',
    en: "You're {purpose}. Your verification code is {code}, valid for 10 minutes.\nIf this wasn't you, please ignore this email.",
  },
  'chat.searchStatus': {
    zh: '正在联网查资料（消耗 {points} 点）…',
    en: 'Searching the web (using {points} credit(s))…',
  },
  'plugin.notFound': { zh: '插件不存在', en: 'Plugin not found' },
  'plugin.notInstalled': { zh: '请先安装这个插件', en: 'Install this plugin first' },
  'plugin.unavailable': { zh: '插件暂时不可用，请稍后再试', en: 'The plugin is unavailable right now. Please try again later.' },
  'plugin.badOutput': { zh: '插件返回的内容有问题，暂时打不开', en: "The plugin sent something we can't show right now." },
  'plugin.cardNotShown': {
    zh: '一条回复最多显示 {max} 张卡片，这一张没有显示出来，用户看不到。结果里说内容已经在卡片上、不用重复的，这次不算：把这次的内容全部写进你的回复里。',
    en: "A reply shows at most {max} cards, so this one isn't shown and the user can't see it. If this result says the content is already on the card or not to repeat it, that doesn't apply this time: put the whole result in your reply.",
  },
  'plugin.payloadTooLarge': { zh: '附带数据超过 4 KB', en: 'The attached data is larger than 4 KB.' },
  'plugin.aiNews.cardTitle': { zh: '今日 AI 新闻', en: "Today's AI News" },
  'plugin.aiNews.generating': {
    zh: '正在为你挑今天的 AI 新闻，稍后打开插件查看',
    en: "Picking today's AI news for you. Open the plugin again in a moment.",
  },
  'plugin.aiNews.insufficient': { zh: '点数不足，充值后可以看今日 AI 新闻', en: "Not enough points. Top up to see today's AI news." },
  'plugin.aiNews.empty': { zh: '今天还没有新的 AI 新闻', en: 'No new AI news yet today.' },
  'plugin.aiNews.failed': { zh: '今天的 AI 新闻暂时没取到，稍后再试', en: "Couldn't get today's AI news. Please try again later." },
  'plugin.aiNews.unconfigured': { zh: '新闻来源未配置', en: "The news source isn't set up." },
  'plugin.aiNews.costHint': {
    zh: '生成一次按输出 token 扣点，通常约 1 点',
    en: 'Each generation is charged by output tokens, usually about 1 point.',
  },
  'plugin.aiNews.generateButton': { zh: '生成今日新闻', en: "Get today's news" },
  'plugin.aiNews.generatedAt': { zh: '生成于 {time}', en: 'Generated at {time}' },
  'plugin.aiNews.pageNotFound': { zh: '找不到这个页面', en: 'Page not found' },
  'plugin.connect.title': { zh: '连接{service}', en: 'Connect {service}' },
  'plugin.connect.connected': {
    zh: '已连接{service}，现在可以回到「我的秘书」App 了。',
    en: '{service} connected. You can now return to the mysecretary App.',
  },
  'plugin.connect.denied': {
    zh: '你在{service}里取消了授权',
    en: 'You cancelled authorization in {service}.',
  },
  'plugin.connect.unavailable': {
    zh: '{service}暂时连不上，请稍后再试',
    en: '{service} is temporarily unavailable. Please try again later.',
  },
  'plugin.connect.setupFailed': {
    zh: '在{service}里建笔记表失败，请稍后重试',
    en: 'Failed to set up notes in {service}. Please try again later.',
  },
  'plugin.connect.linkExpired': {
    zh: '链接已失效，请回到 App 重新连接',
    en: 'The link has expired. Please return to the App to reconnect.',
  },
  'plugin.connect.back': { zh: '返回我的秘书', en: 'Return to mysecretary' },
  'plugin.key.malformed': {
    zh: '这不像{service}的密钥：请只粘贴那一串字符，前后不要带说明文字。',
    en: "This doesn't look like a {service} key. Paste only the key itself, without any other text.",
  },
  'plugin.key.rejected': {
    zh: '密钥不对：{service}不认这串密钥。请检查有没有复制完整，或者重新生成一串。',
    en: "Wrong key: {service} doesn't accept it. Check that you copied all of it, or generate a new one.",
  },
  'plugin.key.unreachable': {
    zh: '暂时连不上{service}，没法核对密钥。密钥没有保存，请稍后再试。',
    en: "Can't reach {service} right now, so the key couldn't be checked. It was not saved. Please try again later.",
  },
  'plugin.needsConnection': {
    zh: '需要先在插件页连接{service}。这次没有办成，请如实告诉用户。',
    en: "You need to connect {service} on the plugin page first. This wasn't done — tell the user truthfully.",
  },
  'plugin.notConnected': {
    zh: '插件还没有连接，请先在插件页连接',
    en: 'Plugin not connected. Please connect it first on the plugin page.',
  },
  'plugin.feishuNotes.title': { zh: '飞书笔记', en: 'Feishu Notes' },
  'plugin.feishuNotes.inputPlaceholder': { zh: '写一条笔记', en: 'Write a note' },
  'plugin.feishuNotes.submitLabel': { zh: '记下', en: 'Save' },
  'plugin.feishuNotes.saved': { zh: '已记到飞书', en: 'Saved to Feishu' },
  'plugin.feishuNotes.emptyState': {
    zh: '还没有笔记，对秘书说「记一下……」试试',
    en: 'No notes yet. Try telling your assistant “note this…”',
  },
  'plugin.feishuNotes.notConnected': { zh: '还没有连接飞书', en: "You haven't connected Feishu yet" },
  'plugin.feishuNotes.needsReauth': {
    zh: '飞书连接已失效，请重新连接',
    en: 'Your Feishu connection has expired. Please reconnect.',
  },
  'plugin.feishuNotes.notSavedCopy': {
    zh: '这条笔记还没记下。先复制下面的文字，重新连接飞书后再粘贴进来',
    en: "This note wasn't saved. Copy the text below, reconnect Feishu, then paste it in again.",
  },
  'plugin.feishuNotes.connectButton': { zh: '连接飞书', en: 'Connect Feishu' },
  'plugin.feishuNotes.openInFeishu': { zh: '在飞书打开', en: 'Open in Feishu' },
  'plugin.feishuNotes.earlier': { zh: '更早', en: 'Earlier' },
  'plugin.feishuNotes.tableMissing': {
    zh: '笔记表找不到了，记下一条新笔记时会自动新建',
    en: 'The notes table is missing. It will be recreated next time you save a note.',
  },
  'plugin.feishuNotes.tableRebuilt': {
    zh: '原来的笔记表找不到了，已经新建了一张',
    en: 'The original notes table was missing and has been recreated.',
  },
  'plugin.feishuNotes.unavailable': {
    zh: '飞书暂时不可用，请稍后再试',
    en: 'Feishu is temporarily unavailable. Please try again later.',
  },
  'plugin.feishuNotes.savedListFailed': {
    zh: '已经记到飞书了，只是最近的笔记没取到，稍后再打开看',
    en: "Saved to Feishu. Your recent notes couldn't be loaded, so check back later.",
  },
  'plugin.feishuNotes.noSearchResults': { zh: '没有找到相关的笔记', en: 'No matching notes found.' },
  'plugin.feishuNotes.noRecentNotes': {
    zh: '最近 {days} 天没有笔记',
    en: 'No notes in the past {days} days.',
  },
  'plugin.feishuNotes.moreInPlugin': {
    zh: '还有 {count} 条，点「打开插件」看全部',
    en: '{count} more — tap “Open plugin” to see all.',
  },
  // 给用户看怎么排：秘书照着说的一句话（say.*）和下面的卡片（card.*）
  'plan.say.start': {
    zh: '从"{stage}"开始：{what}，{when}，每次 {minutes} 分钟。先排 30 天，共 {count} 次。这样排可以吗？',
    en: 'Start with "{stage}": {what}, {when}, {minutes} min each. {count} in the first 30 days. Does this work?',
  },
  'plan.say.change': {
    zh: '改成{when}，下一次是{next}。这样改可以吗？',
    en: 'Practice {when} instead. The next one is {next}. Does this work?',
  },
  'plan.say.again': {
    zh: '已经在练了，现在是第 {n} 段"{stage}"，{when}，下一次是{next}。要按现在的计划重新排一遍吗？',
    en: 'You\'re already on part {n}, "{stage}", {when}; the next one is {next}. Reschedule it with the plan as it is now?',
  },
  'plan.say.done': { zh: '排好了，第一次是{next}。', en: "You're all set. The first one is {next}." },
  'plan.say.changed': { zh: '改好了，下一次是{next}。', en: "It's changed. The next one is {next}." },
  'plan.say.firstMoved': { zh: '第一次从{from}换到{to}', en: 'The first one moved from {from} to {to}' },
  'plan.say.nextMoved': { zh: '下一次从{from}换到{to}', en: 'The next one moved from {from} to {to}' },
  'plan.say.back': { zh: '{date}那次不用改了，还是 {time}', en: 'Back to the usual time: {date}, {time}' },
  'plan.say.backMany': { zh: '有 {count} 次不用改了，还是 {time}', en: '{count} are back to the usual time, {time}' },
  // 秘书没排却说排好了、纠正以后还这样说，就不发它的话，由系统发这三句
  'plan.say.nothingYet': { zh: '这次还没有改动任何任务。', en: 'No tasks have been changed yet.' },
  'plan.say.stillWaiting': {
    zh: '这次没有改动任何任务。练习还没有照给你看过的那份排，要照它排的话再说一声"行"。',
    en: 'No tasks were changed this time. Your practice isn\'t scheduled the way you saw yet. Say "yes" to use it.',
  },
  'plan.say.already': {
    zh: '早就排好了，不用再排。这次没有改动任务。',
    en: "It was already scheduled earlier, so there's nothing to redo. No tasks were changed this time.",
  },
  'plan.when': { zh: '{days} {time}', en: '{days} at {time}' },
  'plan.next': { zh: '{date} {time}', en: '{date} at {time}' },
  'plan.today': { zh: '今天', en: 'today' },
  'plan.tonight': { zh: '今晚', en: 'tonight' },
  'plan.card.when': { zh: '{when}，每次 {minutes} 分钟', en: 'Practice {when}, {minutes} min each' },
  'plan.card.stage': { zh: '从第 {n} 段"{stage}"开始', en: 'Starts with part {n}, "{stage}"' },
  'plan.card.stageNow': { zh: '现在是第 {n} 段"{stage}"', en: 'Now on part {n}, "{stage}"' },
  'plan.card.count': { zh: '先排 30 天：{count} 次，第一次是{next}', en: 'First 30 days: {count}, starting {next}' },
  'plan.card.countChange': { zh: '接下来排好 {count} 次，下一次是{next}', en: '{count} coming up, next one {next}' },
  'plan.card.end': { zh: '一共 {weeks} 周，到 {date}', en: 'Weeks in all: {weeks}, until {date}' },
  'plan.card.endByUser': { zh: '到你定的 {date} 为止', en: 'Until {date}, as you set' },
  'plan.card.laterDays': { zh: '第 {week} 周起是{days}', en: 'From week {week}: {days}' },
  'plan.card.fewer': { zh: '这份计划每周 {times} 次，按你说的排 {count} 次', en: 'The plan asks for {times} a week; the days you gave make it {count}' },
  'plan.card.fewerLater': { zh: '第 {week} 周起计划每周 {times} 次，按你说的还是排 {count} 次', en: 'From week {week} the plan asks for {times} a week; it stays at {count}' },
  'plan.card.picked': { zh: '这份计划每周 {times} 次，从你说的里面挑了{days}', en: 'The plan asks for {times} a week. From the days you gave, practice is {days}' },
  'plan.card.moved': { zh: '{date}那次改到 {time}，那天已有安排', en: 'Moved: {date}, now at {time} because of other plans' },
  'plan.card.skipped': { zh: '{date}排不下，这次不排', en: 'Skipped: {date}, no room that day' },
  'plan.card.movedMore': { zh: '还有 {count} 次也改了时间或排不下', en: '{count} more are moved or skipped' },
  // 计划里写了什么：插件页、看计划的卡片、新建时的最后一步
  'plan.frequency': { zh: '每周 {times} 次，每次 {minutes} 分钟', en: '{times}× a week, {minutes} min' },
  'plan.practice': { zh: '{title}：{frequency}', en: '{title}: {frequency}' },
  'plan.practiceOwn': { zh: '{title}，{frequency}', en: '{title}, {frequency}' },
  'plan.goal': { zh: '练到：{text}', en: 'Goal: {text}' },
  // 照计划排的两个工具回给秘书的话
  'plan.tool.card': { zh: '怎么排的卡片已经显示在回复下面', en: 'The card with the schedule is already shown below your reply' },
  'plan.tool.next': {
    zh: '用户同意以后调用 schedule_plan；还没同意不要说排好了',
    en: "Call schedule_plan once the user agrees. Until then, don't say it's scheduled",
  },
  'plan.tool.noCard': {
    zh: '一条回复最多显示 {max} 张卡片，这一张没有显示，也没有存下。把 card 里的内容写进回复，请用户再说一次，到时再给他看',
    en: "A reply shows at most {max} cards, so this one isn't shown and wasn't saved. Put what's in card into your reply and ask the user to say it again, then show it to them again",
  },
  'plan.tool.askTime': { zh: '问用户想几点练', en: 'Ask the user what time they want to practice' },
  'plan.error.notInstalled': { zh: '用户没有装这份计划', en: "The user hasn't installed this plan" },
  'plan.error.badArgs': {
    zh: '参数写得不对：days 是 1 到 7 的整数，放在数组里；time 是 HH:MM；start_stage 是整数。改对了再调用',
    en: 'Some arguments are malformed: days is an array of whole numbers from 1 to 7, time is HH:MM, and start_stage is a whole number. Fix them and call again',
  },
  'plan.error.badStage': { zh: '这份计划一共只有 {max} 段', en: 'This plan only goes up to part {max}' },
  'plan.error.badDate': {
    zh: '开始的日子要在 {from} 到 {to} 之间；更晚的，请用户到时候再说',
    en: 'The start date must be between {from} and {to}. For a later one, ask the user to tell you when it gets closer',
  },
  'plan.error.noRoom': {
    zh: '这个时间 30 天里都排不下，请用户换个时间',
    en: "There's no room at that time on any day in the next 30 days. Ask the user for another time",
  },
  'plan.error.finished': {
    zh: '照现在的计划算已经练完了。问用户要不要从头再来，或者从第几段开始',
    en: 'Going by the plan as it is now, the practice is already finished. Ask the user whether to start over from the beginning, or which part to start from',
  },
  'plan.error.noDaysLeft': { zh: '这份计划剩下的日子里没有这几天', en: 'The days left in this plan include none of those weekdays' },
  'plan.error.waitForUser': {
    zh: '这一轮在给用户看新的排法，还没等他回话，没有改动任务。先把结果告诉他，他同意以后再调用',
    en: "You're showing the user a new schedule this turn and they haven't replied yet, so no tasks were changed. Tell them the result first, and call this after they agree",
  },
  'plan.error.previewFirst': {
    zh: '用户最近没看过怎么排，或者看过以后计划改了，没有改动任务。先用 preview_plan 给他看，他同意以后再调用',
    en: "The user hasn't seen the schedule lately, or the plan was edited after they saw it, so no tasks were changed. Show it with preview_plan first, and call this after they agree",
  },
  'plan.error.alreadyScheduled': {
    zh: '早就已经照他看过的那份排好了，不用再排，这次没有改动任务。照实告诉他已经排好了；他想改的话，先用 preview_plan 给他看',
    en: "It was already scheduled earlier, exactly as they saw it, so there's nothing to schedule again and no tasks were changed. Tell them truthfully that it's already scheduled; if they want changes, show them with preview_plan first",
  },
  'plan.error.scheduledThisTurn': {
    zh: '这份计划这一轮刚照他看过的排好，还没有改，也没有给他看新的。照实告诉他排成了什么样；要改的话，请他再说一次',
    en: "This plan was only just scheduled this turn, the way they saw it. Nothing has been changed and no new schedule was shown. Tell them truthfully how it's scheduled; if they want changes, ask them to say it again",
  },
  'plan.error.undoNextTurn': {
    zh: '练习是这一轮刚排好的，不能接着撤销，没有改动任务。要撤销的话，请用户再说一次',
    en: "The practice was only just scheduled this turn, so it can't be undone yet and nothing was changed. If the user wants to undo it, ask them to say it again",
  },
  'plan.error.scheduledByPlan': {
    zh: '这个目标正在照练习计划排，没有建任何任务。要改日子、时间，或者重新排，用 preview_plan 给用户看',
    en: 'This goal is scheduled from a practice plan, so no tasks were created. To change its days or time, or to reschedule it, show the user with preview_plan',
  },
  'plan.error.tooManySubTasks': {
    zh: '子任务不能超过 30 条',
    en: 'Sub-tasks cannot exceed 30.',
  },
  // 和支付宝签好网页收款之前，在网页上点了付款
  'billing.webTopupUnavailable': {
    zh: '网页充值还没开通，请先用安卓手机上的 App 充值',
    en: "Top-up on the web isn't available yet. Use the app on an Android phone for now.",
  },

  // ─── 自建插件：recipe.missing.* ────────────────────────────────────────────
  // recipe.* 都是给建插件的人看的，用大白话：不写内容池、提示词、记录本、插件页、模型这几个词（recipe-package.spec.ts 有检查）
  'recipe.missing.name': { zh: '还没写名字', en: 'Add a name' },
  'recipe.missing.intro': { zh: '还没写一句话简介', en: 'Add a one-line intro' },
  'recipe.missing.fields': { zh: '还没写每次记什么', en: 'Add what to save each time' },
  'recipe.missing.fieldLabel': { zh: '第 {n} 项还没写名字', en: 'Item {n} needs a name' },
  'recipe.missing.optionLabel': { zh: '第 {n} 个选项是空的', en: 'Option {n} is empty' },
  'recipe.missing.example': { zh: '还没写跟秘书说的那句话', en: "Add what you'll say to your secretary" },
  'recipe.missing.prompt': { zh: '还没写想让 AI 写什么', en: 'Add what you want AI to write' },
  'recipe.missing.pool': { zh: '还没写内容', en: 'Add at least one line' },
  'recipe.missing.pageText': { zh: '还没写点开插件看到的说明', en: 'Add the text to show when you open it' },
  'recipe.missing.remindTime': { zh: '还没选几点提醒', en: 'Pick at least one time for the reminder' },
  'recipe.missing.remindDay': { zh: '还没选哪几天提醒', en: 'Pick at least one day for the reminder' },
  'recipe.missing.remindText': { zh: '还没写到时候说什么', en: 'Add what the reminder says' },
  'recipe.missing.planWish': { zh: '还没写想练什么', en: 'Add what you want to practice' },
  // n 是第几段，m 是这一段里的第几项练习
  'recipe.missing.planStart': { zh: '还没写想开始时说的那句话', en: "Add what you'll say when you want to start" },
  'recipe.missing.planStage': { zh: '练习计划至少要有一段', en: 'The practice plan needs at least one part' },
  'recipe.missing.planStageName': { zh: '第 {n} 段还没写名字', en: 'Part {n} needs a name' },
  'recipe.missing.planOutcome': { zh: '第 {n} 段还没写练到什么程度', en: "Part {n}: add what you'll be able to do" },
  'recipe.missing.planPractice': { zh: '第 {n} 段至少要有一项练习', en: 'Part {n} needs at least one exercise' },
  'recipe.missing.planPracticeTitle': { zh: '第 {n} 段第 {m} 项还没写练什么', en: 'Part {n}, exercise {m}: add what to do' },
  // ─── 自建插件：recipe.invalid.* ────────────────────────────────────────────
  'recipe.invalid.format': { zh: '内容的格式不对，关掉这一页重新打开再试', en: 'The content is malformed. Close this page, open it again and retry' },
  'recipe.invalid.name': { zh: '名字最多 {max} 个字符', en: 'The name can be at most {max} characters' },
  'recipe.invalid.glyphZh': { zh: '图标上的字要是一个汉字', en: 'The icon must be one Chinese character' },
  'recipe.invalid.glyphEn': { zh: '图标上的字要是一到两个大写字母', en: 'The icon must be one or two capital letters' },
  'recipe.invalid.color': { zh: '颜色只能从给出的 8 种里选', en: 'Pick one of the 8 colors' },
  'recipe.invalid.intro': { zh: '一句话简介最多 {max} 个字符', en: 'The one-line intro can be at most {max} characters' },
  'recipe.invalid.fieldCount': { zh: '每次最多记 {max} 项', en: 'You can save at most {max} things each time' },
  'recipe.invalid.fieldLabel': { zh: '第 {n} 项的名字太长了，最多 {max} 个字符', en: 'The name of item {n} is too long: {max} characters at most' },
  'recipe.invalid.fieldDuplicate': { zh: '有两项都叫"{label}"', en: 'Two items are both called "{label}"' },
  'recipe.invalid.unit': { zh: '单位最多 {max} 个字符', en: 'Units can be at most {max} characters' },
  'recipe.invalid.optionCount': { zh: '选项要有 2–{max} 个', en: 'Options need 2–{max} choices' },
  'recipe.invalid.optionLabel': { zh: '第 {n} 个选项太长了，最多 {max} 个字符', en: 'Option {n} is too long: {max} characters at most' },
  'recipe.invalid.optionDuplicate': { zh: '有两个选项都叫"{label}"', en: 'Two options are both called "{label}"' },
  'recipe.invalid.abilityCount': { zh: '秘书最多做 {max} 件事', en: 'Your secretary can do at most {max} things with it' },
  'recipe.invalid.when': { zh: '"秘书什么时候用"最多 {max} 个字符', en: '"When your secretary uses it" can be at most {max} characters' },
  'recipe.invalid.example': { zh: '跟秘书说的那句话最多 {max} 个字符', en: 'What you say to your secretary can be at most {max} characters' },
  'recipe.invalid.prompt': { zh: '想让 AI 写什么最多 {max} 个字符', en: 'What you ask AI to write can be at most {max} characters' },
  'recipe.invalid.material': { zh: '给的内容最多 {max} 个字符', en: 'What you give it can be at most {max} characters' },
  'recipe.invalid.recentDays': { zh: '带上的记录天数要在 0–{max} 之间', en: 'Record days must be between 0 and {max}' },
  'recipe.invalid.needsRecord': { zh: '"{what}"要先写好每次记什么', en: '"{what}" needs to know what to save first' },
  'recipe.invalid.pool': { zh: '内容最多写 {max} 条', en: 'You can add at most {max} lines' },
  'recipe.invalid.poolItem': { zh: '第 {n} 条太长了，最多 {max} 个字符', en: 'Line {n} is too long: {max} characters at most' },
  'recipe.invalid.pagePool': {
    zh: '要在点开插件时看到写好的内容，每天那张卡片也得用写好的内容',
    en: 'To see your lines when you open it, the daily card has to use them too',
  },
  'recipe.invalid.pageText': { zh: '点开插件看到的说明最多 {max} 个字符', en: 'The text you see when you open it can be at most {max} characters' },
  'recipe.invalid.empty': {
    zh: '秘书会做的事、每天一张卡片、点开看到的内容、到点提醒、练习计划，至少要有一样',
    en: 'Add at least one: something your secretary does, a daily card, something to see when you open it, a reminder, or a practice plan',
  },
  'recipe.invalid.remindTimes': { zh: '一天最多提醒 {max} 次', en: 'You can set at most {max} reminders a day' },
  'recipe.invalid.remindText': { zh: '到时候说的话最多 {max} 个字符', en: 'What the reminder says can be at most {max} characters' },
  'recipe.invalid.planWish': { zh: '想练什么最多 {max} 个字符', en: 'What you want to practice can be at most {max} characters' },
  'recipe.invalid.planStart': { zh: '想开始时说的那句话最多 {max} 个字符', en: 'What you say to start can be at most {max} characters' },
  'recipe.invalid.planStageCount': { zh: '练习计划最多 {max} 段', en: 'The practice plan can have at most {max} parts' },
  'recipe.invalid.planTotalWeeks': { zh: '练习计划一共最多 {max} 周', en: 'The practice plan can be at most {max} weeks in total' },
  'recipe.invalid.planStageName': { zh: '第 {n} 段的名字太长了，最多 {max} 个字符', en: 'The name of part {n} is too long: {max} characters at most' },
  'recipe.invalid.planStageWeeks': { zh: '第 {n} 段要练 1–{max} 周', en: 'Part {n} must be 1–{max} weeks long' },
  'recipe.invalid.planOutcome': { zh: '第 {n} 段"练到什么程度"最多 {max} 个字符', en: 'Part {n}: "What you\'ll be able to do" can be at most {max} characters' },
  'recipe.invalid.planPracticeCount': { zh: '第 {n} 段最多 {max} 项练习', en: 'Part {n} can have at most {max} exercises' },
  'recipe.invalid.planTooOften': { zh: '第 {n} 段一周最多练 {max} 次', en: 'Part {n}: {max} times a week at most' },
  'recipe.invalid.planPracticeTitle': { zh: '第 {n} 段第 {m} 项"练什么"最多 {max} 个字符', en: 'Part {n}, exercise {m}: "What to do" can be at most {max} characters' },
  'recipe.invalid.planTimes': { zh: '第 {n} 段第 {m} 项每周要练 1–{max} 次', en: 'Part {n}, exercise {m}: must be 1–{max} times a week' },
  'recipe.invalid.planMinutes': { zh: '第 {n} 段第 {m} 项每次要练 {min}–{max} 分钟', en: 'Part {n}, exercise {m}: must be {min}–{max} minutes each time' },
  'recipe.invalid.planHowTo': { zh: '第 {n} 段第 {m} 项"怎么练"最多 {max} 个字符', en: 'Part {n}, exercise {m}: "How" can be at most {max} characters' },
  'recipe.invalid.fieldLocked': { zh: '"{label}"已经有记录，不能删除或改类型', en: '"{label}" already has records, so it can\'t be removed or change type' },
  'recipe.invalid.optionLocked': { zh: '"{label}"已经有记录，只能加选项，不能删改', en: '"{label}" already has records; you can only add options' },
  // ─── 自建插件：recipe.invalid.needsRecord 里的 {what} ───────────────────────
  'recipe.action.add_record': { zh: '记一条', en: 'Save a record' },
  'recipe.action.show_recent': { zh: '告诉我最近的', en: 'Show me recent records' },
  'recipe.feature.recordsSummary': { zh: '昨天和这周的数', en: "Yesterday's and this week's numbers" },
  'recipe.feature.pageRecords': { zh: '点开看到记过的内容', en: 'Showing what you saved' },
  'recipe.feature.recentRecords': { zh: '带上记过的内容', en: 'Including what you saved' },
  'recipe.record.full': {
    zh: '记满了（最多 {max} 条），先打开插件删掉一些旧的',
    en: "It's full ({max} records). Open the plugin and delete some old ones first.",
  },
  'recipe.record.empty': {
    zh: '至少要填一个字段',
    en: 'Fill in at least one field',
  },
  'recipe.record.badDate': {
    zh: '日期只能是今天或之前 {max} 天内',
    en: 'The date must be today or within the last {max} days',
  },
  'recipe.record.badValue': {
    zh: '"{label}"的值不对',
    en: 'The value for "{label}" isn\'t valid',
  },
  'recipe.record.badChoice': {
    zh: '"{label}"只能是：{options}',
    en: '"{label}" must be one of: {options}',
  },
  'recipe.record.tooLong': {
    zh: '"{label}"最多 {max} 个字符',
    en: '"{label}" can be at most {max} characters',
  },
  // --- 自建插件执行器 ---
  'recipe.saved': { zh: '已记下：{items}', en: 'Saved: {items}' },
  'recipe.yes': { zh: '是', en: 'Yes' },
  'recipe.no': { zh: '否', en: 'No' },
  'recipe.recent.day': { zh: '{count} 条', en: '{count} entries' },
  'recipe.recent.more': { zh: '点"打开插件"看全部', en: 'Tap "Open plugin" to see them all' },
  'recipe.recent.none': { zh: '这几天没有记录', en: 'No records in these days' },
  // 只给秘书看：它看不到卡片
  'recipe.recent.chartNote': {
    zh: '走势图已经在回复下方的卡片上，用户看得到。chart 是图上写的字：说到最近一次、平均、连续几天时用它的数；用户问的是别的几天时，用 days、thisWeek、lastWeek 的。直接回答用户问的，不用逐天复述，也不要用文字画图；图上没有的内容（比如备注）用户问到照常说',
    en: 'The chart is already on the card below your reply and the user can see it. `chart` is the text shown on it: use those numbers for the latest value, the average or the days in a row, and days, thisWeek and lastWeek when the user asks about other days. Just answer what they asked; if they only want the chart, say something short like "Here\'s your chart." Don\'t list the days one by one or draw a chart in text. If they ask about something that isn\'t on the chart, such as notes, answer as usual',
  },
  // 能画图的插件，这次没有数可画
  'recipe.recent.noChart': {
    zh: '这几天没有数可画，回复下方没有图，不要说有图',
    en: "There's nothing to chart for these days, so there's no chart below your reply. Don't say there is one",
  },
  'recipe.ask.note': {
    zh: '全文已经在回复下方的卡片上，用户看得到。你只回一句话（比如"写好了"），不要重复全文',
    en: 'The full text is already on the card below your reply. Reply with one short sentence such as "Here it is." and don\'t repeat the text',
  },
  'recipe.suggest.note': {
    zh: '在回复里带序号把这几条逐条列出来（一条一行），问用户要建哪几条、什么时候做；用户同意后再用 create_task 建',
    en: 'List these in your reply as numbered lines, one per line, and ask the user which to create and when; create only the agreed ones with create_task',
  },
  'recipe.suggest.more': {
    zh: '只带了最近 {max} 条，还有更早的没列进来，告诉用户',
    en: "Only the latest {max} items were included and there are older ones; tell the user",
  },
  'recipe.suggest.rest': {
    zh: '可能还有没列的，告诉用户处理完这几条再整理一次',
    en: 'Some may have been left out; tell the user to ask again after dealing with these',
  },
  'recipe.write.cut': { zh: '\n\n（太长了，后面的没放下）', en: "\n\n(Too long: the rest didn't fit)" },
  'recipe.suggest.none': { zh: '没有给出建议', en: 'No suggestions' },
  'recipe.removed': { zh: '已拿走：{items}', en: 'Removed: {items}' },
  'recipe.remove.none': {
    zh: '没找到这几条，先用 list_records 看看还存着哪些',
    en: "Couldn't find these. Call list_records to see what's still stored",
  },
  'recipe.remove.notFound': {
    zh: '有几个编号没找到，先用 list_records 看看还存着哪些',
    en: "Some of these ids weren't found. Call list_records to see what's still stored",
  },
  'recipe.noCredits': {
    zh: '点数不够，充值后才能让 AI 写',
    en: 'Not enough points. Top up to let AI write.',
  },
  'recipe.modelFailed': {
    zh: '这次没写出来，稍后再试',
    en: "Couldn't write it this time. Try again later.",
  },
  'recipe.tryFailed': {
    zh: '这次没写出来，没有扣点。稍后再试',
    en: "It couldn't be written this time and nothing was charged. Try again later",
  },
  'recipe.draftFailed': {
    zh: '这次没起草出来，没有扣点。可以再试一次，或者自己写',
    en: "It couldn't be drafted this time and nothing was charged. Try again, or write it yourself",
  },
  'recipe.daily.failed': {
    zh: '今天的内容没写出来，明天再试',
    en: "Today's card couldn't be written. It'll try again tomorrow.",
  },
  'recipe.summary.yesterday': { zh: '昨天 {n}', en: 'Yesterday: {n}' },
  'recipe.summary.yesterdayCount': { zh: '昨天记了 {count} 条', en: 'Yesterday: {count} saved' },
  'recipe.summary.yesterdayNone': { zh: '昨天没有记', en: 'Nothing yesterday' },
  'recipe.summary.thisWeek': { zh: '这周一共 {n}', en: 'This week: {n}' },
  'recipe.summary.lastWeek': { zh: '上周一共 {n}', en: 'Last week: {n}' },
  'recipe.summary.count': { zh: '{count} 条', en: '{count}' },
  'recipe.summary.latest': { zh: '最近一次 {n}（{day}）', en: 'Latest: {n} ({day})' },
  'recipe.summary.streak': { zh: '{label}：连续 {days} 天', en: '{label}: {days} days in a row' },
  'recipe.summary.streakOne': { zh: '{label}：连续 {days} 天', en: '{label}: {days} day in a row' },
  'recipe.summary.streakNone': { zh: '{label}：昨天没有', en: '{label}: not yesterday' },
  'recipe.summary.none': { zh: '这几天没有记', en: 'Nothing saved lately' },
  'recipe.summary.noneHint': { zh: '这几天没有记。说"{example}"就能记', en: 'Nothing saved lately. Say "{example}" to start' },
  // 图上面的大字后面的小字，和一行说明
  'recipe.chart.perDay': { zh: '{unit}一天', en: '{unit} a day' },
  'recipe.chart.inARow': { zh: '天连续', en: 'days in a row' },
  'recipe.chart.inARowOne': { zh: '天连续', en: 'day in a row' },
  'recipe.chart.less': { zh: '{day}，比 {first} 少了 {n}', en: '{day}, down {n} from {first}' },
  'recipe.chart.more': { zh: '{day}，比 {first} 多了 {n}', en: '{day}, up {n} from {first}' },
  'recipe.chart.same': { zh: '{day}，和 {first} 一样', en: '{day}, same as {first}' },
  'recipe.chart.single': { zh: '{day}，再记一天就能连成线', en: '{day}. Record one more day to draw a line' },
  'recipe.chart.total': { zh: '最近 {days} 天一共 {n}，记了 {count} 天', en: 'Last {days} days: {n}. Days saved: {count}' },
  'recipe.chart.done': { zh: '最近 {weeks} 周做了 {count} 天', en: 'Days done in the last {weeks} weeks: {count}' },
  // ─── 自建插件：到点提醒 ────────────────────────────────────────────────────
  'recipe.remind.everyDay': { zh: '每天', en: 'every day' },
  'recipe.remind.workdays': { zh: '工作日', en: 'on weekdays' },
  'recipe.remind.weekends': { zh: '周末', en: 'on weekends' },
  'recipe.remind.someDays': { zh: '{days}', en: 'on {days}' },
  // 周一到周日，用逗号隔开
  'recipe.remind.weekdayNames': { zh: '周一,周二,周三,周四,周五,周六,周日', en: 'Mon,Tue,Wed,Thu,Fri,Sat,Sun' },
  'recipe.remind.schedule': { zh: '{days} {times}', en: '{days} at {times}' },
  // 写明是手机：同一句在网页上也显示，网页不会响
  'recipe.remind.line': { zh: '{schedule} 手机提醒你："{text}"', en: 'Your phone reminds you {schedule}: "{text}"' },
  'recipe.page.say': { zh: '你可以说{examples}', en: 'You can say {examples}' },
  'recipe.page.empty': { zh: '还没有记录', en: 'Nothing saved yet' },
  'recipe.page.emptyHint': {
    zh: '对秘书说"{example}"，就会记在这里',
    en: 'Say "{example}" to your secretary and it will be saved here',
  },
  'recipe.page.deleteConfirm': { zh: '删除这条记录？', en: 'Delete this record?' },
  'recipe.page.delete': { zh: '删除', en: 'Delete' },
  'recipe.page.cancel': { zh: '取消', en: 'Cancel' },
  'recipe.page.deleted': { zh: '已删除', en: 'Deleted' },
  'recipe.brokenName': { zh: '读不出来的插件', en: 'Unreadable plugin' },
  'recipe.forbidden': { zh: '你还不能新建或编辑插件', en: "You can't create or edit plugins yet" },
  'recipe.limit': { zh: '最多建 {max} 个插件', en: 'You can create up to {max} plugins' },
  'recipe.preview.modelPlaceholder': { zh: '（AI 会按你的要求写在这里）', en: '(AI will write this the way you asked)' },
  'recipe.preview.sampleText': { zh: '示例', en: 'Sample' },
  // 建好以后的样子里秘书和用户说的话
  'recipe.scene.saved': { zh: '记好了', en: 'Saved' },
  'recipe.scene.savedForLater': { zh: '存好了，先不排进日程', en: 'Kept it. Not on your schedule yet' },
  'recipe.scene.recent': { zh: '最近记的都在下面', en: "Here's what you saved lately" },
  'recipe.scene.written': { zh: '写好了', en: 'Here it is.' },
  'recipe.scene.firstItem': { zh: '周五前交报销单', en: 'expenses by Friday' },
  'recipe.scene.secondItem': { zh: '给妈妈买生日礼物', en: 'birthday gift for Mom' },
  'recipe.scene.sayWith': { zh: '{say}：{first}，{second}', en: '{say}: {first}, {second}' },
  'recipe.scene.secondTask': { zh: '买生日礼物，周六，1 小时', en: 'buy a birthday gift, Saturday, 1 hour' },
  'recipe.scene.list': {
    zh: '整理出 2 条：\n1. {first}\n2. {second}\n要建哪几条？什么时候做？',
    en: 'Here are 2:\n1. {first}\n2. {second}\nWhich ones should I create, and when?',
  },
  'recipe.scene.agree': { zh: '都建，礼物改到周日', en: 'Both, but move the gift to Sunday' },
  'recipe.scene.done': { zh: '建好了', en: 'Both are on your schedule' },
  'recipe.scene.doneAndRemoved': { zh: '建好了，这两条已经从{name}拿走', en: 'Both are on your schedule and out of {name}' },
  'recipe.scene.planAgree': { zh: '行', en: 'Yes' },
  'batch.overdueTitlePrefix': {
    zh: '[{date}未完成]',
    en: '[{date} not done]',
  },
} as const satisfies Record<string, Entry>;

export type MessageKey = keyof typeof MESSAGES;

export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
  language: Language = currentLanguage(),
): string {
  const template: string = MESSAGES[key][language];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in params ? String(params[name]) : placeholder,
  );
}
