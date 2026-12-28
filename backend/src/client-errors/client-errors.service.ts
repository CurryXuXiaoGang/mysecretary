import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { ClientErrorDto } from './client-errors.dto';
import { ClientErrorLimiter } from './rate-limit';
import { formatStack, rewriteFrames, topAppFrame, WebSourceMaps } from './stack';

const CONTEXT = 'ClientCrash';

/** 把客户端上报记成错误分诊能认的一条 ERROR 日志 */
@Injectable()
export class ClientErrorsService {
  private readonly logger = new Logger();

  constructor(
    private readonly limiter: ClientErrorLimiter,
    private readonly maps: WebSourceMaps,
  ) {}

  report(dto: ClientErrorDto, ip: string): void {
    if (!this.limiter.accept(ip)) throw new HttpException('Too Many Requests', HttpStatus.TOO_MANY_REQUESTS);

    const { platform, type, page, appVersion, occurredAt } = dto;
    const frames = rewriteFrames(dto.frames, this.maps);
    // 首行参与分诊的指纹，次行不参与：页面和版本不同仍是同一个 Issue
    const message = `客户端崩溃 ${platform} ${type}\n版本 ${appVersion} / 页面 ${page} / 发生于 ${occurredAt}`;
    if (this.limiter.admitToday(`${platform} ${type} ${topAppFrame(frames)}`)) {
      this.logger.error(message, formatStack(frames), CONTEXT);
    } else {
      this.logger.warn(message, CONTEXT); // 分诊只看 ERROR，留名额给后端自己的错误
    }
  }
}
