import { Global, Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { TestAccountOwnersModule } from '../test-account/test-account-owners.module';
import { LanguageSync } from './language-sync';
import { NicknameSync } from './nickname-sync';
import { SessionService } from './session.service';
import { TokenVerifier } from './token-verifier';

@Global()
@Module({
  imports: [BillingModule, TestAccountOwnersModule],
  providers: [TokenVerifier, SessionService, NicknameSync, LanguageSync],
  exports: [TokenVerifier, SessionService, NicknameSync, LanguageSync],
})
export class SessionModule {}
