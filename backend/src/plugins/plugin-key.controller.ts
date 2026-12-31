import { Body, Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { PluginConnectionService } from './plugin-connection.service';
import { toHttpException } from './plugin-errors';

@ApiTags('插件')
@ApiBearerAuth()
// 每次提交都会真的去调一次对方，按 IP 限流
@UseGuards(ThrottlerGuard)
@Controller('plugins')
export class PluginKeyController {
  constructor(private readonly connections: PluginConnectionService) {}

  @Post(':id/connection/key')
  @HttpCode(200)
  @ApiOperation({ summary: '填密钥连接第三方账号：先核对，通过才保存；返回里不带密钥' })
  async connectWithKey(
    @CurrentUser() user: User,
    @Param('id') id: string,
    // unknown：写成 string，全局管道会把数字、数组硬转成字符串
    @Body('key') key: unknown,
  ): Promise<{ connected: true }> {
    try {
      return await this.connections.connectWithKey(user, id, key);
    } catch (err) {
      throw toHttpException(err);
    }
  }
}
