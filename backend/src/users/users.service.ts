import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { User } from './entities/user.entity';
import { IsBoolean, IsIn, IsOptional, IsString, ValidateIf } from 'class-validator';
import { IsProfileName } from './profile-name';
import { AI_AVATAR_IDS, USER_AVATAR_IDS } from './avatar-ids';

export class UpdateSettingsDto {
  @IsOptional() @IsString() nightSummaryTime?: string;
  @IsOptional() @IsString() morningGreetingTime?: string;
  @IsOptional() @IsBoolean() voiceReplyEnabled?: boolean;
  @IsOptional() @IsString() sleepStartTime?: string;
  @IsOptional() @IsString() sleepEndTime?: string;
  @IsOptional() @IsString() workStartTime?: string;
  @IsOptional() @IsString() workEndTime?: string;
  @IsOptional() @IsString() timezone?: string;
  // 旧版客户端的字段：只存秘书
  @ValidateIf((o: UpdateSettingsDto) => o.language !== undefined) @IsIn(['zh', 'en']) language?: 'zh' | 'en';
  // 用户在语言入口的选择：写进账号
  @ValidateIf((o: UpdateSettingsDto) => o.accountLanguage !== undefined) @IsIn(['zh', 'en']) accountLanguage?: 'zh' | 'en';
  // null 要和 undefined 区分开（IsOptional 会放过 null）：昵称和秘书名字都不能被清空
  @ValidateIf((o: UpdateSettingsDto) => o.nickname !== undefined) @IsProfileName() nickname?: string;
  @ValidateIf((o: UpdateSettingsDto) => o.assistantName !== undefined) @IsProfileName() assistantName?: string;
  @ValidateIf((o: UpdateSettingsDto) => o.assistantAvatar !== undefined) @IsIn(AI_AVATAR_IDS) assistantAvatar?: string;
  @ValidateIf((o: UpdateSettingsDto) => o.userAvatar !== undefined) @IsIn(USER_AVATAR_IDS) userAvatar?: string;
  @ValidateIf((o: UpdateSettingsDto) => o.usageStats !== undefined) @IsBoolean() usageStats?: boolean;
  // 引导页保存时带上。不能靠「保存过设置」判断：登录后的时区同步也走这个接口
  @IsOptional() @IsBoolean() onboardingCompleted?: boolean;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly analytics: AnalyticsService,
  ) {}

  async findById(id: string): Promise<User | null> {
    return this.userRepo.findOne({ where: { id } });
  }

  // 昵称和语言不在这里写：见 UsersController
  async updateSettings(userId: string, dto: Omit<UpdateSettingsDto, 'nickname' | 'language' | 'accountLanguage'>): Promise<User> {
    const patch = {
      ...(dto.nightSummaryTime !== undefined && { nightSummaryTime: dto.nightSummaryTime }),
      ...(dto.morningGreetingTime !== undefined && { morningGreetingTime: dto.morningGreetingTime }),
      ...(dto.voiceReplyEnabled !== undefined && { voiceReplyEnabled: dto.voiceReplyEnabled }),
      ...(dto.sleepStartTime !== undefined && { sleepStartTime: dto.sleepStartTime }),
      ...(dto.sleepEndTime !== undefined && { sleepEndTime: dto.sleepEndTime }),
      ...(dto.workStartTime !== undefined && { workStartTime: dto.workStartTime }),
      ...(dto.workEndTime !== undefined && { workEndTime: dto.workEndTime }),
      ...(dto.timezone !== undefined && { timezone: dto.timezone }),
      ...(dto.assistantName !== undefined && { assistantName: dto.assistantName }),
      ...(dto.assistantAvatar !== undefined && { assistantAvatar: dto.assistantAvatar }),
      ...(dto.userAvatar !== undefined && { userAvatar: dto.userAvatar }),
      ...(dto.usageStats !== undefined && { usageStats: dto.usageStats }),
      ...(dto.onboardingCompleted === true && { onboardedAt: new Date() }),
    };
    // 只改昵称或语言时这里是空对象，TypeORM 不接受空更新
    // 带 status 条件：PATCH 等登录服务时账号可能已注销，注销的资料不能再写
    if (Object.keys(patch).length > 0) {
      const before = await this.userRepo.findOne({ where: { id: userId } });
      // 关掉统计和删已有的使用记录同一个事务：不会显示关了却还留着
      await this.userRepo.manager.transaction(async (em) => {
        await em.update(User, { id: userId, status: 1 }, patch);
        if (dto.usageStats === false) await this.analytics.deleteFor([userId], em);
      });
      const after = await this.userRepo.findOne({ where: { id: userId } });
      // 只记真的变了的：登录后的时区同步也走这里，多数时候和原来一样
      for (const key of Object.keys(patch)) {
        if (key !== 'onboardedAt' && after?.[key] !== before?.[key]) void this.analytics.record(userId, 'setting_changed', { key });
      }
      return after;
    }
    return this.userRepo.findOne({ where: { id: userId } });
  }

  // 助手记住的习惯文字（没有就是空字符串）
  async getPromptHabit(userId: string): Promise<string> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    return user?.userPromptHabit ?? '';
  }

  // 整体清除，等同于从没记过；重复清除没有副作用
  async clearPromptHabit(userId: string): Promise<void> {
    await this.userRepo.update(userId, { userPromptHabit: null });
  }

  async appendPromptHabit(userId: string, newContent: string): Promise<void> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) return;
    const existing = user.userPromptHabit ?? '';
    const appended = existing ? `${existing}\n${newContent}` : newContent;
    await this.userRepo.update(userId, { userPromptHabit: appended });
  }
}
