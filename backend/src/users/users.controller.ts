import {
  Controller, Get, Patch, Delete, Body, HttpCode, Optional, Logger, BadRequestException, ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CurrentAccount, CurrentLanguageAccount, CurrentOwnerId, CurrentUser } from '../common/decorators/current-user.decorator';
import { AnalyticsService } from '../analytics/analytics.service';
import { UsersService, UpdateSettingsDto } from './users.service';
import { User } from './entities/user.entity';
import { toUserProfile } from './user-profile';
import { TestAccountOwners } from '../test-account/test-account-owners';
import { NicknameRejected, NicknameSync, NicknameUnavailable, SyncedNickname } from '../session/nickname-sync';
import type { AccountRef, LanguageAccountRef } from '../session/session.service';
import { LanguageRejected, LanguageSync, LanguageUnavailable, SyncedLanguage } from '../session/language-sync';
import type { Language } from '../i18n/language';
import { t } from '../i18n/messages';

@ApiTags('用户')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly nicknames: NicknameSync,
    private readonly languages: LanguageSync,
    private readonly analytics: AnalyticsService,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}

  @Get('me')
  @ApiOperation({ summary: '获取当前用户信息' })
  getMe(@CurrentUser() user: User, @CurrentLanguageAccount() languageAccount: LanguageAccountRef | undefined) {
    return this.profile(user, languageAccount);
  }

  private profile(user: User, languageAccount: LanguageAccountRef | undefined) {
    return toUserProfile(user, this.testAccountOwners?.includes(user.id) ?? false, languageAccount !== undefined);
  }

  @Patch('me/settings')
  @ApiOperation({ summary: '更新用户设置' })
  async updateSettings(
    @CurrentUser() user: User,
    @CurrentAccount() account: AccountRef | undefined,
    @CurrentLanguageAccount() languageAccount: LanguageAccountRef | undefined,
    @CurrentOwnerId() ownerId: string,
    @Body() dto: UpdateSettingsDto,
  ) {
    const { nickname, language, accountLanguage, ...rest } = dto;
    // 两个外部调用没法一起回滚
    if (nickname !== undefined && accountLanguage !== undefined) throw new BadRequestException(t('user.nicknameWithLanguage'));
    // 昵称和账号语言放在最前面：登录服务不答应时，这次请求什么都不改
    if (nickname !== undefined) {
      await this.saveNickname(user.id, nickname, account);
      if (nickname !== user.nickname) void this.analytics.record(user.id, 'setting_changed', { key: 'nickname' });
    }
    if (accountLanguage !== undefined) {
      await this.saveAccountLanguage(user, ownerId, accountLanguage, languageAccount);
    } else if (language !== undefined) {
      // 旧版客户端分不出是点的还是启动同步：账号选过的不盖、不记事件。测试账户里连主人一起写，否则下一次请求又抄回去
      await this.languages.saveLocal([user.id, ownerId], language, { onlyUnchosen: true });
    }
    const updated = await this.usersService.updateSettings(user.id, rest);
    if (accountLanguage !== undefined && updated.language !== user.language) {
      void this.analytics.record(user.id, 'setting_changed', { key: 'language' });
    }
    return { success: true, user: this.profile(updated, languageAccount) };
  }

  private async saveAccountLanguage(user: User, ownerId: string, language: Language, account?: LanguageAccountRef): Promise<void> {
    // 旧版登录服务：只写秘书、不动次数。测试账户里连主人一起写
    if (!account) return this.languages.saveLocal([user.id, ownerId], language, { onlyUnchosen: false });
    let synced: SyncedLanguage;
    try {
      synced = await this.languages.push(account.token, language);
    } catch (err) {
      if (err instanceof LanguageRejected) {
        throw new BadRequestException(err.body && typeof err.body === 'object' ? err.body : t('user.languageInvalid'));
      }
      if (!(err instanceof LanguageUnavailable)) throw err;
      this.logger.warn(`改语言时登录服务不可用 user=${ownerId}：${err.message}`);
      throw new ServiceUnavailableException(t('user.languageSyncFailed'));
    }
    // 次数不比库里大就不存，仍算成功
    if (synced.language) await this.languages.adopt(account.ownerId, synced.language, synced.languageRev);
    if (user.isTest) await this.languages.copyToTestAccount(account.ownerId);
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
