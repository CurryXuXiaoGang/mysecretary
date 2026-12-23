import { Controller, Post, Body, HttpCode, UseGuards, Optional } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import { IsIn, IsString, MaxLength } from 'class-validator';
import { AuthService } from './auth.service';
import { toAuthResponse } from './auth-response';
import { TestAccountOwners } from '../test-account/test-account-owners';
import { VerificationPurpose } from './entities/verification-code.entity';
import { Public } from '../common/decorators/public.decorator';
import { IsProfileName } from '../users/profile-name';

class SendCodeDto {
  @IsString() @MaxLength(320)
  email: string;

  @IsIn(['register', 'reset_password'])
  purpose: VerificationPurpose;
}

class RegisterDto {
  @IsString() @MaxLength(320)
  email: string;

  @IsString() @MaxLength(16)
  code: string;

  @IsString() @MaxLength(256)
  password: string;

  @IsProfileName()
  nickname: string;
}

class LoginDto {
  @IsString() @MaxLength(320)
  email: string;

  @IsString() @MaxLength(256)
  password: string;
}

class ResetPasswordDto {
  @IsString() @MaxLength(320)
  email: string;

  @IsString() @MaxLength(16)
  code: string;

  @IsString() @MaxLength(256)
  newPassword: string;
}

class RefreshTokenDto {
  @IsString()
  refreshToken: string;
}

// 限流在 auth.throttle.ts 里配置（带服务密钥的请求另有总上限）；refresh 和 logout 会被客户端并发调用，两个限流器都跳过
@ApiTags('认证')
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}

  @Public()
  @Post('email/send-code')
  @HttpCode(200)
  @ApiOperation({ summary: '发送邮箱验证码（注册 / 重置密码）' })
  sendCode(@Body() dto: SendCodeDto) {
    return this.authService.sendCode(dto.email, dto.purpose);
  }

  @Public()
  @Post('register')
  @ApiOperation({ summary: '邮箱 + 验证码 + 密码 + 昵称注册' })
  async register(@Body() dto: RegisterDto) {
    return toAuthResponse(await this.authService.register(dto.email, dto.code, dto.password, dto.nickname));
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: '邮箱 + 密码登录' })
  async login(@Body() dto: LoginDto) {
    const result = await this.authService.login(dto.email, dto.password);
    return toAuthResponse(result, { canUseTestAccount: this.testAccountOwners?.includes(result.user.id) ?? false });
  }

  @Public()
  @Post('password/reset')
  @HttpCode(200)
  @ApiOperation({ summary: '用邮箱验证码重置密码（不自动登录）' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.authService.resetPassword(dto.email, dto.code, dto.newPassword);
    return { success: true };
  }

  @Public()
  @SkipThrottle({ default: true, service: true })
  @Post('refresh')
  @ApiOperation({ summary: '刷新 access_token' })
  async refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refreshTokens(dto.refreshToken);
  }

  @Public()
  @SkipThrottle({ default: true, service: true })
  @Post('logout')
  @HttpCode(200)
  @ApiOperation({ summary: '登出（客户端清除 token 即可）' })
  logout() {
    return { success: true };
  }
}
