import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { LegalDocument, LegalDocumentType } from './entities/legal-document.entity';

// 改 seeds/*.html 的内容时必须同时改这个版本号：已有数据库只有在生效版本与它不一致时才会发布新版本，
// 并触发客户端的"重新确认协议"流程。
export const LEGAL_CURRENT_VERSION = '2026-12-03';

const TYPES: LegalDocumentType[] = ['terms', 'privacy'];

@Injectable()
export class LegalSeed implements OnModuleInit {
  constructor(
    @InjectRepository(LegalDocument)
    private readonly repo: Repository<LegalDocument>,
  ) {}

  async onModuleInit() {
    for (const type of TYPES) {
      const active = await this.repo.findOne({ where: { type, isActive: true } });
      if (active?.version === LEGAL_CURRENT_VERSION) continue;

      const htmlContent = fs.readFileSync(path.join(__dirname, 'seeds', `${type}.html`), 'utf8');
      await this.repo.manager.transaction(async (manager) => {
        await manager.update(LegalDocument, { type, isActive: true }, { isActive: false });
        await manager.insert(LegalDocument, {
          type,
          version: LEGAL_CURRENT_VERSION,
          htmlContent,
          isActive: true,
        });
      });
    }
  }
}
