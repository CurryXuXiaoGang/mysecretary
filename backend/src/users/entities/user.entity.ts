import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  Index,
} from 'typeorm';

// 全库至多一个测试账户；迁移 2026-12-22-test-account.sql 在线上建同名索引
@Index('uq_users_single_test_account', ['isTest'], { unique: true, where: '"is_test" = true' })
@Entity('users')
export class User {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  // 微信登录已移除；旧账号保留这两列，新账号为 NULL
  @Column({ name: 'wechat_unionid', type: 'varchar', length: 64, unique: true, nullable: true })
  wechatUnionid: string | null;

  @Column({ name: 'wechat_openid', type: 'varchar', length: 64, nullable: true })
  wechatOpenid: string | null;

  // 存规范化（trim + 小写）后的邮箱；旧账号为 NULL
  @Column({ type: 'varchar', length: 254, unique: true, nullable: true })
  email: string | null;

  @Column({ name: 'password_hash', type: 'varchar', length: 255, nullable: true })
  passwordHash: string | null;

  // 重置密码的时间；签发时间早于它的 token 一律作废
  @Column({ name: 'password_updated_at', type: 'timestamptz', nullable: true })
  passwordUpdatedAt: Date | null;

  @Column({ name: 'failed_login_count', type: 'smallint', default: 0 })
  failedLoginCount: number;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  // 注册时由用户自己填写；2026-12-20 之前注册的账号这一列被迁移清空，为 NULL
  @Column({ type: 'varchar', length: 64, nullable: true })
  nickname: string | null;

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

  @Column({ name: 'night_summary_time', type: 'time', default: '21:00:00' })
  nightSummaryTime: string;

  @Column({ name: 'morning_greeting_time', type: 'time', default: '07:00:00' })
  morningGreetingTime: string;

  @Column({ name: 'voice_reply_enabled', type: 'boolean', default: true })
  voiceReplyEnabled: boolean;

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

  @Column({ name: 'terms_version', type: 'varchar', length: 20, nullable: true })
  termsVersion: string | null;

  @Column({ name: 'terms_agreed_at', type: 'timestamptz', nullable: true })
  termsAgreedAt: Date | null;

  // 1 = 正常, 2 = 已注销, 3 = 已封禁
  @Column({ type: 'smallint', default: 1 })
  status: number;

  // 测试账户：没有邮箱和密码，只能经 POST /test-account/switch 进入
  @Column({ name: 'is_test', type: 'boolean', default: false })
  isTest: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
