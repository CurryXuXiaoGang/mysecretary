import { generateKeyPairSync } from 'crypto';
import { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { AnalyticsService } from '../analytics/analytics.service';
import { testAnalytics } from '../analytics/testing/analytics-stub';
import { CreditService } from '../billing/credit.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { LanguageFetch, LanguageSync } from '../session/language-sync';
import { NicknameFetch, NicknameSync } from '../session/nickname-sync';
import { SessionService } from '../session/session.service';
import { JwksFetch, TokenVerifier } from '../session/token-verifier';
import { TestAccountOwners } from '../test-account/test-account-owners';

// 测试里扮演登录服务：自己有一对密钥，秘书这边只拿公钥
export const LOGIN_URL = 'http://login.test';
export const PUBLIC_URL = 'http://secretary.test';
export const KID = 'test-key';

export function newKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    jwk: publicKey.export({ format: 'jwk' }) as object,
  };
}

export const loginKeys = newKeyPair();
export const jwks: JwksFetch = async () => ({ keys: [{ ...loginKeys.jwk, kid: KID }] });

export const sessionConfig = () => new ConfigService({ auth: { login_url: LOGIN_URL }, app: { public_url: PUBLIC_URL } });

export function signToken(
  claims: Record<string, unknown>,
  opts: { audience?: string; issuer?: string; expiresIn?: number; kid?: string; privatePem?: string } = {},
): string {
  return new JwtService().sign(
    { ...claims },
    {
      privateKey: opts.privatePem ?? loginKeys.privatePem,
      algorithm: 'RS256',
      keyid: opts.kid ?? KID,
      issuer: opts.issuer ?? LOGIN_URL,
      audience: opts.audience ?? 'curryxu',
      expiresIn: opts.expiresIn ?? 900,
    },
  );
}

export const tokenFor = (userId: string) => signToken({ sub: userId });

export const testNicknameSync = (ds: DataSource, fetcher: NicknameFetch = async () => Promise.reject(new Error('测试里没有登录服务'))) =>
  new NicknameSync(sessionConfig(), ds, fetcher);

export const testLanguageSync = (ds: DataSource, fetcher: LanguageFetch = async () => Promise.reject(new Error('测试里没有登录服务'))) =>
  new LanguageSync(sessionConfig(), ds, fetcher);

export interface TestSessionOptions {
  nicknames?: NicknameSync;
  languages?: LanguageSync;
  owners?: string[];
  credits?: Pick<CreditService, 'topUp'>;
  analytics?: AnalyticsService;
}

export function testSession(ds: DataSource, opts: TestSessionOptions = {}): SessionService {
  return new SessionService(
    new TokenVerifier(sessionConfig(), jwks),
    ds,
    (opts.credits ?? { topUp: async () => {} }) as CreditService,
    new TestAccountOwners(new ConfigService({ test_account: { owner_user_ids: opts.owners ?? [] } })),
    opts.nicknames ?? testNicknameSync(ds),
    opts.analytics ?? testAnalytics(ds),
    opts.languages ?? testLanguageSync(ds),
  );
}

// 线上同款的全局登录守卫，换成测试用的登录服务
export function testGuardProvider(ds: DataSource, opts: TestSessionOptions = {}): Provider {
  return {
    provide: APP_GUARD,
    useFactory: (reflector: Reflector) => new JwtAuthGuard(reflector, testSession(ds, opts), sessionConfig()),
    inject: [Reflector],
  };
}
