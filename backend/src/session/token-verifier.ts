import { Inject, Injectable, Logger, Optional, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createPublicKey, JsonWebKey } from 'crypto';
import { t } from '../i18n/messages';
import { loginUrl } from './auth-urls';

export type JwksFetch = (url: string) => Promise<{ keys: (JsonWebKey & { kid?: string })[] }>;
export const JWKS_FETCH = Symbol('JWKS_FETCH');

export const ACCESS_AUDIENCE = 'curryxu';
export const EVENTS_AUDIENCE = 'mysecretary-events';
export const OWNER_AUDIENCE = 'mysecretary-owner';

// 没见过的密钥编号最多每 10 秒去取一次，伪造的令牌不能让我们狂刷登录服务
const MIN_FETCH_INTERVAL_MS = 10_000;
const CLOCK_TOLERANCE_SECONDS = 30;

const fetchJson: JwksFetch = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Awaited<ReturnType<JwksFetch>>;
};

export interface TokenClaims {
  sub: string;
  nickname?: string;
  nickname_rev?: number;
  language?: string;
  language_rev?: number;
  jti?: string;
  type?: string;
  exp?: number;
}

// 只用公钥校验登录服务签发的 RS256 令牌；秘书没有私钥，签不出令牌
@Injectable()
export class TokenVerifier {
  private readonly logger = new Logger(TokenVerifier.name);
  private readonly jwt = new JwtService();
  private readonly issuer: string;
  private readonly fetchJwks: JwksFetch;
  private keys = new Map<string, string>();
  private lastFetchAt = 0;
  private lastFetchFailed = false;
  private fetching: Promise<void> | null = null;

  constructor(config: ConfigService, @Optional() @Inject(JWKS_FETCH) fetchJwks?: JwksFetch) {
    this.issuer = loginUrl(config);
    this.fetchJwks = fetchJwks ?? fetchJson;
  }

  // 令牌不对抛 401；需要的公钥取不到抛 503（客户端不能因此退出登录）
  async verify(token: string, audience: string): Promise<TokenClaims> {
    const header = this.jwt.decode<{ header?: { kid?: unknown; alg?: unknown } } | null>(token, { complete: true })?.header;
    if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string') throw this.invalid();
    const publicKey = await this.keyFor(header.kid);
    try {
      return this.jwt.verify<TokenClaims & object>(token, {
        publicKey,
        algorithms: ['RS256'],
        issuer: this.issuer,
        audience,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
      });
    } catch {
      throw this.invalid();
    }
  }

  private invalid() {
    return new UnauthorizedException(t('auth.tokenInvalid'));
  }

  private async keyFor(kid: string): Promise<string> {
    const cached = this.keys.get(kid);
    if (cached) return cached;
    if (this.fetching || Date.now() - this.lastFetchAt >= MIN_FETCH_INTERVAL_MS) await this.refresh();
    const found = this.keys.get(kid);
    if (found) return found;
    if (this.lastFetchFailed) throw new ServiceUnavailableException(t('auth.unavailable'));
    throw this.invalid();
  }

  // 同时到达的请求共用一次拉取。成功时整组替换，登录服务撤下的密钥随之失效
  private refresh(): Promise<void> {
    this.fetching ??= (async () => {
      try {
        const { keys } = await this.fetchJwks(`${this.issuer}/api/auth/jwks.json`);
        const next = new Map<string, string>();
        for (const jwk of keys) {
          if (jwk.kty !== 'RSA' || !jwk.kid) continue;
          next.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }).export({ type: 'spki', format: 'pem' }).toString());
        }
        this.keys = next;
        this.lastFetchFailed = false;
      } catch (err) {
        this.lastFetchFailed = true;
        this.logger.warn(`取登录服务公钥失败：${(err as Error).message}`);
      } finally {
        this.lastFetchAt = Date.now();
        this.fetching = null;
      }
    })();
    return this.fetching;
  }
}
