import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { AccountPurgeService } from './account-purge.service';

export class UpdateSettingsDto {
  @IsOptional() @IsString() nightSummaryTime?: string;
  @IsOptional() @IsString() morningGreetingTime?: string;
  @IsOptional() @IsBoolean() voiceReplyEnabled?: boolean;
  @IsOptional() @IsString() sleepStartTime?: string;
  @IsOptional() @IsString() sleepEndTime?: string;
  @IsOptional() @IsString() workStartTime?: string;
  @IsOptional() @IsString() workEndTime?: string;
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsIn(['zh', 'en']) language?: 'zh' | 'en';
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly accountPurge: AccountPurgeService,
  ) {}

  async findById(id: string): Promise<User | null> {
    return this.userRepo.findOne({ where: { id } });
  }

  async updateSettings(userId: string, dto: UpdateSettingsDto): Promise<User> {
    await this.userRepo.update(userId, {
      ...(dto.nightSummaryTime !== undefined && { nightSummaryTime: dto.nightSummaryTime }),
      ...(dto.morningGreetingTime !== undefined && { morningGreetingTime: dto.morningGreetingTime }),
      ...(dto.voiceReplyEnabled !== undefined && { voiceReplyEnabled: dto.voiceReplyEnabled }),
      ...(dto.sleepStartTime !== undefined && { sleepStartTime: dto.sleepStartTime }),
      ...(dto.sleepEndTime !== undefined && { sleepEndTime: dto.sleepEndTime }),
      ...(dto.workStartTime !== undefined && { workStartTime: dto.workStartTime }),
      ...(dto.workEndTime !== undefined && { workEndTime: dto.workEndTime }),
      ...(dto.timezone !== undefined && { timezone: dto.timezone }),
      ...(dto.language !== undefined && { language: dto.language }),
    });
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

  // 注销：置为已注销并清除个人数据（订单和点数流水留作交易记录），同一个事务
  async deactivate(userId: string): Promise<void> {
    await this.accountPurge.purgeUser(userId);
  }

  async recordTermsConsent(userId: string, version: string): Promise<void> {
    await this.userRepo.update(userId, {
      termsVersion: version,
      termsAgreedAt: new Date(),
    });
  }
}
