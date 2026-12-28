import { HttpException, Injectable } from '@nestjs/common';
import { SessionService } from '../session/session.service';

// 握手通过返回用户编号；拒绝时返回要回给客户端的 HTTP 状态
export type VoiceAuthResult = { userId: string } | { status: 401 | 403 | 503 };

// WebSocket 握手不经过 Nest 的守卫，所以在这里单独走一遍同一套会话解析。只认 Authorization 头，不认 Cookie。
@Injectable()
export class VoiceAuth {
  constructor(private readonly session: SessionService) {}

  async authenticate(authorization: string | undefined, testHeader?: string): Promise<VoiceAuthResult> {
    if (!authorization?.startsWith('Bearer ')) return { status: 401 };
    try {
      return { userId: (await this.session.resolve(authorization.slice(7), testHeader)).user.id };
    } catch (err) {
      const status = err instanceof HttpException ? err.getStatus() : 0;
      return { status: status === 401 || status === 403 ? status : 503 };
    }
  }
}
