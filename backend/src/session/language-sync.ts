import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import type { Language } from '../i18n/language';
import { currentLanguage } from '../i18n/language-context';
import { loginUrl } from './auth-urls';

export type LanguageFetch = (url: string, init: RequestInit) => Promise<Response>;
export const LANGUAGE_FETCH = Symbol('LANGUAGE_FETCH');

export interface SyncedLanguage {
  applied: boolean;
  // applied 为 false 且账号没选过时是 null
  language: Language | null;
  languageRev: number;
}

// 登录服务说请求不对（400）；body 原样回给客户端
export class LanguageRejected extends Error {
  constructor(readonly body: unknown) {
    super('language rejected');
  }
}

// 其他一切失败：超时、连不上、别的状态码、看不懂的响应。消息里不放令牌
export class LanguageUnavailable extends Error {}

const SAVE_TIMEOUT_MS = 5_000;
const MAX_REV = 2_147_483_647;

// 令牌和响应里的更新计数。没有这一项（旧版登录服务）和 0 是两回事
export function parseLanguageRev(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= MAX_REV ? raw : undefined;
}

// 令牌和响应里的语言只认这两个值，不做 Accept-Language 那种宽松解析
export function isLanguage(raw: unknown): raw is Language {
  return raw === 'zh' || raw === 'en';
}

// 账号语言以登录服务为准，秘书存一份副本。只有用户点选才写账号；所有写入都要求资料正常
@Injectable()
export class LanguageSync {
  private readonly url: string;
  private readonly fetcher: LanguageFetch;

  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
    @Optional() @Inject(LANGUAGE_FETCH) fetcher?: LanguageFetch,
  ) {
    this.url = `${loginUrl(config)}/api/auth/language/sync`;
    this.fetcher = fetcher ?? ((url, init) => fetch(url, init));
  }

  async push(token: string, language: Language): Promise<SyncedLanguage> {
    let status: number;
    let data: unknown;
    try {
      const res = await this.fetcher(this.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept-Language': currentLanguage() },
        body: JSON.stringify({ language }),
        signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
      });
      status = res.status;
      data = await res.json().catch(() => null);
    } catch (err) {
      throw new LanguageUnavailable((err as Error).name);
    }
    if (status === 400) throw new LanguageRejected(data);
    if (status < 200 || status >= 300) throw new LanguageUnavailable(`HTTP ${status}`);
    const { applied, language: saved, languageRev } = (data ?? {}) as Record<string, unknown>;
    const rev = parseLanguageRev(languageRev);
    // 只有没写成时账号语言才可能是空的
    const readable = isLanguage(saved) || (saved === null && applied === false);
    if (typeof applied !== 'boolean' || !readable || rev === undefined) throw new LanguageUnavailable('bad response');
    return { applied, language: saved as Language | null, languageRev: rev };
  }

  // 账号的值：只往大写，并发和晚到的回复都不能让次数变小。测试账户不走这里
  async adopt(userId: string, language: Language, rev: number): Promise<void> {
    await this.dataSource.query(
      'UPDATE users SET language = $2, language_rev = $3, updated_at = now() WHERE id = $1 AND status = 1 AND is_test = false AND language_rev < $3',
      [userId, language, rev],
    );
  }

  // 只写秘书、不动次数。onlyUnchosen：账号选过（次数大于 0）的副本不许被盖掉
  async saveLocal(userIds: string[], language: Language, { onlyUnchosen }: { onlyUnchosen: boolean }): Promise<void> {
    await this.dataSource.query(
      `UPDATE users SET language = $2, updated_at = now() WHERE id = ANY($1::bigint[]) AND status = 1${onlyUnchosen ? ' AND language_rev = 0' : ''}`,
      [userIds, language],
    );
  }

  // 测试账户的语言和次数一直跟主人那行。不比大小：几个主人共用一个测试账户
  async copyToTestAccount(ownerId: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE users t SET language = o.language, language_rev = o.language_rev, updated_at = now()
         FROM users o
        WHERE o.id = $1 AND t.is_test = true AND t.status = 1
          AND (t.language, t.language_rev) IS DISTINCT FROM (o.language, o.language_rev)`,
      [ownerId],
    );
  }
}
