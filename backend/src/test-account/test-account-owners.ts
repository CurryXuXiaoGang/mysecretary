import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// 能切换到测试账户的用户编号，来自配置项 test_account.owner_user_ids；没配或为空 = 功能对所有人关闭
@Injectable()
export class TestAccountOwners {
  private readonly ids: ReadonlySet<string>;

  constructor(config: ConfigService) {
    const raw = config.get<unknown>('test_account.owner_user_ids');
    const list = Array.isArray(raw) ? raw : [];
    this.ids = new Set(list.map((v) => String(v ?? '').trim()).filter((v) => v !== ''));
  }

  includes(userId: string): boolean {
    return this.ids.has(String(userId));
  }

  all(): string[] {
    return [...this.ids];
  }
}
