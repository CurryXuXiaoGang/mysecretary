import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { isSessionRevoked } from '../../auth/session.util';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { setUserLanguage } from '../../i18n/language-context';
import { t } from '../../i18n/messages';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers['authorization'] as string;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException(t('auth.missingAuthHeader'));
    }
    const token = authHeader.slice(7);
    try {
      const secret = this.configService.get<string>('jwt.secret', 'default-secret');
      const payload = this.jwtService.verify(token, { secret }) as { sub: string; iat?: number };
      const user = await this.userRepo.findOne({ where: { id: payload.sub } });
      if (!user || isSessionRevoked(user, payload.iat)) throw new UnauthorizedException();
      request.user = user;
      setUserLanguage(user.language);
      return true;
    } catch {
      throw new UnauthorizedException(t('auth.tokenInvalid'));
    }
  }
}
