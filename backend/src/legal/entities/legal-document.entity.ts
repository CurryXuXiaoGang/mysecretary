import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

export type LegalDocumentType = 'terms' | 'privacy';

@Entity('legal_documents')
export class LegalDocument {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ type: 'varchar', length: 10 })
  type: LegalDocumentType;

  @Column({ type: 'varchar', length: 5, default: 'zh' })
  language: 'zh' | 'en';

  @Column({ type: 'varchar', length: 20 })
  version: string;

  @Column({ name: 'html_content', type: 'text' })
  htmlContent: string;

  @Column({ name: 'is_active', type: 'boolean', default: false })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
