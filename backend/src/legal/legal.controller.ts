import { Controller, Get, Post, Body } from '@nestjs/common';
import { LegalService } from './legal.service';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';

@Controller('legal')
export class LegalController {
  constructor(private readonly legalService: LegalService) {}

  @Public()
  @Get('terms')
  getTerms() {
    return this.legalService.getDocument('terms');
  }

  @Public()
  @Get('privacy')
  getPrivacy() {
    return this.legalService.getDocument('privacy');
  }

  @Public()
  @Get('version')
  getVersion() {
    return this.legalService.getVersion();
  }

  @Post('agree')
  agreeToTerms(@CurrentUser() user: User, @Body('version') version: string) {
    return this.legalService.agreeToTerms(user.id, version);
  }
}
