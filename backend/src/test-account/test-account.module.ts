import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { User } from '../users/entities/user.entity';
import { TestAccountController } from './test-account.controller';
import { TestAccountOwnersModule } from './test-account-owners.module';
import { TestAccountService } from './test-account.service';

@Module({
  imports: [TypeOrmModule.forFeature([User]), AuthModule, BillingModule, TestAccountOwnersModule],
  controllers: [TestAccountController],
  providers: [TestAccountService],
  exports: [TestAccountService],
})
export class TestAccountModule {}
