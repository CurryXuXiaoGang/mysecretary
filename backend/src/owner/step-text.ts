// 站长后台「每一步操作」的句子（数据约定 2.7）。只由这里写死的词和数字拼成：
// 字段值只用来查表，从不拼进句子，所以事件名、原始字段和用户写的东西出不去

type Words = Record<string, string>;

const APP_OPEN: Words = { icon: '点图标', task_reminder: '从任务提醒进来', plugin_reminder: '从插件提醒进来' };
const SCREENS: Words = {
  '/': '首页', '/chat': '聊天', '/calendar': '日历', '/settings': '设置', '/task/:id': '任务', '/review': '复盘',
  '/plugin/:id': '插件', '/plugins': '插件', '/plugins/new': '插件', '/plugins/:id': '插件', '/plugins/:id/edit': '插件',
  '/settings/plugins': '插件', '/billing': '充值', '/feedback': '反馈',
  '/legal/terms': '协议', '/legal/privacy': '协议', '/legal/reconfirm': '协议',
  '/login': '登录注册', '/register': '登录注册', '/forgot-password': '登录注册',
};
const STEP_RESULT: Words = { done: '完成', skipped: '跳过' };
const PERMISSIONS: Words = { calendar: '日历', notification: '通知', microphone: '麦克风' };
const INPUTS: Words = { text: '打字', voice: '语音' };
const LENGTHS: Words = { '1_20': '1 到 20 个字', '21_100': '21 到 100 个字', '101_500': '101 到 500 个字' };
const TOOLS: Words = {
  query_tasks: '查了任务', create_task: '新建了任务', update_task: '改了任务', delete_task: '删了任务',
  decompose_task: '拆分了任务', undo_last_change: '撤销了改动', sync_calendar: '同步了日历', update_user_habit: '记了一个习惯',
  web_search: '上网搜索', preview_plan: '拟了计划', schedule_plan: '排了计划',
};
const VOICE: Words = { filled: '填进去了', cancelled: '取消了', failed: '失败' };
const VIEWS: Words = { month: '按月', day: '按天' };
const KINDS: Words = { task: '任务', plugin: '插件' };
const SIMPLE: Words = {
  app_error: '程序出了一次错',
  account_first_seen: '第一次使用',
  signed_out: '退出登录',
  setting_changed: '改了一项设置',
  reply_blocked: '点数不够，秘书没有回复',
  reply_spoken: '听了一次朗读',
  text_copied: '复制了一段文字',
  task_deleted: '删了 1 个任务',
  change_undone: '撤销了一次改动',
  review_viewed: '看了复盘',
  plugin_builder_step: '做自建插件走了一步',
  plugin_created: '做好了一个自建插件',
  plugin_record_added: '在插件里记了一条',
  billing_viewed: '看了充值页',
  order_created: '下了一个充值订单',
  order_paid: '充值成功',
  order_refunded: '订单退款',
  feedback_submitted: '提交了一条反馈',
};
const UNKNOWN = '做了一个新的操作';

const has = (table: Words, key: string) => Object.prototype.hasOwnProperty.call(table, key);
const word = (table: Words, value: unknown): string | undefined =>
  typeof value === 'string' && has(table, value) ? table[value] : undefined;
const paren = (...parts: (string | undefined)[]) => {
  const kept = parts.filter(Boolean);
  return kept.length > 0 ? `（${kept.join('，')}）` : '';
};
const outcome = (ok: unknown) => (ok === true ? '成功' : ok === false ? '失败' : undefined);
const int = (v: unknown): number | undefined => (Number.isInteger(v) ? (v as number) : undefined);

export function stepText(
  name: string,
  props: Record<string, unknown>,
  platform: string | null,
  pluginName: (id: string) => string | undefined,
): string {
  const plugin = () => (typeof props.plugin === 'string' && pluginName(props.plugin)) || '一个插件';
  switch (name) {
    case 'app_open':
      if (props.source === 'web' || (props.source === undefined && platform === 'web')) return '打开了网页版';
      return `打开了 App${paren(word(APP_OPEN, props.source))}`;
    case 'screen_view': {
      const screen = word(SCREENS, props.screen);
      return screen ? `看了「${screen}」页` : '看了一个页面';
    }
    case 'onboarding_step':
      return `做了一步初始设置${paren(word(STEP_RESULT, props.result))}`;
    case 'permission_result':
      if (typeof props.granted !== 'boolean') return UNKNOWN;
      return `${props.granted ? '允许' : '没允许'}了${word(PERMISSIONS, props.permission) ?? ''}权限`;
    case 'message_sent':
      return `发了一条消息${paren(word(INPUTS, props.input), word(LENGTHS, props.length_bucket))}`;
    case 'reply_finished':
      return `秘书回复${outcome(props.ok) ?? ''}`;
    case 'tool_used': {
      const tool = typeof props.tool === 'string' && props.tool.startsWith('plugin_') ? '用了插件' : word(TOOLS, props.tool);
      return tool ? `秘书${tool}${paren(outcome(props.ok))}` : UNKNOWN;
    }
    case 'voice_input':
      return `用语音输入${paren(word(VOICE, props.result))}`;
    case 'task_created':
      // 夜里排的几条已经在查询里合成一条，count 是条数
      return props.via === 'nightly' ? `秘书在夜里排了 ${int(props.count) ?? 1} 个任务` : '新建了 1 个任务';
    case 'task_changed':
      return `${props.change === 'rescheduled' ? '改期' : '修改'}了 1 个任务`;
    case 'task_completion_toggled': {
      if (typeof props.done !== 'boolean') return UNKNOWN;
      // 完成日减计划日：正的是晚了
      const days = int(props.days_from_plan);
      const drift = days ? `比计划${days > 0 ? '晚' : '早'} ${Math.abs(days)} 天` : undefined;
      return `${props.done ? '勾掉' : '取消勾选'}了 1 个任务${paren(drift)}`;
    }
    case 'overdue_moved': {
      const count = int(props.count);
      return count === undefined ? '秘书把过期任务挪后了' : `秘书把 ${count} 个过期任务挪后了`;
    }
    case 'calendar_viewed':
      return `看了日历${paren(word(VIEWS, props.view))}`;
    case 'calendar_synced':
      return `同步日历${outcome(props.ok) ?? ''}`;
    case 'reminder_opened':
      return `点开了${word(KINDS, props.kind) ?? ''}提醒`;
    case 'plugin_installed':
      return `装了${plugin()}`;
    case 'plugin_uninstalled':
      return `卸了${plugin()}`;
    case 'plugin_action':
      return `在${plugin()}里做了一个操作`;
    case 'account_connection':
      return `连接外部账号${props.result === undefined ? '' : props.result === 'ok' ? '成功' : '没成功'}`;
    default:
      return word(SIMPLE, name) ?? UNKNOWN;
  }
}
