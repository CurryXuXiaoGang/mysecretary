import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

// 每个订单最多一条购买流水：入账逻辑本身已经保证恰好一次，这是数据库层面的第二道保险
@Index('uq_credit_tx_purchase_order', ['relatedOrderId'], { unique: true, where: `"reason" = 'purchase'` })
@Entity('credit_transactions')
export class CreditTransaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @Column({ type: 'bigint', name: 'delta_milli_points' })
  deltaMilliPoints: number; // 正=充值，负=消费

  @Column()
  reason: string; // 'purchase' | 'consume' | 'gift_new_user' | 'refund'

  @Column({ nullable: true, name: 'related_order_id' })
  relatedOrderId: string;

  @Column({ nullable: true, name: 'output_tokens' })
  outputTokens: number;

  @Column({ type: 'bigint', name: 'balance_after' })
  balanceAfter: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
