import { Entity, PrimaryColumn, Column, Index } from 'typeorm';

// 用户自建插件的插件包，一行一个；package 读出来先过 checkRecipePackage 才能用
@Entity('user_plugins')
@Index('user_plugins_user_id_idx', ['userId'])
export class UserPlugin {
  @PrimaryColumn({ type: 'varchar', length: 10 })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ type: 'jsonb' })
  package: unknown;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
