import {
  Controller, Get, Patch, Delete, Body, HttpCode, Optional, Logger, BadRequestException, ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CurrentAccount, CurrentUser } from '../common/decorators/current-user.decorator';
import { AnalyticsService } from '../analytics/analytics.service';
import { UsersService, UpdateSettingsDto } from './users.service';
import { User } from './entities/user.entity';
import { toUserProfile } from './user-profile';
import { TestAccountOwners } from '../test-account/test-account-owners';
import { NicknameRejected, NicknameSync, NicknameUnavailable, SyncedNickname } from '../session/nickname-sync';
import type { AccountRef } from '../session/session.service';
import { t } from '../i18n/messages';

@ApiTags('用户')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly nicknames: NicknameSync,
    private readonly analytics: AnalyticsService,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}

  @Get('me')
  @ApiOperation({ summary: '获取当前用户信息' })
  getMe(@CurrentUser() user: User) {
    return this.profile(user);
  }

  private profile(user: User) {
    return toUserProfile(user, this.testAccountOwners?.includes(user.id) ?? false);
  }

  @Patch('me/settings')
  @ApiOperation({ summary: '更新用户设置' })
  async updateSettings(@CurrentUser() user: User, @CurrentAccount() account: AccountRef | undefined, @Body() dto: UpdateSettingsDto) {
    const { nickname, ...rest } = dto;
    // 昵称放在最前面：登录服务不答应时，这次请求什么都不改
    if (nickname !== undefined) {
      await this.saveNickname(user.id, nickname, account);
      if (nickname !== user.nickname) void this.analytics.record(user.id, 'setting_changed', { key: 'nickname' });
    }
    const updated = await this.usersService.updateSettings(user.id, rest);
    return { success: true, user: this.profile(updated) };
  }

  private async saveNickname(userId: string, nickname: string, account?: AccountRef): Promise<void> {
    if (!account) return this.nicknames.saveLocal(userId, nickname);
    let synced: SyncedNickname;
    try {
      synced = await this.nicknames.push(account.token, nickname);
    } catch (err) {
      if (err instanceof NicknameRejected) {
        throw new BadRequestException(err.body && typeof err.body === 'object' ? err.body : t('user.nameInvalid'));
      }
      if (!(err instanceof NicknameUnavailable)) throw err;
      this.logger.warn(`改昵称时登录服务不可用 user=${userId}：${err.message}`);
      throw new ServiceUnavailableException(t('user.nicknameSyncFailed'));
    }
    // 次数不比库里大就不存（新令牌已经先带过来了），这次改名仍然算成功
    await this.nicknames.adopt(userId, synced.nickname, synced.nicknameRev);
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
}
