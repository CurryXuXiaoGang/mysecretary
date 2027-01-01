import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Allow } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { currentLanguage } from '../i18n/language-context';
import { requirePeriod } from '../tasks/review-period';
import { User } from '../users/entities/user.entity';
import { ReviewAdviceService } from './review-advice.service';

// 全局校验开着 whitelist，没有装饰器的字段会被悄悄去掉，所以两个都要写 @Allow()
class WriteAdviceDto {
  // 交给 requirePeriod 查，写错时的原因才是用户的语言
  @Allow()
  period: unknown;

  // 页面上现在显示的那份的 writtenAt，原样带回来；没有显示着的就不带
  @Allow()
  seen?: unknown;
}

@ApiTags('复盘建议')
@ApiBearerAuth()
@Controller('review-advice')
export class ReviewAdviceController {
  constructor(private readonly reviewAdvice: ReviewAdviceService) {}

  @Get()
  @ApiOperation({ summary: '这一期（周、月、季、年）存着的建议；没写过时 advice 为空，outdated 为真表示写完以后数字变了' })
  @ApiQuery({ name: 'period', example: '2026-12' })
  async getAdvice(@CurrentUser() user: User, @Query('period') period: unknown) {
    return this.reviewAdvice.get(user, requirePeriod(period).key);
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: '让秘书按这一期的复盘数据写建议：调一次模型，按输出扣点并存下来；存着比 seen 更晚的一份时直接返回它，不写不扣；没有可写的 400，点数不够 402，上一份还在写 409，没写出来 502（不扣点）' })
  async writeAdvice(@CurrentUser() user: User, @Body() body: WriteAdviceDto) {
    return this.reviewAdvice.write(user, requirePeriod(body.period).key, body.seen, currentLanguage());
  }
}
