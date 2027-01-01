import { BadRequestException, Body, Controller, Get, Header, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { OwnerInsightsService } from './owner-insights.service';
import { OwnerTokenGuard } from './owner-token.guard';

const DAYS = ['7', '30', '90'];
const MAX_IDS = 50;
// 最多 18 位：再长可能超出 bigint
const ID_RE = /^(0|[1-9][0-9]{0,17})$/;

const isId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);

// 站长后台的「用户和概况」。账号编号只走请求体；这里不写任何日志
@Controller('internal/owner')
@Public()
@UseGuards(OwnerTokenGuard)
export class OwnerInsightsController {
  constructor(private readonly insights: OwnerInsightsService) {}

  @Get('overview')
  @Header('Cache-Control', 'no-store')
  overview(@Query('days') days: unknown = '30') {
    if (typeof days !== 'string' || !DAYS.includes(days)) throw new BadRequestException();
    return this.insights.overview(Number(days));
  }

  @Post('users')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  users(@Body() body: { ids?: unknown } | undefined) {
    const ids = body?.ids;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_IDS || !ids.every(isId)) throw new BadRequestException();
    return this.insights.users(ids);
  }

  @Post('user')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  user(@Body() body: { id?: unknown } | undefined) {
    const id = body?.id;
    if (!isId(id)) throw new BadRequestException();
    return this.insights.user(id);
  }
}
