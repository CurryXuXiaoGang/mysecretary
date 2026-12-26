import { describe, it, expect, vi, afterEach } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { jwks, loginKeys, newKeyPair, sessionConfig, signToken } from '../testing/session';
import { JwksFetch, TokenVerifier } from './token-verifier';

const verifier = (fetchJwks: JwksFetch = jwks) => new TokenVerifier(sessionConfig(), fetchJwks);
const status = (p: Promise<unknown>) => p.then(() => 200, (e: { getStatus(): number }) => e.getStatus());

describe('TokenVerifier', () => {
  afterEach(() => vi.useRealTimers());

  it('登录服务签的访问令牌通过，读出编号和昵称', async () => {
    await expect(verifier().verify(signToken({ sub: '7', nickname: '小明' }), 'curryxu')).resolves.toMatchObject({ sub: '7', nickname: '小明' });
  });

  it('过期不到 30 秒仍接受，超过就拒绝', async () => {
    expect(await status(verifier().verify(signToken({ sub: '7' }, { expiresIn: -10 }), 'curryxu'))).toBe(200);
    expect(await status(verifier().verify(signToken({ sub: '7' }, { expiresIn: -60 }), 'curryxu'))).toBe(401);
  });

  it('别人的私钥、受众不对、签发方不对、乱码：401', async () => {
    const v = verifier();
    for (const token of [
      signToken({ sub: '7' }, { privatePem: newKeyPair().privatePem }),
      signToken({ sub: '7' }, { audience: 'mysecretary-events' }),
      signToken({ sub: '7' }, { issuer: 'http://evil.test' }),
      'not-a-jwt',
    ]) {
      expect(await status(v.verify(token, 'curryxu'))).toBe(401);
    }
  });

  it('旧的 HS256 令牌和「拿公钥当 HS256 密钥」的伪造：401', async () => {
    const hs = (secret: string) =>
      new JwtService().sign({ sub: '7', iss: 'http://login.test', aud: 'curryxu' }, { secret, algorithm: 'HS256', keyid: 'test-key', expiresIn: 900 });
    expect(await status(verifier().verify(hs('default-secret'), 'curryxu'))).toBe(401);
    expect(await status(verifier().verify(hs(loginKeys.publicPem), 'curryxu'))).toBe(401);
  });

  it('公钥缓存着：之后公钥地址取不到也照常通过', async () => {
    const fetchJwks = vi.fn(jwks);
    const v = verifier(fetchJwks);
    await v.verify(signToken({ sub: '7' }), 'curryxu');
    fetchJwks.mockRejectedValue(new Error('down'));

    await expect(v.verify(signToken({ sub: '7' }), 'curryxu')).resolves.toBeTruthy();
    expect(fetchJwks).toHaveBeenCalledTimes(1);
  });

  it('从没取到过公钥：503；恢复后通过', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetchJwks = vi.fn<JwksFetch>().mockRejectedValueOnce(new Error('down')).mockImplementation(jwks);
    const v = verifier(fetchJwks);
    const token = signToken({ sub: '7' });

    expect(await status(v.verify(token, 'curryxu'))).toBe(503);
    expect(await status(v.verify(token, 'curryxu'))).toBe(503);
    vi.setSystemTime(Date.now() + 11_000);
    expect(await status(v.verify(token, 'curryxu'))).toBe(200);
    expect(fetchJwks).toHaveBeenCalledTimes(2);
  });

  it('登录服务换钥：遇到没见过的 kid 再取一次，且限频', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const next = newKeyPair();
    const fetchJwks = vi.fn(jwks);
    const v = verifier(fetchJwks);
    await v.verify(signToken({ sub: '7' }), 'curryxu');

    const rotated = signToken({ sub: '7' }, { kid: 'k2', privatePem: next.privatePem });
    fetchJwks.mockImplementation(async () => ({ keys: [{ ...next.jwk, kid: 'k2' }] }));
    expect(await status(v.verify(rotated, 'curryxu'))).toBe(401);
    vi.setSystemTime(Date.now() + 11_000);
    expect(await status(v.verify(rotated, 'curryxu'))).toBe(200);
    expect(fetchJwks).toHaveBeenCalledTimes(2);
  });

  it('同时到达的请求只拉一次公钥', async () => {
    const fetchJwks = vi.fn(jwks);
    const v = verifier(fetchJwks);
    await Promise.all([1, 2, 3].map(() => v.verify(signToken({ sub: '7' }), 'curryxu')));
    expect(fetchJwks).toHaveBeenCalledTimes(1);
  });
});
