import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { CreditService } from './credit.service';
import { CreditPackage } from './entities/credit-package.entity';
import { PurchaseOrder } from './entities/purchase-order.entity';
import { QuotaUsageLog } from './entities/quota-usage-log.entity';
import { UserCredits } from './entities/user-credits.entity';
import { CreditTransaction } from './entities/credit-transaction.entity';
import { QuotaService } from '../chat/quota.service';
import { AlipayService } from './alipay/alipay.service';
import { AlipayOrdersService } from './alipay/alipay-orders.service';
import { OrderRefundService } from './alipay/order-refund.service';

@Module({
  imports: [TypeOrmModule.forFeature([CreditPackage, PurchaseOrder, QuotaUsageLog, UserCredits, CreditTransaction])],
  controllers: [BillingController],
  providers: [BillingService, CreditService, QuotaService, AlipayService, AlipayOrdersService, OrderRefundService],
  exports: [BillingService, CreditService, QuotaService, AlipayService, AlipayOrdersService, OrderRefundService],
})
export class BillingModule {}
