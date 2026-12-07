import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LegalDocument, LegalDocumentType } from './entities/legal-document.entity';
import { UsersService } from '../users/users.service';

@Injectable()
export class LegalService {
  constructor(
    @InjectRepository(LegalDocument)
    private readonly docRepo: Repository<LegalDocument>,
    private readonly usersService: UsersService,
  ) {}

  private findActive(type: LegalDocumentType) {
    return this.docRepo.findOne({ where: { type, isActive: true } });
  }

  async getDocument(type: LegalDocumentType) {
    const doc = await this.findActive(type);
    if (!doc) throw new NotFoundException(`No active ${type} document found`);
    return { version: doc.version, html: doc.htmlContent };
  }

  async getVersion() {
    const [terms, privacy] = await Promise.all([
      this.findActive('terms'),
      this.findActive('privacy'),
    ]);
    return {
      termsVersion: terms?.version ?? null,
      privacyVersion: privacy?.version ?? null,
    };
  }

  async agreeToTerms(userId: string, version: string) {
    const doc = await this.findActive('terms');
    if (!doc || doc.version !== version) {
      throw new BadRequestException('Invalid or outdated version');
    }
    await this.usersService.recordTermsConsent(userId, version);
    return { success: true };
  }
}
