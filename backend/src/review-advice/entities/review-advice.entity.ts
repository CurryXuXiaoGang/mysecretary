import { Column, Entity, PrimaryColumn } from 'typeorm';

// 秘书按一个月的复盘数据写的建议，每人每月一份；重写时覆盖
@Entity('review_advices')
export class ReviewAdvice {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  // YYYY-MM
  @PrimaryColumn({ type: 'varchar', length: 7 })
  month: string;

  // 还没写成过时为空（占了位、没写出来）
  @Column({ type: 'text', nullable: true })
  body: string | null;

  // 写的时候用的数据的摘要，对不上就是数字变了
  @Column({ name: 'data_hash', type: 'varchar', length: 64, nullable: true })
  dataHash: string | null;

  @Column({ name: 'written_at', type: 'timestamptz', nullable: true })
  writtenAt: Date | null;

  // 正在写时是开始的时刻，写完、写失败都清空
  @Column({ name: 'claimed_at', type: 'timestamptz', nullable: true })
  claimedAt: Date | null;
}
