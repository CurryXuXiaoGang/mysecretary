import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { CreditService, NEW_USER_GIFT_POINTS } from '../billing/credit.service';
import { currentLanguage } from '../i18n/language-context';
import { t } from '../i18n/messages';
import { TestAccountOwners } from '../test-account/test-account-owners';
import { User } from '../users/entities/user.entity';
import { parseProfileName } from '../users/profile-name';
import { NicknameSync, parseNicknameRev } from './nickname-sync';
import { ACCESS_AUDIENCE, TokenVerifier } from './token-verifier';

export const TEST_ACCOUNT_HEADER = 'x-test-account';

export interface AccountRef {
  token: string;
  nicknameRev: number;
}

export interface Session {
  user: User;
  // 当前账户就是令牌本人、且令牌带 nickname_rev 时才有：只有这时能拿这个令牌去登录服务改昵称
  account?: AccountRef;
}

// HTTP 守卫和语音握手共用：访问令牌 -> 秘书里的资料（没有就建）
@Injectable()
export class SessionService {
  constructor(
    private readonly tokens: TokenVerifier,
    private readonly dataSource: DataSource,
    private readonly credits: CreditService,
    private readonly testAccountOwners: TestAccountOwners,
    private readonly nicknames: NicknameSync,
    private readonly analytics: AnalyticsService,
  ) {}

  async resolve(token: string, testHeader?: string): Promise<Session> {
    const claims = await this.tokens.verify(token, ACCESS_AUDIENCE);
    // 0 留给测试账户，登录服务不会分配它
    if (typeof claims.sub !== 'string' || !/^[1-9]\d{0,17}$/.test(claims.sub)) throw this.invalid();

    const nicknameRev = parseNicknameRev(claims.nickname_rev);
    const users = this.dataSource.getRepository(User);
    let user = await users.findOne({ where: { id: claims.sub } });
    if (!user) {
      await this.createProfile(claims.sub, claims.nickname, nicknameRev ?? 0);
      user = await users.findOneOrFail({ where: { id: claims.sub } });
    }
    // 只有注销会改秘书里的状态；改密和封禁靠访问令牌到期、续期被拒
    if (user.status !== 1) throw this.invalid();

    if (nicknameRev !== undefined) user = await this.followNickname(user, token, claims.nickname, nicknameRev);

    if (testHeader !== '1') return { user, account: nicknameRev === undefined ? undefined : { token, nicknameRev } };
    if (!this.testAccountOwners.includes(user.id)) throw this.testForbidden();
    const test = await users.findOne({ where: { isTest: true } });
    if (!test) throw this.testForbidden();
    return { user: test };
  }

  // 昵称以账号为准：次数更大的令牌才能改这份副本。只作用于令牌本人的资料
  private async followNickname(user: User, token: string, claim: unknown, rev: number): Promise<User> {
    const name = parseProfileName(claim);
    if (rev > user.nicknameRev && name !== null) {
      await this.nicknames.adopt(user.id, name, rev);
    } else if (rev === 0 && user.nicknameRev === 0 && !user.nickname && name !== null) {
      await this.nicknames.fillEmpty(user.id, name);
    } else {
      // 上线前两边不一样：以秘书的为准。不等它，原请求不受影响
      if (rev === 0 && user.nicknameRev === 0 && user.nickname && user.nickname !== name) {
        void this.nicknames.align(user.id, token, user.nickname);
      }
      return user;
    }
    // 没抢到写入的并发请求也要看到新值
    return this.dataSource.getRepository(User).findOneByOrFail({ id: user.id });
  }

  private invalid() {
    return new UnauthorizedException(t('auth.tokenInvalid'));
  }

  // 客户端看到这个 code 才退回自己的账户；别的 403（例如插件没安装）不带
  private testForbidden() {
    return new ForbiddenException({ statusCode: 403, message: t('testAccount.forbidden'), error: 'Forbidden', code: 'test_account_forbidden' });
  }

  // 建资料和赠点在同一个事务里；并发的首次请求只有插入成功的那个赠点
  private async createProfile(id: string, nickname: unknown, nicknameRev: number): Promise<void> {
    const isNew = await this.dataSource.transaction(async (em) => {
      const inserted = await em.query(
        'INSERT INTO users (id, nickname, nickname_rev, language) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING RETURNING id',
        [id, parseProfileName(nickname), nicknameRev, currentLanguage()],
      );
      if (inserted.length > 0) await this.credits.topUp(id, NEW_USER_GIFT_POINTS, 'gift_new_user', undefined, em);
      return inserted.length > 0;
    });
    if (isNew) void this.analytics.record(id, 'account_first_seen');
  }
}
