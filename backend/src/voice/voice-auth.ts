import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isSessionRevoked } from '../auth/session.util';
import { User } from '../users/entities/user.entity';

// 规则与 JwtAuthGuard 一致：令牌有效、用户存在、会话没有被撤销。
// WebSocket 握手不经过 Nest 的守卫，所以在这里单独做一遍。
@Injectable()
export class VoiceAuth {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  async authenticate(authorization: string | undefined): Promise<string | null> {
    if (!authorization?.startsWith('Bearer ')) return null;
    try {
      const secret = this.config.get<string>('jwt.secret', 'default-secret');
      const payload = this.jwt.verify(authorization.slice(7), { secret }) as { sub: string; iat?: number };
      const user = await this.users.findOne({ where: { id: payload.sub } });
      if (!user || isSessionRevoked(user, payload.iat)) return null;
      return user.id;
    } catch {
      return null;
    }
  }
}
