import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** new：还没通过过；listed：在市场里；delisted：作者下架；blocked：审核下架或作者注销 */
export type MarketState = 'new' | 'listed' | 'delisted' | 'blocked';

// 一行 = 一个作者的一份原件：市场上的那一版（package）和等审核的那一版（pending_*）
@Entity('market_plugins')
@Index('market_plugins_author_source_idx', ['authorId', 'sourceId'], { unique: true })
export class MarketPlugin {
  @PrimaryColumn({ type: 'varchar', length: 10 })
  id: string;

  @Column({ name: 'author_id', type: 'bigint', nullable: true })
  authorId: string | null;

  @Column({ name: 'source_id', type: 'varchar', length: 40 })
  sourceId: string;

  @Column({ type: 'varchar', length: 16 })
  kind: string;

  @Column({ type: 'varchar', length: 10, default: 'new' })
  state: MarketState;

  @Column({ type: 'jsonb', nullable: true })
  package: unknown;

  @Column({ name: 'author_name', type: 'varchar', length: 40, nullable: true })
  authorName: string | null;

  /** 包读不出来、停用后没有包时，列表里靠它认 */
  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'jsonb' })
  icon: { glyph: string; color: string };

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @Column({ name: 'block_reason', type: 'varchar', length: 200, nullable: true })
  blockReason: string | null;

  @Column({ name: 'pending_package', type: 'jsonb', nullable: true })
  pendingPackage: unknown;

  @Column({ name: 'pending_author_name', type: 'varchar', length: 40, nullable: true })
  pendingAuthorName: string | null;

  /** 每交一次加一：审核动作带着看到的那个数，对不上就什么都不改 */
  @Column({ name: 'pending_rev', type: 'int', default: 0 })
  pendingRev: number;

  @Column({ name: 'submitted_at', type: 'timestamptz', nullable: true })
  submittedAt: Date | null;

  @Column({ name: 'reject_reason', type: 'varchar', length: 200, nullable: true })
  rejectReason: string | null;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
