import { Controller, ForbiddenException, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { t } from '../i18n/messages';
import { User } from '../users/entities/user.entity';
import { toUserProfile } from '../users/user-profile';
import { TestAccountOwners } from './test-account-owners';
import { TestAccountService } from './test-account.service';

@ApiTags('测试账户')
@ApiBearerAuth()
@Controller('test-account')
export class TestAccountController {
  constructor(
    private readonly service: TestAccountService,
    private readonly owners: TestAccountOwners,
  ) {}

  @Post('switch')
  @HttpCode(200)
  @ApiOperation({ summary: '名单内的用户准备测试账户并取它的资料；之后请求带 X-Test-Account: 1' })
  async switchTo(@CurrentUser() user: User) {
    if (user.isTest || !this.owners.includes(user.id)) throw new ForbiddenException(t('testAccount.forbidden'));
    const account = await this.service.ensureAccount(user);
    return { user: toUserProfile(account, false) };
  }

  @Post('reset')
  @HttpCode(200)
  @ApiOperation({ summary: '清空测试账户的数据（只有测试账户自己能调用，不经过点数检查）' })
  async reset(@CurrentUser() user: User) {
    if (!user.isTest) throw new ForbiddenException(t('testAccount.forbidden'));
    await this.service.reset(user.id);
    return { success: true };
  }
}
