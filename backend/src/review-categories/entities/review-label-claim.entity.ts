import { Column, Entity, PrimaryColumn } from 'typeorm';

// 有一行就是这个用户正在归类；超过 2 分钟算失效
@Entity('review_label_claims')
export class ReviewLabelClaim {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ name: 'claimed_at', type: 'timestamptz' })
  claimedAt: Date;
}
