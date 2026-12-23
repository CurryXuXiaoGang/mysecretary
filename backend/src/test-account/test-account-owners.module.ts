import { Module } from '@nestjs/common';
import { TestAccountOwners } from './test-account-owners';

// 只提供名单，不依赖别的模块，auth、users、plugins 都可以安全引入
@Module({ providers: [TestAccountOwners], exports: [TestAccountOwners] })
export class TestAccountOwnersModule {}
