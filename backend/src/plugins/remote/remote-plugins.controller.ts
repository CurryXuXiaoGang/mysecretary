import {
  BadGatewayException, BadRequestException, Body, Controller, Delete, ForbiddenException, HttpCode, HttpException, HttpStatus,
  NotFoundException, Param, Post, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { currentLanguage } from '../../i18n/language-context';
import { t } from '../../i18n/messages';
import type { User } from '../../users/entities/user.entity';
import type { PluginChatCard } from '../plugin-output';
import { McpAuthError, McpUnavailableError } from './contracts';
import { RemotePackageError } from './remote-package';
import { remoteReason as reason } from './remote-reasons';
import { RemoteForbiddenError, RemoteKeyedUnavailableError, RemoteNoCreditsError, RemoteNoKeyStoreError, RemotePluginsService, type ListedTool } from './remote-plugins.service';
import { UnsafeAddressError } from './safe-fetch';

// 密钥不对不能回 401：客户端会当成登录失效
function toRemoteHttpException(err: unknown): unknown {
  const zh = currentLanguage() === 'zh';
  if (err instanceof RemoteForbiddenError) return new ForbiddenException({ message: zh ? '你还不能接外部服务' : "You can't connect external services yet" });
  if (err instanceof RemotePackageError) return new BadRequestException({ message: reason(err.reason) });
  if (err instanceof UnsafeAddressError) return new BadRequestException({ message: reason('url') });
  if (err instanceof McpAuthError) {
    return new BadRequestException({ message: zh ? '对方不认这个密钥' : 'The service rejected this key', code: 'REMOTE_KEY' });
  }
  if (err instanceof McpUnavailableError) {
    const message = err instanceof RemoteKeyedUnavailableError
      ? (zh ? '连不上这个服务，检查地址和密钥，或稍后再试' : "Couldn't reach the service. Check the address and key, or try later.")
      : (zh ? '连不上这个服务，检查地址，或稍后再试' : "Couldn't reach the service. Check the address or try later.");
    return new BadGatewayException({ message, code: 'REMOTE_UNREACHABLE' });
  }
  if (err instanceof RemoteNoKeyStoreError) return new BadRequestException({ message: zh ? '暂时不能保存密钥' : "Keys can't be saved right now" });
  if (err instanceof RemoteNoCreditsError) {
    return new HttpException({ message: t('recipe.noCredits'), code: 'INSUFFICIENT_CREDITS' }, HttpStatus.PAYMENT_REQUIRED);
  }
  return err;
}

@ApiTags('外部服务插件')
@ApiBearerAuth()
@UseGuards(ThrottlerGuard) // 这里会让服务器去访问用户填的地址，限一下频率
@Controller('plugins/remote')
export class RemotePluginsController {
  constructor(private readonly remote: RemotePluginsService) {}

  private async run<T>(job: () => Promise<T>): Promise<T> {
    try {
      return await job();
    } catch (err) {
      throw toRemoteHttpException(err);
    }
  }

  @Post('tools')
  @HttpCode(200)
  @ApiOperation({ summary: '列出对方服务提供的功能' })
  tools(@CurrentUser() user: User, @Body() body: unknown): Promise<{ tools: ListedTool[] }> {
    return this.run(() => this.remote.listTools(user, body));
  }

  @Post('try')
  @HttpCode(200)
  @ApiOperation({ summary: '试一次：真的调用对方并按用量扣点，不保存' })
  tryOnce(@CurrentUser() user: User, @Body() body: unknown): Promise<{ card: PluginChatCard }> {
    return this.run(() => this.remote.tryOnce(user, body, currentLanguage()));
  }

  @Post()
  @ApiOperation({ summary: '保存成自己的插件并装上' })
  create(@CurrentUser() user: User, @Body() body: unknown): Promise<{ id: string }> {
    return this.run(() => this.remote.create(user, body, currentLanguage()));
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: '删除：内容和密钥一起删（不看名单）' })
  async remove(@CurrentUser() user: User, @Param('id') id: string): Promise<void> {
    if (!(await this.remote.remove(id, user.id))) throw new NotFoundException(t('plugin.notFound'));
  }
}
