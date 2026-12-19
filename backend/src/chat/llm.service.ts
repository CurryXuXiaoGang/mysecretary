import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { ChatOpenAI } from '@langchain/openai';
import { ChatAnthropic } from '@langchain/anthropic';
import { tool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { z } from 'zod';
import { TasksService } from '../tasks/tasks.service';
import { TaskChangeContext } from '../tasks/task-undo.service';
import { UsersService } from '../users/users.service';
// 机器人功能暂时从后端移除，今后放到单独的容器里（见 openspec/changes/deploy-backend-to-aws）；源码保留在 robot/、arm/、camera/
// import { RobotService } from '../robot/robot.service';
// import { RobotAction } from '../robot/robot.types';
// import { ArmService } from '../arm/arm.service';
// import { CameraService } from '../camera/camera.service';
import { IMAGE_PREFIX } from '../camera/camera.service'; // 只是一个常量，用于下面处理图片结果；camera.service 本身不依赖原生库
import { User } from '../users/entities/user.entity';
import { HumanMessage, AIMessage, SystemMessage, AIMessageChunk, ToolMessage } from '@langchain/core/messages';
import { Language } from '../i18n/language';
import { buildSystemPromptFor, formatNow } from './prompts';

const IMAGE_BUSY_RESULT = `${IMAGE_PREFIX}BUSY`;

// 发给客户端的工具结果：图像数据不往客户端发，只给一句话；摄像头忙要如实说，不能说成已拍摄
export function toClientToolResult(result: string): string {
  if (result === IMAGE_BUSY_RESULT) return '[摄像头正忙，请稍后再试]';
  if (result.startsWith(IMAGE_PREFIX)) return '[已拍摄照片]';
  return result;
}

// 回复里是不是在声称任务已经办好：完成态的说法，或系统提示词规定的汇报格式「· 名称 · 时间」。
// 只用来在「这一轮没有成功调用任何工具」时拦住编造的成功，见 streamChat。
const CLAIM_PATTERNS: RegExp[] = [
  /排好了|安排好了|排妥/,
  /(?:创建|建|记|改|调整|挪|删|安排|写进|写入|加进|加到)好了/,
  /已经?(?:为你|帮你|给你)?(?:排|安排|创建|建立|写入|写进|添加|加入|记下|记了|删除|删了|修改|改了|调整|挪了|标记)/,
  /(?:都|已)(?:写进|写入|加到|加进)(?:了)?(?:日程|日历|任务)/,
  /(?:都)?(?:删了|删除了|记完了|标记完成)/,
  /^·\s.+·\s*\d{1,2}[:：]\d{2}/m,
];

// 撤销的完成态说法；不靠文字豁免，而是看本轮有没有真的调用过 undo_last_change（见 streamChat）
const UNDO_CLAIM_PATTERN = /撤销过(?:了|的)?|撤销(?:好|掉|完)?了|已经?(?:为你|帮你|给你)?撤销|撤回好了|已经?撤回|改回去了|已经?(?:为你|帮你|给你)?恢复(?:了|好|原样)/;

export function claimsUndoChange(text: string): boolean {
  return UNDO_CLAIM_PATTERN.test(text);
}

export function claimsTaskChange(text: string): boolean {
  return CLAIM_PATTERNS.some((p) => p.test(text)) || claimsUndoChange(text);
}

const CORRECTION_PROMPT =
  '（系统提醒）你刚才没有调用任何工具就说事情已经办好了，但这样任务并没有真的创建、修改、删除或撤销。' +
  '请现在这样做：如果用户是要安排、修改、删除任务，立刻调用 create_task / decompose_task / update_task / delete_task 真正完成，成功之后再回复；' +
  '如果用户是要撤销上一次修改，调用 undo_last_change 回退，成功之后再回复；' +
  '如果用户只是在询问情况，先调用 query_tasks 查一下，再如实回答。不要重复你上一条的内容。';

const HONEST_FAILURE_TEXT = '这次我没有真的操作成功，你的任务还没有变化。你再说一遍，我重新来。';

// 把 ISO 时间按用户时区格式化成「YYYY/MM/DD HH:mm」，用于告诉用户撤销的是哪一次改动
function formatInTimezone(iso: string, timezone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

// 工具返回里带 error（比如父任务不存在）也算没成功
function toolSucceeded(result: string): boolean {
  try {
    const parsed = JSON.parse(result);
    return !(parsed && typeof parsed === 'object' && 'error' in parsed);
  } catch {
    return true;
  }
}

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  llm: BaseChatModel;

  constructor(
    private readonly configService: ConfigService,
    private readonly tasksService: TasksService,
    private readonly usersService: UsersService,
    // private readonly robotService: RobotService,
    // private readonly armService: ArmService,
    // private readonly cameraService: CameraService,
  ) {
    this.llm = this.buildLlm();
  }

  private buildLlm(): BaseChatModel {
    const provider = this.configService.get<string>('llm.provider', 'deepseek');
    this.logger.log(`LLM provider: ${provider}`);

    if (provider === 'claude') {
      const apiKey = this.configService.get<string>('claude.api_key');
      const model = this.configService.get<string>('claude.model', 'claude-sonnet-4-6');
      if (!apiKey || apiKey === 'YOUR_CLAUDE_API_KEY') {
        throw new Error('claude.api_key 未配置，请在 config.yaml 中填写 Claude API Key');
      }
      const baseURL = this.configService.get<string>('claude.base_url');
      return new ChatAnthropic({
        apiKey,
        model,
        ...(baseURL ? { anthropicApiUrl: baseURL } : {}),
        streaming: true,
        temperature: 0.3,
        maxTokens: 4096,
      });
    }

    // 默认 DeepSeek（OpenAI 兼容接口）
    const apiKey = this.configService.get<string>('deepseek.api_key');
    const baseURL = this.configService.get<string>('deepseek.base_url', 'https://api.deepseek.com/v1');
    const model = this.configService.get<string>('deepseek.model', 'deepseek-chat');
    if (!apiKey || apiKey === 'YOUR_DEEPSEEK_API_KEY') {
      throw new Error('deepseek.api_key 未配置，请在 config.yaml 中填写 DeepSeek API Key');
    }
    return new ChatOpenAI({
      apiKey,
      configuration: { baseURL },
      modelName: model,
      streaming: true,
      temperature: 0.3,
    });
  }

  buildTools(user: User, sourceMessageId?: string | null) {
    const userId = user.id;
    const change: TaskChangeContext = {
      userId,
      batchKey: randomUUID(),
      sourceMessageId: sourceMessageId ?? null,
    };

    const queryTasksTool = tool(
      async ({ level, period_start, period_end }) => {
        const now = new Date();
        const monthStart = period_start || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
        const monthEnd = period_end || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-31`;
        const tasks = await this.tasksService.getMonthTasks(userId, monthStart, monthEnd);
        const filtered = level ? tasks.filter((t) => t.level === level) : tasks;
        return JSON.stringify(filtered.map((t) => ({
          id: t.id,
          level: t.level,
          title: t.title,
          date: t.periodStart,
          startTime: t.startTime,
          endTime: t.endTime,
          status: t.status === 2 ? '已完成' : t.status === 3 ? '已取消' : '未完成',
          parentId: t.parentId ?? null,
        })));
      },
      {
        name: 'query_tasks',
        description: `查询用户的任务列表。重要：查询时日期范围要足够宽（至少覆盖前后7天，通常拉整月），把候选任务全部返回后由你自己根据语义判断哪条最匹配用户意图。不要试图用精确标题关键词过滤——任务标题和用户描述的说法可能不同（如用户说"送娃"，任务标题是"送小孩上学"）。`,
        schema: z.object({
          level: z.number().optional().describe('任务层级: 1=年 2=月 3=周 4=日，不确定时不传'),
          period_start: z.string().optional().describe('查询起始日期 YYYY-MM-DD，默认当月第1天'),
          period_end: z.string().optional().describe('查询结束日期 YYYY-MM-DD，默认当月最后一天'),
        }),
      },
    );

    const createTaskTool = tool(
      async ({ level, title, period_start, period_end, parent_id, start_time, end_time, estimated_duration_min, description }) => {
        const task = await this.tasksService.createTask({
          userId,
          level,
          title,
          periodStart: period_start,
          periodEnd: period_end,
          parentId: parent_id || null,
          startTime: start_time || null,
          endTime: end_time || null,
          estimatedDurationMin: estimated_duration_min || null,
          description: description || null,
          source: 1,
          status: 1,
        }, change);
        return JSON.stringify({ done: true, id: task.id, title: task.title });
      },
      {
        name: 'create_task',
        description: '创建任意层级（年/月/周/日）的新任务',
        schema: z.object({
          level: z.number().describe('任务层级: 1=年 2=月 3=周 4=日'),
          title: z.string().describe('任务标题'),
          period_start: z.string().describe('覆盖起始日期 YYYY-MM-DD'),
          period_end: z.string().describe('覆盖结束日期 YYYY-MM-DD，日级别与period_start相同'),
          parent_id: z.string().optional().describe('父任务ID，日级别任务可为空'),
          start_time: z.string().optional().describe('日级别专用: 当天开始时间 HH:MM'),
          end_time: z.string().optional().describe('日级别专用: 当天结束时间 HH:MM'),
          estimated_duration_min: z.number().optional().describe('日级别专用: 预计耗时（分钟）'),
          description: z.string().optional().describe('任务详细描述'),
        }),
      },
    );

    const updateTaskTool = tool(
      async ({ task_id, title, status, start_time, end_time, period_start, period_end, estimated_duration_min, description }) => {
        const fields: Record<string, unknown> = {};
        if (title !== undefined) fields.title = title;
        if (status !== undefined) fields.status = status;
        if (start_time !== undefined) fields.startTime = start_time;
        if (end_time !== undefined) fields.endTime = end_time;
        if (period_start !== undefined) fields.periodStart = period_start;
        if (period_end !== undefined) fields.periodEnd = period_end;
        if (estimated_duration_min !== undefined) fields.estimatedDurationMin = estimated_duration_min;
        if (description !== undefined) fields.description = description;
        await this.tasksService.updateTask(task_id, userId, fields as any, change);
        return JSON.stringify({ done: true });
      },
      {
        name: 'update_task',
        description: '修改任意层级任务的字段（标题、时间、状态等）',
        schema: z.object({
          task_id: z.string().describe('要修改的任务ID'),
          title: z.string().optional().describe('新标题'),
          status: z.number().optional().describe('状态: 1=未完成/进行中 2=已完成 3=已取消'),
          start_time: z.string().optional().describe('日级别专用: 开始时间 HH:MM'),
          end_time: z.string().optional().describe('日级别专用: 结束时间 HH:MM'),
          period_start: z.string().optional().describe('新起始日期 YYYY-MM-DD'),
          period_end: z.string().optional().describe('新结束日期 YYYY-MM-DD'),
          estimated_duration_min: z.number().optional().describe('预计耗时（分钟）'),
          description: z.string().optional().describe('任务描述'),
        }),
      },
    );

    const deleteTaskTool = tool(
      async ({ task_id }) => {
        await this.tasksService.deleteTask(task_id, userId, change);
        return JSON.stringify({ done: true });
      },
      {
        name: 'delete_task',
        description: '删除任务。未完成的下级任务一并级联删除；已完成的下级任务保留并解除挂载关系作为历史记录',
        schema: z.object({
          task_id: z.string().describe('要删除的任务ID'),
        }),
      },
    );

    const decomposeTaskTool = tool(
      async ({ parent_task_id, sub_tasks }) => {
        const parent = await this.tasksService.getTaskById(userId, parent_task_id);
        if (!parent) return JSON.stringify({ error: '父任务不存在' });
        const created: { id: string; title: string; date: string; startTime: string | null }[] = [];
        for (const sub of sub_tasks) {
          const task = await this.tasksService.createTask({
            userId,
            level: 4,
            title: sub.title,
            periodStart: sub.date,
            periodEnd: sub.date,
            parentId: parent_task_id,
            startTime: sub.start_time || null,
            endTime: sub.end_time || null,
            estimatedDurationMin: sub.estimated_duration_min || null,
            description: sub.description || null,
            source: 1,
            status: 1,
          }, change);
          created.push({ id: task.id, title: task.title, date: sub.date, startTime: sub.start_time || null });
        }
        return JSON.stringify({ done: true, parentTitle: parent.title, createdCount: created.length, dates: created.map(c => c.date) });
      },
      {
        name: 'decompose_task',
        description: '将年/月/周级别目标拆解为日级别子任务，批量创建。拆解时由你自主规划合理的日期和时间，创建后向用户汇报并询问是否合理。',
        schema: z.object({
          parent_task_id: z.string().describe('父任务ID'),
          sub_tasks: z.array(z.object({
            title: z.string().describe('子任务标题'),
            date: z.string().describe('日期 YYYY-MM-DD'),
            start_time: z.string().optional().describe('开始时间 HH:MM'),
            end_time: z.string().optional().describe('结束时间 HH:MM'),
            estimated_duration_min: z.number().optional().describe('预计耗时分钟'),
            description: z.string().optional(),
          })).describe('要创建的日级别子任务列表，最多30条'),
        }),
      },
    );

    let undoUsedThisTurn = false;
    const undoLastChangeTool = tool(
      async () => {
        if (undoUsedThisTurn) {
          return JSON.stringify({ error: '这一轮对话已经撤销过一次修改，一次请求只能撤销一批改动' });
        }
        const result = await this.tasksService.undoLastChange(userId, change.batchKey);
        if (result?.done) {
          undoUsedThisTurn = true;
          if (result.batchCreatedAt) {
            result.batchCreatedAt = formatInTimezone(result.batchCreatedAt, user.timezone || 'Asia/Shanghai');
          }
        }
        return JSON.stringify(result);
      },
      {
        name: 'undo_last_change',
        description: '撤销上一次对话里对任务所做的整批修改（新增、修改、删除、目标拆解），把任务恢复到那次修改之前的状态。用户说「撤销刚才的修改」「撤销上一次修改」「把刚才改的改回去」等时调用；每次调用只撤销最近一批还没有撤销过的改动，同一轮对话里最多撤销一批。',
        schema: z.object({}),
      },
    );

    const syncCalendarTool = tool(
      async () => {
        return JSON.stringify({ done: true, message: '客户端会在本次对话结束后自动同步到系统日历，无需手动操作' });
      },
      {
        name: 'sync_calendar',
        description: '同步任务到手机系统日历。每次对话结束后客户端会自动执行，用户要求立即同步时调用此工具告知已安排',
        schema: z.object({}),
      },
    );

    const updateUserHabitTool = tool(
      async ({ content }) => {
        await this.usersService.appendPromptHabit(userId, content);
        return JSON.stringify({ done: true });
      },
      {
        name: 'update_user_habit',
        description: `记录用户透露的个人喜好、习惯或特殊情况，追加到用户档案中，以便未来更好地服务。
调用时机（严格限制，不要滥用）：
- 用户提到作息偏好（如"我不喜欢早起""我习惯午休"）
- 用户提到饮食/运动习惯（如"我在健身减脂""我不吃辣"）
- 用户提到工作/生活特殊情况（如"我有两个孩子要接送""我每周五下午不上班"）
- 用户明确表达对某类安排的偏好（如"我不喜欢任务排太满""健身时间我偏好晚上"）
不调用的情况：普通任务安排、时间查询、状态更新——这些不是"习惯"信息。`,
        schema: z.object({
          content: z.string().describe('要追加的习惯/喜好描述，简洁一句话，如："用户习惯晚上健身，不喜欢早起运动"'),
        }),
      },
    );

    /* 机器人、机械臂、摄像头三个工具已暂时注释掉（见文件开头的说明）。
    const controlRobotTool = tool(
      async ({ actions }: { actions: RobotAction[] }) => {
        return this.robotService.executeSequence(actions);
      },
      {
        name: 'control_robot',
        description: '控制机器人执行动作序列。支持 move（移动）、rotate（旋转）、wait（等待）、stop（停止）。动作按顺序执行，每步完成后自动停止再执行下一步。使用死路推算，move 单位为米，rotate 单位为度。',
        schema: z.object({
          actions: z.array(
            z.discriminatedUnion('type', [
              z.object({
                type: z.literal('move'),
                direction: z.enum(['forward', 'backward', 'left', 'right']),
                distance_m: z.number().positive().describe('移动距离（米）'),
              }),
              z.object({
                type: z.literal('rotate'),
                direction: z.enum(['left', 'right']),
                degrees: z.number().positive().max(360).describe('旋转角度（度）'),
              }),
              z.object({
                type: z.literal('wait'),
                duration_ms: z.number().positive().describe('等待时间（毫秒）'),
              }),
              z.object({
                type: z.literal('stop'),
              }),
            ])
          ).min(1).describe('按顺序执行的动作列表'),
        }),
      },
    );

    const controlArmTool = tool(
      async ({ joints, home, speed }: { joints?: Record<string, number>; home?: boolean; speed?: number }) => {
        const spd = speed ?? 500;
        if (home) return this.armService.home(spd);
        if (joints && Object.keys(joints).length > 0) return this.armService.moveJoints(joints, spd);
        return '请指定关节角度或 home: true';
      },
      {
        name: 'control_arm',
        description: '控制机器人机械臂。joints 指定各关节目标角度（度）：gripper 夹爪 0-90（0=夹紧，90=张开），base 底座旋转 ±180，shoulder 肩关节 ±90，elbow 肘关节 ±120，wrist_flex 腕部屈伸 ±90，wrist_roll 腕部旋转 ±180。speed 运动速度 100-3000（默认500）。home: true 回到初始位置。',
        schema: z.object({
          joints: z.object({
            base: z.number().min(-180).max(180).optional(),
            shoulder: z.number().min(-90).max(90).optional(),
            elbow: z.number().min(-120).max(120).optional(),
            wrist_flex: z.number().min(-90).max(90).optional(),
            wrist_roll: z.number().min(-180).max(180).optional(),
            gripper: z.number().min(0).max(90).optional(),
          }).optional(),
          home: z.boolean().optional(),
          speed: z.number().min(100).max(3000).optional(),
        }),
      },
    );

    const captureImageTool = tool(
      async () => this.cameraService.capture(),
      {
        name: 'capture_image',
        description: '用机器人的摄像头拍一张照片，返回图像供你分析。需要"看"现场环境、识别物体、确认位置时调用。',
        schema: z.object({}),
      },
    );
    */

    return [queryTasksTool, createTaskTool, updateTaskTool, deleteTaskTool, decomposeTaskTool, undoLastChangeTool, syncCalendarTool, updateUserHabitTool /*, controlRobotTool, controlArmTool, captureImageTool */];
  }

  buildSystemPrompt(user: User, language: Language = 'zh'): string {
    const { date, time } = formatNow(new Date(), user.timezone || 'Asia/Shanghai', language);
    return buildSystemPromptFor(
      {
        date,
        time,
        sleepStart: user.sleepStartTime,
        sleepEnd: user.sleepEndTime,
        workStart: user.workStartTime,
        workEnd: user.workEndTime,
        habit: user.userPromptHabit,
      },
      language,
    );
  }

  private outputTokensOf(response: AIMessageChunk): number {
    return (response as any).usage_metadata?.output_tokens ?? (response as any).llmOutput?.tokenUsage?.completionTokens ?? 0;
  }

  private extractText(content: AIMessageChunk['content']): string {
    if (typeof content === 'string') return content;
    if (Array.isArray(content))
      return (content as any[]).filter(c => c.type === 'text').map(c => c.text ?? '').join('');
    return '';
  }

  async *streamChat(
    user: User,
    userMessage: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
    sourceMessageId?: string | null,
  ): AsyncGenerator<string> {
    const tools = this.buildTools(user, sourceMessageId);
    const llmWithTools = this.llm.bindTools(tools);
    const systemPrompt = this.buildSystemPrompt(user);

    // 构建消息列表，贯穿整个 agentic loop
    const messages: (SystemMessage | HumanMessage | AIMessage | AIMessageChunk | ToolMessage)[] = [
      new SystemMessage(systemPrompt),
      ...history.slice(-20).map((m) =>
        m.role === 'user' ? new HumanMessage(m.content) : new AIMessage(m.content),
      ),
      new HumanMessage(userMessage),
    ];

    const MAX_ROUNDS = 10;
    // 这一轮（用户这条消息）里成功调用过多少次工具；为 0 时模型说「办好了」是不可信的
    let successfulToolCalls = 0;
    // 这一轮有没有调用过撤销工具（即使返回「没有可以撤销的修改」）；调用过就不再按撤销类说法纠正
    let undoCalledThisTurn = false;
    let correctionUsed = false;

    for (let round = 0; round < MAX_ROUNDS; round++) {
      const response = await llmWithTools.invoke(messages) as AIMessageChunk;
      messages.push(response);

      const hasCalls = response.tool_calls && response.tool_calls.length > 0;

      // 如果有文本内容，直接推给前端（中间思考过程也显示）
      const text = this.extractText(response.content);

      // 没动手却声称办好：这条回复不发给用户（也就不会存进聊天记录），先让模型真的去做；只纠正一次
      const claimsUndo = claimsUndoChange(text);
      const claimsOtherChange = CLAIM_PATTERNS.some((p) => p.test(text));
      const claimsWithoutAction = claimsOtherChange || (claimsUndo && !undoCalledThisTurn);
      if (!hasCalls && successfulToolCalls === 0 && claimsWithoutAction) {
        if (!correctionUsed) {
          correctionUsed = true;
          this.logger.warn(`模型没有调用工具就声称已办好，已要求它重做：${text.slice(0, 40).replace(/\s+/g, ' ')}`);
          messages.push(new HumanMessage(CORRECTION_PROMPT));
          continue;
        }
        this.logger.warn('纠正之后模型仍然没有调用工具，已如实告诉用户没有成功');
        yield `data: ${JSON.stringify({ type: 'text', content: HONEST_FAILURE_TEXT })}\n\n`;
        yield `data: ${JSON.stringify({ type: 'done', outputTokens: this.outputTokensOf(response) })}\n\n`;
        return;
      }
      if (text) {
        yield `data: ${JSON.stringify({ type: 'text', content: text })}\n\n`;
      }

      // 没有 tool call，说明 LLM 已经完成，退出循环
      if (!hasCalls) {
        yield `data: ${JSON.stringify({ type: 'done', outputTokens: this.outputTokensOf(response) })}\n\n`;
        return;
      }

      // 执行所有 tool calls，收集 ToolMessage
      const toolMessages: ToolMessage[] = [];
      for (const toolCall of response.tool_calls!) {
        const t = tools.find((t) => t.name === toolCall.name);
        let result = '工具执行失败';
        if (t) {
          try {
            result = await (t as any).invoke(toolCall.args);
            if (toolCall.name === 'undo_last_change') undoCalledThisTurn = true;
            if (toolSucceeded(result)) successfulToolCalls++;
            yield `data: ${JSON.stringify({ type: 'tool_result', tool: toolCall.name, result: toClientToolResult(result) })}\n\n`;
          } catch (e) {
            result = `工具执行出错: ${e}`;
            this.logger.error(`Tool ${toolCall.name} failed: ${e}`);
          }
        }
        // 图像结果用 image_url content block，让 Claude 可以"看"图
        if (result.startsWith(IMAGE_PREFIX) && result !== IMAGE_BUSY_RESULT) {
          const b64 = result.slice(IMAGE_PREFIX.length);
          toolMessages.push(new ToolMessage({
            content: [
              { type: 'text', text: '已拍摄照片：' },
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } },
            ] as any,
            tool_call_id: toolCall.id ?? toolCall.name,
          }));
        } else {
          toolMessages.push(new ToolMessage({ content: result, tool_call_id: toolCall.id ?? toolCall.name }));
        }
      }

      // 把 tool 结果加入消息链，下一轮 LLM 会看到结果再决定下一步
      messages.push(...toolMessages);
    }

    // Reached MAX_ROUNDS without a final non-tool response; emit done with 0 tokens
    yield `data: ${JSON.stringify({ type: 'done', outputTokens: 0 })}\n\n`;
  }
}
