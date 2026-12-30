import { DataSource } from 'typeorm';
import { testAnalytics } from '../../../analytics/testing/analytics-stub';
import { User } from '../../../users/entities/user.entity';
import { CreditPackage } from '../../entities/credit-package.entity';
import { PurchaseOrder } from '../../entities/purchase-order.entity';
import { CreditTransaction } from '../../entities/credit-transaction.entity';
import { UserCredits } from '../../entities/user-credits.entity';
import { CreditService } from '../../credit.service';
import { AlipayService } from '../alipay.service';
import { AlipayOrdersService } from '../alipay-orders.service';
import { OrderRefundService } from '../order-refund.service';
import { AlipaySettings, fakeConfig, validSettings } from './alipay-test-kit';

export const ORDER_ENTITIES = [User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits];

export const PACKAGES = [
  { code: 'starter', name: '入门包', creditCount: 100, price: 100, sortOrder: 1 },
  { code: 'standard', name: '标准包', creditCount: 1200, price: 1000, sortOrder: 2 },
  { code: 'premium', name: '高级包', creditCount: 3000, price: 2500, sortOrder: 3 },
  { code: 'professional', name: '专业包', creditCount: 5000, price: 4000, sortOrder: 4 },
];

// 清空并写入 4 个套餐和一个用户，返回用户 id
export async function resetOrdersDb(ds: DataSource, email = 'a@example.com'): Promise<string> {
  await ds.query('TRUNCATE credit_transactions, user_credits, purchase_orders, credit_packages, users RESTART IDENTITY CASCADE');
  for (const p of PACKAGES) {
    await ds.query(
      `INSERT INTO credit_packages (code, name, credit_count, billing_type, price_ios_cents, price_android_cents, sort_order)
       VALUES ($1, $2, $3, 2, $4, $4, $5)`,
      [p.code, p.name, p.creditCount, p.price, p.sortOrder],
    );
  }
  const rows = await ds.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`);
  return String(rows[0].id);
}

export function buildServices(ds: DataSource, mode: 'production' | 'dev_test' = 'production', settings: AlipaySettings = validSettings(), analytics = testAnalytics(ds)) {
  const config = fakeConfig(mode, mode === 'dev_test' ? {} : settings);
  const alipay = new AlipayService(config);
  const credit = new CreditService(ds.getRepository(UserCredits), ds.getRepository(CreditTransaction), ds, analytics);
  const orders = new AlipayOrdersService(ds.getRepository(PurchaseOrder), ds.getRepository(CreditPackage), ds, credit, alipay, config, analytics);
  const refunds = new OrderRefundService(ds, credit, orders, alipay, config);
  return { alipay, credit, orders, refunds, config };
}

export interface PendingOrderOptions {
  outTradeNo?: string;
  amountCents?: number;
  credits?: number;
  expiresAt?: Date | null;
  createdAt?: Date;
  status?: number;
  channel?: string;
  platform?: string;
}

// 直接往库里放一个订单（绕过下单逻辑），用来测确认、关闭、对账
export async function insertOrder(ds: DataSource, userId: string, o: PendingOrderOptions = {}): Promise<PurchaseOrder> {
  const outTradeNo = o.outTradeNo ?? `ap${Math.random().toString(36).slice(2, 12)}`;
  const repo = ds.getRepository(PurchaseOrder);
  const saved = await repo.save(
    repo.create({
      userId,
      platform: o.platform ?? 'android',
      channel: o.channel ?? 'alipay',
      channelOrderId: outTradeNo,
      idempotencyKey: outTradeNo,
      status: o.status ?? 1,
      amountCents: o.amountCents ?? 500,
      creditCount: o.credits ?? 600,
      expiresAt: o.expiresAt === undefined ? new Date(Date.now() + 30 * 60 * 1000) : o.expiresAt,
    }),
  );
  if (o.createdAt) await ds.query('UPDATE purchase_orders SET created_at = $2 WHERE id = $1', [saved.id, o.createdAt]);
  return repo.findOneByOrFail({ id: saved.id });
}

export const orderRow = (ds: DataSource, id: string) => ds.getRepository(PurchaseOrder).findOneByOrFail({ id });
export const ledger = (ds: DataSource) => ds.getRepository(CreditTransaction).find({ order: { createdAt: 'ASC' } });
