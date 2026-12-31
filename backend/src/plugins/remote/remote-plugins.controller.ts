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
import { RemoteForbiddenError, RemoteNoCreditsError, RemoteNoKeyStoreError, RemotePluginsService, type ListedTool } from './remote-plugins.service';
import { UnsafeAddressError } from './safe-fetch';

const reason = (key: string) => {
  const zh = currentLanguage() === 'zh';
  const texts: Record<string, [string, string]> = {
    url: ['地址要用 https 开头的公网地址', 'Use a public https address'],
    query: ['地址里不要带问号后面的部分。密钥请挪到密钥框，密钥方式选「写在网址里」', 'Leave out everything after “?”. Put the key in the key box and choose “In the address”.'],
    pathkey: ['地址路径里有一段像密钥，会被明文保存、上架后别人也能用，暂时不能接这种地址', "Part of the address looks like a key. It would be stored in plain text and shared if published, so this address can't be used yet."],
    mark: ['对方标明会改数据的功能，不能标成只是查', "A tool the service marks as changing data can't be marked read only"],
    param: ['参数名只能是字母、数字、下划线、点和横线', 'The parameter name may only use letters, numbers, _ . -'],
    name: ['名字要 1 到 12 个字', 'The name needs 1 to 12 characters'],
    glyph: ['图标上的字：中文一个汉字，英文一到两个大写字母', 'Icon letters: one or two capital letters'],
    color: ['请选一个颜色', 'Pick a colour'],
    tools: ['请选 1 到 5 个功能；对方可能改过了，重新列一次', 'Pick 1 to 5 tools; list them again if the service changed'],
    header: ['请求头名字不能用', "That header name can't be used"],
    key: ['请填密钥，不能有换行或中文', 'Enter the key (no line breaks or non-ASCII characters)'],
    message: ['写一句话再试', 'Write a sentence to try'],
    limit: ['最多接 10 个外部服务', 'You can connect at most 10 external services'],
  };
  const [zhText, enText] = texts[key] ?? ['填的内容不对', 'Something in the form is wrong'];
  return zh ? zhText : enText;
};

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
    return new BadGatewayException({ message: zh ? '连不上这个服务，检查地址，或稍后再试' : "Couldn't reach the service. Check the address or try later.", code: 'REMOTE_UNREACHABLE' });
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
