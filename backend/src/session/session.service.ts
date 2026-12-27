import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreditService, NEW_USER_GIFT_POINTS } from '../billing/credit.service';
import { currentLanguage } from '../i18n/language-context';
import { t } from '../i18n/messages';
import { TestAccountOwners } from '../test-account/test-account-owners';
import { User } from '../users/entities/user.entity';
import { parseProfileName } from '../users/profile-name';
import { ACCESS_AUDIENCE, TokenVerifier } from './token-verifier';

export const TEST_ACCOUNT_HEADER = 'x-test-account';

// HTTP 守卫和语音握手共用：访问令牌 -> 秘书里的资料（没有就建）
@Injectable()
export class SessionService {
  constructor(
    private readonly tokens: TokenVerifier,
    private readonly dataSource: DataSource,
    private readonly credits: CreditService,
    private readonly testAccountOwners: TestAccountOwners,
  ) {}

  async resolve(token: string, testHeader?: string): Promise<User> {
    const claims = await this.tokens.verify(token, ACCESS_AUDIENCE);
    // 0 留给测试账户，登录服务不会分配它
    if (typeof claims.sub !== 'string' || !/^[1-9]\d{0,17}$/.test(claims.sub)) throw this.invalid();

    const users = this.dataSource.getRepository(User);
    let user = await users.findOne({ where: { id: claims.sub } });
    if (!user) {
      await this.createProfile(claims.sub, claims.nickname);
      user = await users.findOneOrFail({ where: { id: claims.sub } });
    }
    // 只有注销会改秘书里的状态；改密和封禁靠访问令牌到期、续期被拒
    if (user.status !== 1) throw this.invalid();

    if (testHeader !== '1') return user;
    if (!this.testAccountOwners.includes(user.id)) throw this.testForbidden();
    const test = await users.findOne({ where: { isTest: true } });
    if (!test) throw this.testForbidden();
    return test;
  }

  private invalid() {
    return new UnauthorizedException(t('auth.tokenInvalid'));
  }

  // 客户端看到这个 code 才退回自己的账户；别的 403（例如插件没安装）不带
  private testForbidden() {
    return new ForbiddenException({ statusCode: 403, message: t('testAccount.forbidden'), error: 'Forbidden', code: 'test_account_forbidden' });
  }

  // 建资料和赠点在同一个事务里；并发的首次请求只有插入成功的那个赠点
  private async createProfile(id: string, nickname: unknown): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      const inserted = await em.query(
        'INSERT INTO users (id, nickname, language) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING RETURNING id',
        [id, parseProfileName(nickname), currentLanguage()],
      );
      if (inserted.length > 0) await this.credits.topUp(id, NEW_USER_GIFT_POINTS, 'gift_new_user', undefined, em);
    });
  }
}
