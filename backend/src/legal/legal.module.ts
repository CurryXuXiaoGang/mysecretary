import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LegalDocument } from './entities/legal-document.entity';
import { LegalController } from './legal.controller';
import { LegalService } from './legal.service';
import { LegalSeed } from './legal.seed';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [TypeOrmModule.forFeature([LegalDocument]), UsersModule],
  controllers: [LegalController],
  providers: [LegalService, LegalSeed],
  exports: [LegalService],
})
export class LegalModule {}
