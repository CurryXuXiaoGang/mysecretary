import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { LegalDocument, LegalDocumentType } from './entities/legal-document.entity';
import { Language } from '../i18n/language';

// 改任何一份协议（中文或英文）的内容时，必须同时改另一种语言并升这个版本号：
// 四份文档共用它，已有数据库只有在某份文档的生效版本与它不一致时才会发布新版本，
// 并触发客户端的"重新确认协议"流程。只补发缺少的语言版本不需要升版本号。
export const LEGAL_CURRENT_VERSION = '2026-12-03';

const TYPES: LegalDocumentType[] = ['terms', 'privacy'];
const LANGUAGES: Language[] = ['zh', 'en'];

@Injectable()
export class LegalSeed implements OnModuleInit {
  constructor(
    @InjectRepository(LegalDocument)
    private readonly repo: Repository<LegalDocument>,
  ) {}

  async onModuleInit() {
    for (const language of LANGUAGES) {
      for (const type of TYPES) {
        const active = await this.repo.findOne({ where: { type, language, isActive: true } });
        if (active?.version === LEGAL_CURRENT_VERSION) continue;

        const htmlContent = fs.readFileSync(path.join(__dirname, 'seeds', `${type}.${language}.html`), 'utf8');
        await this.repo.manager.transaction(async (manager) => {
          await manager.update(LegalDocument, { type, language, isActive: true }, { isActive: false });
          await manager.insert(LegalDocument, { type, language, version: LEGAL_CURRENT_VERSION, htmlContent, isActive: true });
        });
      }
    }
  }
}
