import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { CreditPackage } from './credit-package.entity';

@Entity('purchase_orders')
export class PurchaseOrder {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'user_id' })
  user: User;

  // 自定义金额的订单没有套餐
  @Column({ name: 'package_id', type: 'bigint', nullable: true })
  packageId: string | null;

  @ManyToOne(() => CreditPackage, { nullable: true })
  @JoinColumn({ name: 'package_id' })
  package: CreditPackage | null;

  // 在哪下的单：ios | android | web。查单和退款按它挑支付宝应用
  @Column({ type: 'varchar', length: 16 })
  platform: string;

  // apple_iap | alipay
  @Column({ type: 'varchar', length: 16, default: 'apple_iap' })
  channel: string;

  // Apple IAP transaction id 或支付宝的商户订单号 out_trade_no
  @Column({ name: 'channel_order_id', type: 'varchar', length: 128, nullable: true })
  channelOrderId: string | null;

  // 支付宝交易号（trade_no），付款确认后写入
  @Column({ name: 'trade_no', type: 'varchar', length: 64, nullable: true, unique: true })
  tradeNo: string | null;

  // 幂等键，防止重复发放
  @Column({ name: 'idempotency_key', type: 'varchar', length: 128, unique: true })
  idempotencyKey: string;

  // 1=pending, 2=paid, 3=closed（未付款关闭或失败）, 4=refunded
  @Column({ type: 'smallint', default: 1 })
  status: number;

  @Column({ name: 'amount_cents', type: 'int' })
  amountCents: number;

  @Column({ name: 'credit_count', type: 'int' })
  creditCount: number;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  // 未付款的订单在这个时间之后不能再支付
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ name: 'period_start', type: 'timestamptz', nullable: true })
  periodStart: Date | null;

  @Column({ name: 'period_end', type: 'timestamptz', nullable: true })
  periodEnd: Date | null;

  @Column({ name: 'raw_receipt', type: 'text', nullable: true })
  rawReceipt: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
