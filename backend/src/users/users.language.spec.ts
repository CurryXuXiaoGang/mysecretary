import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource } from 'typeorm';
import { User } from './entities/user.entity';
import { UpdateSettingsDto, UsersService } from './users.service';
import type { NicknameSync } from '../session/nickname-sync';
import type { LanguageSync } from '../session/language-sync';
import { testLanguageSync, testNicknameSync } from '../testing/session';
import { UsersController } from './users.controller';
import { testAnalytics } from '../analytics/testing/analytics-app';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';

const ds: DataSource | null = await createTestDataSource([User]);

describe('UpdateSettingsDto.language', () => {
  it.each(['zh', 'en'])('接受 %s', async (language) => {
    expect(await validate(plainToInstance(UpdateSettingsDto, { language }))).toHaveLength(0);
  });

  it.each(['fr', 'zh-CN', '', 1])('拒绝 %j', async (language) => {
    const errors = await validate(plainToInstance(UpdateSettingsDto, { language }));
    expect(errors.map((e) => e.property)).toEqual(['language']);
  });

  it('不传 language 也合法', async () => {
    expect(await validate(plainToInstance(UpdateSettingsDto, {}))).toHaveLength(0);
  });
});

describe.skipIf(!ds)('用户语言', () => {
  let service: UsersService;

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE users RESTART IDENTITY CASCADE');
    service = new UsersService(ds!.getRepository(User), testAnalytics(ds!));
  });

  const createUser = () => ds!.getRepository(User).save(ds!.getRepository(User).create({ id: '7', nickname: 'a' }));

  it('新用户的语言默认是 zh', async () => {
    const user = await createUser();
    expect((await service.findById(user.id))!.language).toBe('zh');
  });

  const controller = () => new UsersController(service, testNicknameSync(ds!), testLanguageSync(ds!), testAnalytics(ds!));
  const save = async (dto: UpdateSettingsDto) => {
    const user = (await service.findById('7'))!;
    return (await controller().updateSettings(user, undefined, undefined, user.id, dto)).user;
  };

  it('更新语言只改语言，其余设置不变', async () => {
    const user = await createUser();
    const updated = await save({ language: 'en' });
    expect(updated.language).toBe('en');
    expect(updated.timezone).toBe(user.timezone);
    expect(updated.voiceReplyEnabled).toBe(user.voiceReplyEnabled);
  });

  it('不传 language 时不改语言', async () => {
    await createUser();
    await save({ language: 'en' });
    const updated = await save({ voiceReplyEnabled: false });
    expect(updated.language).toBe('en');
  });

  it('GET /users/me 返回 language', async () => {
    await createUser();
    await save({ language: 'en' });
    const user = (await service.findById('7'))!;
    const me = new UsersController(service, {} as NicknameSync, {} as LanguageSync, testAnalytics()).getMe(user, undefined);
    expect(me.language).toBe('en');
    expect(me.assistantName).toBe('小白');
    expect(me).not.toHaveProperty('email');
  });
});
