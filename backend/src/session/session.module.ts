import { Global, Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { TestAccountOwnersModule } from '../test-account/test-account-owners.module';
import { SessionService } from './session.service';
import { TokenVerifier } from './token-verifier';

@Global()
@Module({
  imports: [BillingModule, TestAccountOwnersModule],
  providers: [TokenVerifier, SessionService],
  exports: [TokenVerifier, SessionService],
})
export class SessionModule {}
