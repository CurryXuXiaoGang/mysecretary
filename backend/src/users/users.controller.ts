import { Controller, Get, Patch, Delete, Body, UseGuards, HttpCode, Optional, ForbiddenException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UsersService, UpdateSettingsDto } from './users.service';
import { User } from './entities/user.entity';
import { t } from '../i18n/messages';
import { currentLanguage } from '../i18n/language-context';
import { resolveAssistantName } from './assistant-name';
import { TestAccountOwners } from '../test-account/test-account-owners';

@ApiTags('用户')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}

  @Get('me')
  @ApiOperation({ summary: '获取当前用户信息' })
  getMe(@CurrentUser() user: User) {
    return this.profile(user);
  }

  // 返回给客户端的用户字段白名单：实体里的密码摘要、邮箱等不能带出去
  private profile(user: User) {
    return {
      id: user.id,
      nickname: user.nickname,
      avatarUrl: user.avatarUrl,
      assistantAvatar: user.assistantAvatar,
      userAvatar: user.userAvatar,
      timezone: user.timezone,
      language: user.language,
      assistantName: resolveAssistantName(user.assistantName, currentLanguage()),
      voiceReplyEnabled: user.voiceReplyEnabled,
      nightSummaryTime: user.nightSummaryTime,
      morningGreetingTime: user.morningGreetingTime,
      sleepStartTime: user.sleepStartTime,
      sleepEndTime: user.sleepEndTime,
      workStartTime: user.workStartTime,
      workEndTime: user.workEndTime,
      isTestAccount: user.isTest === true,
      canUseTestAccount: user.isTest !== true && (this.testAccountOwners?.includes(user.id) ?? false),
      createdAt: user.createdAt,
    };
  }

  @Patch('me/settings')
  @ApiOperation({ summary: '更新用户设置' })
  async updateSettings(@CurrentUser() user: User, @Body() dto: UpdateSettingsDto) {
    const updated = await this.usersService.updateSettings(user.id, dto);
    return { success: true, user: this.profile(updated) };
  }

  @Get('me/habit')
  @ApiOperation({ summary: '查看助手记住的习惯' })
  async getHabit(@CurrentUser() user: User) {
    return { habit: await this.usersService.getPromptHabit(user.id) };
  }

  @Delete('me/habit')
  @HttpCode(200)
  @ApiOperation({ summary: '清除助手记住的习惯' })
  async clearHabit(@CurrentUser() user: User) {
    await this.usersService.clearPromptHabit(user.id);
    return { success: true };
  }

  @Delete('me')
  @HttpCode(200)
  @ApiOperation({ summary: '注销账户' })
  async deactivate(@CurrentUser() user: User) {
    if (user.isTest) throw new ForbiddenException(t('testAccount.forbidden'));
    await this.usersService.deactivate(user.id);
    return { success: true, message: t('user.accountDeleted') };
  }
}
