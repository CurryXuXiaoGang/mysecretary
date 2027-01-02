import { Controller, HttpCode, Injectable, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { PluginAppService } from './plugin-app.service';
import { toHttpException } from './plugin-errors';

/** 按用户限频，不按 IP */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    return Promise.resolve(`user:${req.user.id}`);
  }
}

@ApiTags('插件')
@ApiBearerAuth()
@Controller('plugins')
export class PluginAppController {
  constructor(private readonly apps: PluginAppService) {}

  @Post(':id/connection/app')
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: '开始或接着两步连接（在用户自己的飞书里建应用再授权）' })
  async start(@CurrentUser() user: User, @Param('id') id: string) {
    try {
      return await this.apps.start(user, id);
    } catch (err) {
      throw toHttpException(err);
    }
  }

  @Post(':id/connection/app/check')
  @HttpCode(200)
  @ApiOperation({ summary: '查两步连接进行到哪了；问对方的频率由服务端管' })
  async check(@CurrentUser() user: User, @Param('id') id: string) {
    try {
      return await this.apps.check(user, id);
    } catch (err) {
      throw toHttpException(err);
    }
  }
}
