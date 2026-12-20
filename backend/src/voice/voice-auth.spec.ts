import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { VoiceAuth } from './voice-auth';

const SECRET = 'test-secret';
const jwt = new JwtService({ secret: SECRET });
const config = new ConfigService({ jwt: { secret: SECRET } });

type FakeUser = { id: string; email: string | null; status: number; passwordUpdatedAt: Date | null };
const activeUser: FakeUser = { id: 'u1', email: 'a@b.c', status: 1, passwordUpdatedAt: null };

function authWith(users: Record<string, FakeUser>) {
  const repo = { findOne: vi.fn(async ({ where }: { where: { id: string } }) => users[where.id] ?? null) };
  return new VoiceAuth(jwt, config, repo as never);
}
const bearer = (token: string) => `Bearer ${token}`;

describe('VoiceAuth.authenticate', () => {
  it('有效令牌返回用户 id', async () => {
    const token = jwt.sign({ sub: 'u1' }, { expiresIn: '1h' });
    expect(await authWith({ u1: activeUser }).authenticate(bearer(token))).toBe('u1');
  });

  it('缺少请求头、前缀不对、令牌是乱码：返回 null', async () => {
    const auth = authWith({ u1: activeUser });
    expect(await auth.authenticate(undefined)).toBeNull();
    expect(await auth.authenticate('Basic abc')).toBeNull();
    expect(await auth.authenticate('Bearer not-a-jwt')).toBeNull();
  });

  it('令牌过期或用别的密钥签发：返回 null', async () => {
    const auth = authWith({ u1: activeUser });
    expect(await auth.authenticate(bearer(jwt.sign({ sub: 'u1' }, { expiresIn: '-10s' })))).toBeNull();
    const forged = new JwtService({ secret: 'other' }).sign({ sub: 'u1' }, { expiresIn: '1h' });
    expect(await auth.authenticate(bearer(forged))).toBeNull();
  });

  it('用户不存在、被停用、没有邮箱：返回 null', async () => {
    const token = jwt.sign({ sub: 'u1' }, { expiresIn: '1h' });
    expect(await authWith({}).authenticate(bearer(token))).toBeNull();
    expect(await authWith({ u1: { ...activeUser, status: 0 } }).authenticate(bearer(token))).toBeNull();
    expect(await authWith({ u1: { ...activeUser, email: null } }).authenticate(bearer(token))).toBeNull();
  });

  it('令牌签发在最近一次改密之前：会话已被撤销，返回 null', async () => {
    const token = jwt.sign({ sub: 'u1' }, { expiresIn: '1h' });
    const changedLater = { ...activeUser, passwordUpdatedAt: new Date(Date.now() + 60_000) };
    expect(await authWith({ u1: changedLater }).authenticate(bearer(token))).toBeNull();
  });
});
