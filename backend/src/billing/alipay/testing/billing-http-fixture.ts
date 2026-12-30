import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { analyticsOff } from '../../../analytics/testing/analytics-stub';
import { setupApp } from '../../../app.setup';
import { User } from '../../../users/entities/user.entity';
import { BillingController } from '../../billing.controller';
import { BillingService } from '../../billing.service';
import { CreditService } from '../../credit.service';
import { CreditPackage } from '../../entities/credit-package.entity';
import { CreditTransaction } from '../../entities/credit-transaction.entity';
import { PurchaseOrder } from '../../entities/purchase-order.entity';
import { UserCredits } from '../../entities/user-credits.entity';
import { AlipayOrdersService } from '../alipay-orders.service';
import { OrderRefundService } from '../order-refund.service';
import { AlipayService } from '../alipay.service';
import { AlipaySettings, fakeConfig } from './alipay-test-kit';
import { testGuardProvider, tokenFor } from '../../../testing/session';

// 用线上同款的 HTTP 配置（setupApp）和真实的全局登录守卫起一个只含计费控制器的应用，数据库是测试库
export async function createBillingApp(ds: DataSource, mode: 'production' | 'dev_test' = 'production', settings?: AlipaySettings) {
  const config = fakeConfig(mode, settings) as ConfigService;
  const repo = (entity: Function) => ({ provide: getRepositoryToken(entity as never), useValue: ds.getRepository(entity as never) });

  const moduleRef = await Test.createTestingModule({
    controllers: [BillingController],
    providers: [
      BillingService,
      CreditService,
      AlipayOrdersService,
      OrderRefundService,
      AlipayService,
      { provide: ConfigService, useValue: config },
      { provide: DataSource, useValue: ds },
      repo(CreditPackage),
      repo(PurchaseOrder),
      repo(UserCredits),
      repo(CreditTransaction),
      repo(User),
      analyticsOff(ds),
      testGuardProvider(ds),
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);
  return {
    app,
    baseUrl: await app.getUrl(),
    orders: moduleRef.get(AlipayOrdersService),
    refunds: moduleRef.get(OrderRefundService),
    alipay: moduleRef.get(AlipayService),
    credit: moduleRef.get(CreditService),
    tokenFor,
  };
}
