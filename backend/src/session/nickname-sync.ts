import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { currentLanguage } from '../i18n/language-context';
import { parseProfileName } from '../users/profile-name';
import { loginUrl } from './auth-urls';

export type NicknameFetch = (url: string, init: RequestInit) => Promise<Response>;
export const NICKNAME_FETCH = Symbol('NICKNAME_FETCH');

export interface SyncedNickname {
  applied: boolean;
  nickname: string;
  nicknameRev: number;
}

// 登录服务说昵称不合规（400）；body 原样回给客户端
export class NicknameRejected extends Error {
  constructor(readonly body: unknown) {
    super('nickname rejected');
  }
}

// 其他一切失败：超时、连不上、别的状态码、看不懂的响应。消息里不放昵称和令牌
export class NicknameUnavailable extends Error {}

const SAVE_TIMEOUT_MS = 5_000;
const ALIGN_TIMEOUT_MS = 2_000;
const ALIGN_RETRY_MS = 60_000;
const MAX_REV = 2_147_483_647;

// 令牌和响应里的修改次数。没有这一项（旧版登录服务）和 0 是两回事
export function parseNicknameRev(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= MAX_REV ? raw : undefined;
}

// 昵称以登录服务为准，秘书存一份副本。所有写入都要求资料正常，注销过的写不回昵称
@Injectable()
export class NicknameSync {
  private readonly logger = new Logger(NicknameSync.name);
  private readonly url: string;
  private readonly fetcher: NicknameFetch;
  // 每个人下次允许对齐的时间。只在本进程内：发版时两个任务各调一次也无害（ifRev: 0）
  private readonly nextAlignAt = new Map<string, number>();

  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
    @Optional() @Inject(NICKNAME_FETCH) fetcher?: NicknameFetch,
  ) {
    this.url = `${loginUrl(config)}/api/auth/nickname/sync`;
    this.fetcher = fetcher ?? ((url, init) => fetch(url, init));
  }

  push(token: string, nickname: string): Promise<SyncedNickname> {
    return this.call(token, { nickname }, SAVE_TIMEOUT_MS);
  }

  // 上线前两边不一样的人，以秘书的为准。调用方不等它
  async align(userId: string, token: string, nickname: string): Promise<void> {
    if (Date.now() < (this.nextAlignAt.get(userId) ?? 0)) return;
    this.nextAlignAt.set(userId, Date.now() + ALIGN_RETRY_MS);
    try {
      const synced = await this.call(token, { nickname, ifRev: 0 }, ALIGN_TIMEOUT_MS);
      await this.saveSynced(userId, synced.nickname, synced.nicknameRev);
    } catch (err) {
      const rejected = err instanceof NicknameRejected;
      this.nextAlignAt.set(userId, rejected ? Infinity : Date.now() + ALIGN_RETRY_MS);
      this.logger.warn(`对齐昵称失败 user=${userId}：${(err as Error).message}`);
    }
  }

  adopt(userId: string, nickname: string, rev: number): Promise<void> {
    return this.write(userId, nickname, rev, 'AND is_test = false AND nickname_rev < $3');
  }

  // 允许相等：昵称和原来一样时返回的次数可能不变
  saveSynced(userId: string, nickname: string, rev: number): Promise<void> {
    return this.write(userId, nickname, rev, 'AND is_test = false AND nickname_rev <= $3');
  }

  fillEmpty(userId: string, nickname: string): Promise<void> {
    return this.write(userId, nickname, 0, 'AND is_test = false AND nickname_rev = $3 AND nickname IS NULL');
  }

  // 只存秘书：测试账户，以及登录服务还是旧版时
  async saveLocal(userId: string, nickname: string): Promise<void> {
    await this.dataSource.query('UPDATE users SET nickname = $2, updated_at = now() WHERE id = $1 AND status = 1', [userId, nickname]);
  }

  // condition 是上面几个固定的字符串，不含外来值
  private async write(userId: string, nickname: string, rev: number, condition: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE users SET nickname = $2, nickname_rev = $3, updated_at = now() WHERE id = $1 AND status = 1 ${condition}`,
      [userId, nickname, rev],
    );
  }

  private async call(token: string, body: { nickname: string; ifRev?: number }, timeoutMs: number): Promise<SyncedNickname> {
    let status: number;
    let data: unknown;
    try {
      const res = await this.fetcher(this.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept-Language': currentLanguage() },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = res.status;
      data = await res.json().catch(() => null);
    } catch (err) {
      throw new NicknameUnavailable((err as Error).name);
    }
    if (status === 400) throw new NicknameRejected(data);
    if (status < 200 || status >= 300) throw new NicknameUnavailable(`HTTP ${status}`);
    const { applied, nickname, nicknameRev } = (data ?? {}) as Record<string, unknown>;
    const name = parseProfileName(nickname);
    const rev = parseNicknameRev(nicknameRev);
    if (typeof applied !== 'boolean' || name === null || rev === undefined) throw new NicknameUnavailable('bad response');
    return { applied, nickname: name, nicknameRev: rev };
  }
}
