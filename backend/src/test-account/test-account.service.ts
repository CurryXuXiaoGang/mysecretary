import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isUniqueViolation } from '../auth/email.util';
import { CreditService } from '../billing/credit.service';
import { User } from '../users/entities/user.entity';
import { TEST_ACCOUNT_NICKNAME } from './test-account.constants';

@Injectable()
export class TestAccountService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly credits: CreditService,
  ) {}

  // 第一次切换时创建；并发创建靠部分唯一索引兜底，输的一方重读已有的那一行
  async ensureAccount(owner: Pick<User, 'timezone' | 'language'>): Promise<User> {
    const existing = await this.userRepo.findOne({ where: { isTest: true } });
    if (existing) return existing;
    try {
      const created = await this.userRepo.save(
        this.userRepo.create({
          isTest: true,
          email: null,
          passwordHash: null,
          nickname: TEST_ACCOUNT_NICKNAME,
          timezone: owner.timezone,
          language: owner.language,
        }),
      );
      await this.credits.initNewUser(created.id);
      return created;
    } catch (err) {
      if (isUniqueViolation(err)) return this.userRepo.findOneOrFail({ where: { isTest: true } });
      throw err;
    }
  }
}
