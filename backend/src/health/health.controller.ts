import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator';

// 给负载均衡器 / ECS 用的存活检查：不鉴权、不依赖数据库或任何外部服务，数据库挂了也不能让它返回非 200，
// 否则平台会把本来健康的进程反复杀掉重启。
@ApiTags('运维')
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  @ApiOperation({ summary: '存活检查（无需登录，不查数据库）' })
  check() {
    return { status: 'ok' };
  }
}
