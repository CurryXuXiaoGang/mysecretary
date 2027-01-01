import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { TasksService } from './tasks.service';
import { taskNotFound } from './task-errors';
import { periodOfDate, REVIEW_VIEWS, requirePeriod, type Period } from './review-period';
import { User } from '../users/entities/user.entity';
import { todayCN, dateToCN } from '../common/date.util';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { t } from '../i18n/messages';

class SetCompletionDto {
  @IsBoolean()
  completed: boolean;
}

class SetOutcomeDto {
  @IsIn([1, 2, 4])
  status: number;

  @IsOptional()
  @IsString()
  note?: string;
}

class ChangeGoalsDto {
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  add: string[];

  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  remove: string[];
}

// 编号不像编号的不拿去查库
function requireId(id: string): void {
  if (!/^\d{1,18}$/.test(id)) throw taskNotFound();
}

// 都不带是当月；只带 view 是那种视图的当前这一期；带 period 时视图看编号的格式，view 对不上的算写错
function reviewPeriod(view: unknown, period: unknown, today: string): Period {
  const wanted = REVIEW_VIEWS.find((v) => v === view);
  if (view !== undefined && !wanted) throw new BadRequestException(t('task.badMonth'));
  if (period === undefined) return periodOfDate(wanted ?? 'month', today);
  const parsed = requirePeriod(period);
  if (wanted && parsed.view !== wanted) throw new BadRequestException(t('task.badMonth'));
  return parsed;
}

@ApiTags('任务与日历')
@ApiBearerAuth()
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get('today')
  @ApiOperation({ summary: '获取当天日级别任务（打开App时调用）' })
  async getToday(@CurrentUser() user: User) {
    const today = todayCN(user.timezone);
    const tasks = await this.tasksService.getTodayTasks(user.id, today);
    return { date: today, tasks };
  }

  @Get('upcoming')
  @ApiOperation({ summary: '获取今天起30天内的日级别任务（用于日历同步）' })
  async getUpcoming(@CurrentUser() user: User) {
    const tz = user.timezone;
    const startDate = todayCN(tz);
    const endDate = dateToCN(new Date(Date.now() + 30 * 86400 * 1000), tz);
    const tasks = await this.tasksService.getUpcomingDailyTasks(user.id, startDate, endDate);
    return { startDate, endDate, tasks };
  }

  @Get('calendar-marks')
  @ApiOperation({ summary: '日历月视图打点数据' })
  @ApiQuery({ name: 'month', example: '2026-08' })
  async getCalendarMarks(@CurrentUser() user: User, @Query('month') month: string) {
    const marks = await this.tasksService.getCalendarMarks(user.id, month);
    return { month, marks };
  }

  // 要写在 :id 前面，不然 review 会被当成任务编号
  @Get('review')
  @ApiOperation({ summary: '按周、月、季、年复盘：安排和打勾的数量、各时段的打勾情况、延期最多的任务、这一期到期的目标，看当前这一期时还有之前、以后到期的目标' })
  @ApiQuery({ name: 'view', enum: REVIEW_VIEWS, required: false })
  @ApiQuery({ name: 'period', example: '2026-12', required: false, description: '周 2026W53、月 2026-12、季 2026-Q4、年 2026' })
  async getReview(@CurrentUser() user: User, @Query('view') view?: unknown, @Query('period') period?: unknown, @Query('focus') focus?: unknown) {
    const today = todayCN(user.timezone);
    return this.tasksService.getMonthlyReview(user.id, reviewPeriod(view, period, today).key, today, user.timezone, typeof focus === 'string' ? focus : undefined);
  }

  @Get('hierarchy')
  @ApiOperation({ summary: '获取某年的年/月/周层级结构' })
  @ApiQuery({ name: 'year', example: '2026' })
  async getHierarchy(@CurrentUser() user: User, @Query('year') year: string) {
    const tasks = await this.tasksService.getHierarchy(user.id, parseInt(year));
    return { year, tasks };
  }

  @Get()
  @ApiOperation({ summary: '查看某天事项列表' })
  @ApiQuery({ name: 'date', example: '2026-08-30' })
  async getByDate(@CurrentUser() user: User, @Query('date') date: string) {
    const tasks = await this.tasksService.getTasksByDate(user.id, date);
    return { date, tasks };
  }

  @Get(':id')
  @ApiOperation({ summary: '任务详情（含层级链路；日级任务带算在的目标和可选的目标，目标带算在它里面的事）' })
  async getById(@CurrentUser() user: User, @Param('id') id: string) {
    const task = await this.tasksService.getTaskDetail(user.id, id, user.timezone);
    if (!task) return { error: t('task.notFound') };
    return task;
  }

  @Patch(':id/completion')
  @ApiOperation({ summary: '勾选或取消勾选日级任务的完成状态（只改完成状态和完成时间）' })
  async setCompletion(@CurrentUser() user: User, @Param('id') id: string, @Body() body: SetCompletionDto) {
    if (!/^\d{1,18}$/.test(id)) throw new NotFoundException(t('task.notFound'));
    return this.tasksService.setDailyTaskCompletion(id, user.id, body.completed, user.timezone);
  }

  @Patch(':id/outcome')
  @ApiOperation({ summary: '记年、季、月、周目标的结果：1 未完成、2 达成、4 没做到（可带原因）' })
  async setOutcome(@CurrentUser() user: User, @Param('id') id: string, @Body() body: SetOutcomeDto) {
    requireId(id);
    await this.tasksService.setGoalOutcome(id, user.id, body.status, body.note, user.timezone);
    return { success: true };
  }

  @Patch(':id/goals')
  @ApiOperation({ summary: '把日级任务加到、移出目标：add、remove 是目标编号，整张单子不用传' })
  async changeGoals(@CurrentUser() user: User, @Param('id') id: string, @Body() body: ChangeGoalsDto) {
    requireId(id);
    await this.tasksService.changeTaskGoals(id, user.id, body.add, body.remove, user.timezone);
    return { success: true };
  }

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: '直接删除一条日级任务（年、月、周目标只能通过聊天删除）' })
  async deleteTask(@CurrentUser() user: User, @Param('id') id: string) {
    requireId(id);
    await this.tasksService.deleteDailyTask(id, user.id);
    return { success: true };
  }
}
