import { Column, Entity, PrimaryColumn } from 'typeorm';

// 按北京日历日的汇总，不含任何用户标识，长期保留
@Entity('usage_daily')
export class UsageDaily {
  @PrimaryColumn({ type: 'date' })
  day: string;

  @PrimaryColumn({ type: 'varchar', length: 40 })
  name: string;

  // 主键不能为空，没有平台的事件要写成一个固定的词
  @PrimaryColumn({ type: 'varchar', length: 10 })
  platform: string;

  @Column({ type: 'int' })
  events: number;

  @Column({ type: 'int' })
  users: number;
}
