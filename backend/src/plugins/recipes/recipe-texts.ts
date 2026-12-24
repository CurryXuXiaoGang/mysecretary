// backend/src/plugins/recipes/recipe-texts.ts
// 详情页和能力说明的固定文字，逐字照规格 plugin/recipes「由插件包生成详情页文字」
export const RECIPE_TEXTS = {
  willDo: {
    add_record:    { zh: '{when}：记一条记录', en: '{when}: adds a record' },
    show_recent:   { zh: '{when}：给你看最近的记录', en: '{when}: shows your recent records' },
    ask_model:     { zh: '{when}：按你写的提示词写一段', en: '{when}: writes a reply from your prompt' },
    suggest_tasks: { zh: '{when}：给出几条建议任务，你同意后才建', en: '{when}: suggests tasks and creates them only after you agree' },
    daily:         { zh: '每天第一次打开聊天页时出一张卡片', en: 'Shows a card the first time you open the chat each day' },
  },
  cannotDo: {
    tasksAndChat:          { zh: '你的任务和聊天记录', en: 'Your tasks and chat history' },
    noTaskWithoutAgreement: { zh: '不经你同意不会建任何任务', en: 'It never creates a task without your agreement' },
  },
  dataLocation: {
    withRecord: { zh: '你在这个插件里记下的内容存在你的账号里；删除插件时一起删除。', en: 'What you record in this plugin is stored in your account and deleted along with the plugin.' },
    noRecord:   { zh: '这个插件不保存你的数据。', en: "This plugin doesn't store any of your data." },
  },
  billing: { zh: '用模型写的内容按用量扣点，和聊天一样；记一条、看记录不扣点。', en: 'Content written by the model is charged by usage, the same as chat. Adding and viewing records is free.' },
  capability: {
    add_record:    { zh: '把用户说的记进这个插件的记录本，字段按用户的话填', en: "Saves what the user said into this plugin's record book, filling the fields from their words" },
    show_recent:   { zh: '查这个插件记录本里最近几天的记录', en: "Looks up this plugin's records from the last few days" },
    ask_model:     { zh: '把用户的原话或你整理的材料交给这个插件，它按自己的提示词写一段', en: "Passes the user's words or material you prepared to this plugin, which writes a reply from its own prompt" },
    suggest_tasks: { zh: '把材料交给这个插件，它给出建议任务；拿到后逐条问用户，同意后再用 create_task 建', en: 'Passes material to this plugin, which suggests tasks; ask the user about each one and create only the agreed ones with create_task' },
  },
} as const;
