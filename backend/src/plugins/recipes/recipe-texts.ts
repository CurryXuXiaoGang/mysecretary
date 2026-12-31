// backend/src/plugins/recipes/recipe-texts.ts
// 详情页和能力说明的固定文字。willDo、cannotDo、dataLocation、billing 用户看得到，逐字照规格 plugin/recipes「由插件包生成详情页文字」
export const RECIPE_TEXTS = {
  willDo: {
    // 有例句用例句写，没有（以前建的插件）用"什么时候用"写
    byExample: {
      add_record:    { zh: '你说"{example}"，它就记一条', en: 'Say "{example}" and it saves a record' },
      show_recent:   { zh: '你问"{example}"，它告诉你最近记了什么', en: 'Ask "{example}" and it tells you what you saved recently' },
      ask_model:     { zh: '你说"{example}"，它按你的要求写', en: 'Say "{example}" and it writes what you asked for' },
      suggest_tasks: { zh: '你说"{example}"，它整理出几条任务，你同意后才建', en: 'Say "{example}" and it suggests tasks, created only after you agree' },
    },
    byWhen: {
      add_record:    { zh: '{when}：记一条', en: '{when}: saves a record' },
      show_recent:   { zh: '{when}：告诉你最近记了什么', en: '{when}: tells you what you saved recently' },
      ask_model:     { zh: '{when}：按你的要求写', en: '{when}: writes what you asked for' },
      suggest_tasks: { zh: '{when}：整理出几条任务，你同意后才建', en: '{when}: suggests tasks, created only after you agree' },
    },
    daily: { zh: '每天第一次打开聊天时，给你一张卡片', en: 'Shows you a card the first time you open the chat each day' },
    // 练习计划占两行
    plan: [
      { zh: '你说"{start}"，它先给你看怎么排，你同意后才排进日程', en: 'Say "{start}" and it shows you the schedule first, added only after you agree' },
      { zh: '后面几周每晚接着排，还是那几天、那个时间', en: 'Every night it schedules the weeks ahead, same days and time' },
    ],
  },
  cannotDo: {
    tasksAndChat:           { zh: '你的任务和聊天记录', en: 'Your tasks and chat history' },
    // 有练习计划的用这一条：照计划排的练习会进日程，不能再说碰不到任务
    chat:                   { zh: '你的聊天记录', en: 'Your chat history' },
    noTaskWithoutAgreement: { zh: '不经你同意不会建任何任务', en: 'It never creates a task without your agreement' },
  },
  dataLocation: {
    withPlan:   { zh: '计划存在你的账号里，删除插件时一起删除；排好的练习是你自己的任务，会留着。', en: 'The plan is stored in your account and deleted along with the plugin. Scheduled practice is your own tasks and stays.' },
    withRecord: { zh: '你在这个插件里记下的内容存在你的账号里；删除插件时一起删除。', en: 'What you record in this plugin is stored in your account and deleted along with the plugin.' },
    noRecord:   { zh: '这个插件不保存你的数据。', en: "This plugin doesn't store any of your data." },
  },
  billing: { zh: '让 AI 写的内容按用量扣点，和聊天一样；记一条、看记录不扣点。', en: 'What AI writes is charged by usage, the same as chat. Saving and viewing records is free.' },
  // 只给秘书看，接在"什么时候用"（最多 60 个字符）后面；能力说明总长不超过 200，所以每条英文不超过 138
  capability: {
    add_record:           { zh: '把用户说的记进这个插件的记录本，字段按用户的话填', en: "Saves what the user said into this plugin's record book, filling the fields from their words" },
    // 插件还能"建议任务"时用这一条：用户说"周五前交报销单"是先存着，不是要秘书现在就排进日程
    add_record_save_only: { zh: '把用户说的记进这个插件的记录本，字段按用户的话填；这时只存下来，不要建任务', en: "Saves what the user said into this plugin's record book, filling its fields. Only save it here; don't create a task" },
    show_recent:          { zh: '查这个插件记录本里最近几天的记录', en: "Looks up this plugin's records from the last few days" },
    // 有能画图的字段时用这一条：用户说"画个图""看看走势"也该用它，不是让秘书自己拿文字画
    show_recent_chart:    { zh: '查这个插件记录本里最近几天的记录，有数可画时回复下方附走势图；用户要看变化、看走势、要图时也用它', en: "Looks up this plugin's recent records; if any can be charted, a chart appears below the reply. Also use it when asked for a trend or chart" },
    ask_model:            { zh: '把用户的原话或你整理的材料交给这个插件，它按自己的提示词写一段', en: "Passes the user's words or material you prepared to this plugin, which writes a reply from its own prompt" },
    suggest_tasks:        { zh: '把材料交给这个插件，它给出建议任务；拿到后逐条问用户，同意后再用 create_task 建', en: 'Passes material to this plugin, which suggests tasks; ask the user about each one and create only the agreed ones with create_task' },
    // 带着存着的内容一起整理时用这一条：不说会自动带上，秘书会先列一遍、再当材料交进来，同一件事就成了两条
    suggest_tasks_stored: { zh: '把存在这个插件里的内容整理成建议任务；存着的会自动带上，不用先列出来，也不用写进 material；拿到后逐条问用户，同意后再用 create_task 建', en: "Turns what's stored here into suggested tasks. Stored items are included automatically; ask the user, then create only the agreed ones" },
  },
  // 有练习计划的插件自动多的一项，也只给秘书看；写上开始的那句话，装了几份计划时秘书才分得清
  viewPlan: {
    zh: '开始时说"{start}"的那份计划：用户问练什么、怎么练时用它看内容。要开始练直接用 preview_plan，不用先看',
    en: 'For the plan the user starts with "{start}": use it when they ask what to practice or how. To start, go straight to preview_plan; no need to look here first',
  },
  // 记录本加"建议任务"的插件自动多的两项，也只给秘书看；写上插件名，装了两个这样的插件时秘书才分得清
  stored: {
    list_records: {
      zh: '列出"{name}"里还存着的内容和编号，新的在前，最多 50 条。用户问还有什么没安排时用；要拿走几条，也先用它拿到编号',
      en: 'Lists what\'s still stored in "{name}" with record ids, newest first, up to 50. Use it when the user asks what\'s left, and to get ids before removing any',
    },
    remove_records: {
      zh: '按编号从"{name}"里拿走几条，一次最多 20 条：已经建成任务的那几条，和用户明说要删掉的。没建的留着；别因为建了任务就拿走运动、花销这类要留着看的记录',
      en: 'Removes records from "{name}" by id, up to 20 at a time: ones that became tasks, and any the user asks to delete. Leave the rest; creating a task is no reason to remove workout or spending logs',
    },
  },
} as const;
