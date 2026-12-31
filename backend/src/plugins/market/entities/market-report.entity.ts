import { Column, Entity, PrimaryColumn } from 'typeorm';

// 装的人反映的问题：每人每个插件只留最后一条
@Entity('market_reports')
export class MarketReport {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @PrimaryColumn({ name: 'market_id', type: 'varchar', length: 10 })
  marketId: string;

  @Column({ type: 'varchar', length: 200 })
  text: string;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
