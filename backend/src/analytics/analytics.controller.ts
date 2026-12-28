import { BadRequestException, Body, Controller, HttpCode, HttpException, HttpStatus, Logger, Post, ServiceUnavailableException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { errorParts } from '../common/error.util';
import { User } from '../users/entities/user.entity';
import { AnalyticsService } from './analytics.service';
import { parseBatch } from './event-batch';
import { EventBatchLimiter } from './rate-limit';

@ApiTags('使用统计')
@ApiBearerAuth()
@Controller('events')
export class AnalyticsController {
  private readonly logger = new Logger(AnalyticsController.name);

  constructor(
    private readonly analytics: AnalyticsService,
    private readonly limiter: EventBatchLimiter,
  ) {}

  @Post()
  @HttpCode(204)
  @ApiOperation({ summary: '上报一批使用记录（界面动作）；清单外的事件和字段丢掉，不整批失败' })
  async receive(@CurrentUser() user: User, @Body() body: unknown): Promise<void> {
    if (!this.limiter.accept(user.id)) throw new HttpException('Too Many Requests', HttpStatus.TOO_MANY_REQUESTS);
    const batch = parseBatch(body, Date.now());
    if (!batch) throw new BadRequestException();
    try {
      await this.analytics.ingest(user.id, batch);
    } catch (err) {
      // 用户不受影响，客户端会留着再发，所以不打 ERROR
      this.logger.warn(`使用统计：一批 ${batch.events.length} 条没有存上：${errorParts(err).message}`);
      throw new ServiceUnavailableException();
    }
  }
}
