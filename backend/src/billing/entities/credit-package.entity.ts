import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('credit_packages')
export class CreditPackage {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  code: string;

  @Column({ type: 'varchar', length: 128 })
  name: string;

  @Column({ name: 'credit_count', type: 'int' })
  creditCount: number;

  // 1=包月订阅, 2=单次购买
  @Column({ name: 'billing_type', type: 'smallint' })
  billingType: number;

  // 有效期天数（单次购买次数包用，包月不使用此字段）
  @Column({ name: 'validity_days', type: 'int', nullable: true })
  validityDays: number | null;

  @Column({ name: 'price_ios_cents', type: 'int' })
  priceIosCents: number;

  @Column({ name: 'price_android_cents', type: 'int' })
  priceAndroidCents: number;

  @Column({ name: 'ios_product_id', type: 'varchar', length: 128, nullable: true })
  iosProductId: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
