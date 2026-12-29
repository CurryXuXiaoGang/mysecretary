import { IncomingHttpHeaders } from 'http';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { errorParts } from '../common/error.util';
import { requestToken } from '../common/request-token';
import { publicUrl } from '../session/auth-urls';
import { SessionService, TEST_ACCOUNT_HEADER } from '../session/session.service';

// 握手通过返回用户编号；拒绝时返回要回给客户端的 HTTP 状态
export type VoiceAuthResult = { userId: string } | { status: 401 | 403 | 503 };

// WebSocket 握手不经过 Nest 的守卫，所以在这里单独走一遍同一套取令牌和会话解析。
// 握手虽然是 GET，用 Cookie 时也要看来源：浏览器不限制别的网站发起 WebSocket
@Injectable()
export class VoiceAuth {
  private readonly logger = new Logger(VoiceAuth.name);
  private readonly ownOrigin: string;

  constructor(private readonly session: SessionService, config: ConfigService) {
    this.ownOrigin = publicUrl(config);
  }

  // test 是地址参数 test 的值：浏览器不能给握手加请求头，网页用它进测试账户
  async authenticate(headers: IncomingHttpHeaders, test?: string): Promise<VoiceAuthResult> {
    try {
      const testHeader = (headers[TEST_ACCOUNT_HEADER] as string | undefined) ?? test;
      return { userId: (await this.session.resolve(requestToken(headers, this.ownOrigin), testHeader)).user.id };
    } catch (err) {
      const status = err instanceof HttpException ? err.getStatus() : 0;
      if (status === 401 || status === 403) return { status };
      // 网页看不到状态码，出了问题只能在这里查。不记请求头：里面有令牌
      this.logger.error(`语音握手没成：${errorParts(err).message}`);
      return { status: 503 };
    }
  }
}
