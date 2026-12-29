import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

// 全库至多一个测试账户；迁移 2026-12-22-test-account.sql 在线上建同名索引
@Index('uq_users_single_test_account', ['isTest'], { unique: true, where: '"is_test" = true' })
@Entity('users')
export class User {
  // 编号来自登录服务（访问令牌的 sub），不自增；0 是测试账户
  @PrimaryColumn({ type: 'bigint' })
  id: string;

  // 账号昵称的副本，以登录服务为准（见 session/nickname-sync.ts）；可以为 NULL
  @Column({ type: 'varchar', length: 64, nullable: true })
  nickname: string | null;

  // 这份昵称对应账号的第几次修改（令牌里的 nickname_rev）；只增不减
  @Column({ name: 'nickname_rev', type: 'int', default: 0 })
  nicknameRev: number;

  // 用户给助手起的名字；NULL 表示使用默认名（见 assistant-name.ts）
  @Column({ name: 'assistant_name', type: 'varchar', length: 64, nullable: true })
  assistantName: string | null;

  @Column({ name: 'avatar_url', type: 'varchar', length: 255, nullable: true })
  avatarUrl: string;

  // 选中的预置头像编号（见 avatar-ids.ts）；NULL 表示没选过
  @Column({ name: 'assistant_avatar', type: 'varchar', length: 32, nullable: true })
  assistantAvatar: string | null;

  @Column({ name: 'user_avatar', type: 'varchar', length: 32, nullable: true })
  userAvatar: string | null;

  @Column({ type: 'varchar', length: 64, default: 'Asia/Shanghai' })
  timezone: string;

  @Column({ type: 'varchar', length: 5, default: 'zh' })
  language: 'zh' | 'en';

  // 账号语言的更新计数（令牌里的 language_rev），0 是账号没选过（见 session/language-sync.ts）
  @Column({ name: 'language_rev', type: 'int', default: 0 })
  languageRev: number;

  @Column({ name: 'night_summary_time', type: 'time', default: '21:00:00' })
  nightSummaryTime: string;

  @Column({ name: 'morning_greeting_time', type: 'time', default: '07:00:00' })
  morningGreetingTime: string;

  @Column({ name: 'voice_reply_enabled', type: 'boolean', default: true })
  voiceReplyEnabled: boolean;

  // 「使用数据统计」开关；关掉后不再存这个账号的任何使用记录（见 analytics/analytics.service.ts）
  @Column({ name: 'usage_stats', type: 'boolean', default: true })
  usageStats: boolean;

  @Column({ name: 'sleep_start_time', type: 'time', default: '23:00' })
  sleepStartTime: string;

  @Column({ name: 'sleep_end_time', type: 'time', default: '07:00' })
  sleepEndTime: string;

  @Column({ name: 'work_start_time', type: 'time', default: '09:00' })
  workStartTime: string;

  @Column({ name: 'work_end_time', type: 'time', default: '18:00' })
  workEndTime: string;

  @Column({ name: 'user_prompt_habit', type: 'text', nullable: true })
  userPromptHabit: string | null;

  // 1 = 正常, 2 = 已注销（封禁只在登录服务做）
  @Column({ type: 'smallint', default: 1 })
  status: number;

  // 测试账户只存在于秘书，名单内用户带 X-Test-Account 头进入
  // （第一次基础设置完成的时间见下面的 onboardedAt）
  @Column({ name: 'is_test', type: 'boolean', default: false })
  isTest: boolean;

  // 第一次基础设置完成的时间；NULL 表示还要走引导页
  @Column({ name: 'onboarded_at', type: 'timestamptz', nullable: true })
  onboardedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
