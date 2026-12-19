import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { buildAuthThrottleOptions } from './auth.throttle';
import { TRUSTED_CLIENT_IP_KEYS_CONFIG, TrustedClientIpResolver, parseTrustedClientIpKeys } from './trusted-client-ip';
import { VerificationCodeService } from './verification-code.service';
import { VerificationCode } from './entities/verification-code.entity';
import { User } from '../users/entities/user.entity';
import { BillingModule } from '../billing/billing.module';
import { EmailModule } from '../email/email.module';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      useFactory: (configService: ConfigService) => ({
        secret: configService.get<string>('jwt.secret', 'default-secret'),
      }),
      inject: [ConfigService],
    }),
    TypeOrmModule.forFeature([User, VerificationCode]),
    // 只有 AuthController 挂了 ThrottlerGuard，其他接口不受影响
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        buildAuthThrottleOptions(new TrustedClientIpResolver(parseTrustedClientIpKeys(config.get(TRUSTED_CLIENT_IP_KEYS_CONFIG)))),
    }),
    BillingModule,
    EmailModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, VerificationCodeService],
  exports: [AuthService, JwtModule, PassportModule, JwtStrategy],
})
export class AuthModule {}
