import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LegalDocument, LegalDocumentType } from './entities/legal-document.entity';
import { UsersService } from '../users/users.service';
import { currentLanguage } from '../i18n/language-context';
import { Language } from '../i18n/language';

@Injectable()
export class LegalService {
  constructor(
    @InjectRepository(LegalDocument)
    private readonly docRepo: Repository<LegalDocument>,
    private readonly usersService: UsersService,
  ) {}

  // 请求的语言还没有有效文档时回退中文：用户永远能看到一份协议
  private async findActive(type: LegalDocumentType, language: Language) {
    const wanted = await this.docRepo.findOne({ where: { type, language, isActive: true } });
    if (wanted || language === 'zh') return wanted;
    return this.docRepo.findOne({ where: { type, language: 'zh', isActive: true } });
  }

  async getDocument(type: LegalDocumentType, language: Language = currentLanguage()) {
    const doc = await this.findActive(type, language);
    if (!doc) throw new NotFoundException(`No active ${type} document found`);
    return { version: doc.version, html: doc.htmlContent, language: doc.language };
  }

  // 中英文档版本号恒相同，版本和同意都只看中文那份
  async getVersion() {
    const [terms, privacy] = await Promise.all([this.findActive('terms', 'zh'), this.findActive('privacy', 'zh')]);
    return {
      termsVersion: terms?.version ?? null,
      privacyVersion: privacy?.version ?? null,
    };
  }

  async agreeToTerms(userId: string, version: string) {
    const doc = await this.findActive('terms', 'zh');
    if (!doc || doc.version !== version) {
      throw new BadRequestException('Invalid or outdated version');
    }
    await this.usersService.recordTermsConsent(userId, version);
    return { success: true };
  }
}
