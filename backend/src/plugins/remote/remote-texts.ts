import type { Localized } from '../plugin.types';

/** 给用户看和给模型看的固定文字；{x} 由 fill 填 */
export const REMOTE_TEXTS = {
  intro: { zh: '接的外部服务，结果在卡片里', en: 'External service; results show in a card' },
  description: {
    zh: '你自己接进来的外部服务。代码在对方的服务器上运行，我们没有审核过它。',
    en: 'An external service you connected. Its code runs on their server and we have not reviewed it.',
  },
  dataLocation: { zh: '在对方的服务器（{host}）', en: "On the service's own server ({host})" },
  will1: { zh: '把你当前这句话里需要的内容发给对方', en: "Send what it needs from your current message to the service" },
  will2: { zh: '把对方返回的内容放在卡片里给你看', en: 'Show what the service returns in a card' },
  will3: { zh: '每次使用和「试一次」，都按 AI 用量扣点', en: 'Each use, including “Try it”, costs points based on AI usage' },
  cannot1: { zh: '看不到你的任务、聊天记录和账号信息', en: 'See your tasks, chat history or account details' },
  cannot2: { zh: '改不了你的任务', en: 'Change your tasks' },
  capAsk: {
    zh: '向用户接的外部服务查东西。用户提到相关的事时调用，不用传参数。结果直接放在卡片里给用户，你看不到内容。',
    en: "Look something up in the user's external service. No arguments. The result is shown to the user in a card; you cannot see it.",
  },
  capDo: {
    zh: '让用户接的外部服务改它那边的数据。只在用户这句话明确要求时调用，不用传参数。结果放在卡片里，你看不到内容。',
    en: "Change data in the user's external service. Call only when the user's message explicitly asks. No arguments. You cannot see the result.",
  },
  shown: {
    zh: '结果已经放在回复下面的卡片里给用户看了。你看不到卡片内容，不要复述、猜测或评价它，用一句话请用户看卡片。',
    en: 'The result is already shown to the user in a card below your reply. You cannot see it; do not repeat or guess it, just point them to the card.',
  },
  noMessage: { zh: '这里用不了外部服务，请让用户在聊天里说', en: 'External services can only be used from a chat message.' },
  noCredits: { zh: '点数不够，没有访问外部服务', en: 'Not enough points; the service was not contacted.' },
  keyBad: { zh: '外部服务的密钥不对或已失效，请用户到插件页重新填', en: 'The service rejected the key. The user needs to enter it again on the plugin page.' },
  unreachable: { zh: '外部服务连不上或回应不对，这次没有办成', en: "The service couldn't be reached or replied wrongly; nothing was done." },
  // 有的服务密钥错了也回 200 加一段看不懂的内容，分不出来，两样都提
  unreachableKeyed: {
    zh: '外部服务连不上或回应不对，这次没有办成。也可能是密钥不对，请用户核对',
    en: "The service couldn't be reached or replied wrongly; nothing was done. The key may also be wrong; ask the user to check it.",
  },
  noTool: { zh: '这个插件没有可以查东西的功能', en: 'This plugin has no read-only tool.' },
  allDisabled: { zh: '对方改过功能，已经停用，请用户到插件页确认', en: 'The service changed its tools, so they are turned off. The user needs to confirm on the plugin page.' },
  failed: { zh: '外部服务说没办成，详情在卡片里', en: 'The service reported a failure; details are in the card.' },
  notChanged: { zh: '没有改动外部服务里的任何东西，说明在卡片里', en: 'Nothing was changed in the service; see the card.' },
  maybeChanged: { zh: '改动已经发给对方，但之后出错了，请用户到对方那里核对', en: 'The change was sent but something failed afterwards. Ask the user to check in the service.' },
  cardFrom: { zh: '以下内容来自外部服务「{name}」', en: 'From the external service “{name}”' },
  cardEmpty: { zh: '对方没有返回文字', en: 'The service returned no text.' },
  cardDisabled: { zh: '「{tools}」对方改过了，已停用。到插件页看过再决定要不要用。', en: '“{tools}” changed on the service and is off. Review it on the plugin page.' },

  connected: { zh: '已接上。服务地址：{host}', en: 'Connected. Server: {host}' },
  needKey: { zh: '还没有可用的密钥。服务地址：{host}', en: 'No working key yet. Server: {host}' },
  sectionTools: { zh: '功能', en: 'Tools' },
  readOnly: { zh: '只读', en: 'Read only' },
  writes: { zh: '会改对方的数据', en: 'Changes their data' },
  off: { zh: '已停用', en: 'Off' },
  marked: { zh: '只是查（你标的）', en: 'Read only (marked by you)' },
  retired: { zh: '这个插件已经下架，不再访问对方。可以卸载。', en: 'This plugin has been taken down and no longer contacts the service. You can uninstall it.' },
  sectionSent: { zh: '把什么发给谁', en: 'What is sent to whom' },
  sent: {
    zh: '发给 {host}：功能名、这次调用要的参数（由模型从你当前这句话里提取，可能包含这句话里写的内容），填了密钥的话还有密钥。\n不发：任务、聊天记录、账号信息。\n我们的大模型服务商会处理你当前这句话和对方返回的内容。',
    en: "Sent to {host}: the tool name, its arguments (taken by the model from your current message, so they may include what you wrote) and your key if you set one.\nNot sent: tasks, chat history, account details.\nOur model provider processes your current message and what the service returns.",
  },
  sentNoKey: {
    zh: '发给 {host}：功能名、这次调用要的参数（由模型从你当前这句话里提取，可能包含这句话里写的内容）。\n不发：任务、聊天记录、账号信息。\n我们的大模型服务商会处理你当前这句话和对方返回的内容。',
    en: "Sent to {host}: the tool name and its arguments (taken by the model from your current message, so they may include what you wrote).\nNot sent: tasks, chat history, account details.\nOur model provider processes your current message and what the service returns.",
  },
  leaveNoKey: {
    zh: '「卸载」后秘书不再用它；删除插件会把内容一起删掉。',
    en: 'After uninstalling, your secretary stops using it; deleting the plugin removes everything.',
  },
  sectionLeave: { zh: '怎么断开', en: 'How to disconnect' },
  leave: {
    zh: '在插件详情页点「断开连接」会删掉密钥；「卸载」后秘书不再用它；删除插件会把内容和密钥一起删掉。',
    en: '“Disconnect” on the plugin details page removes your key; after uninstalling, your secretary stops using it; deleting the plugin removes everything.',
  },
  check: { zh: '检查连接', en: 'Check connection' },
  checkOk: { zh: '连得上，功能没有变化', en: 'Reachable, nothing changed' },
  checkChanged: { zh: '有功能变了，已停用', en: 'Some tools changed and were turned off' },
  sectionChanged: { zh: '对方改过的功能', en: 'Changed tools' },
  gone: { zh: '对方已经没有这个功能了', en: 'The service no longer offers this tool' },
  enable: { zh: '按现在的样子重新启用 {tool}', en: 'Turn {tool} on as it is now' },
  enabled: { zh: '已重新启用', en: 'Turned on' },
  changedAgain: { zh: '对方又改了，请重新看一遍', en: 'It changed again. Please review it once more.' },
  keyLabel: { zh: '密钥', en: 'Key' },
  keyStep: { zh: '到这个服务里拿密钥，粘贴到这里', en: 'Get a key from the service and paste it here' },
} satisfies Record<string, Localized>;
