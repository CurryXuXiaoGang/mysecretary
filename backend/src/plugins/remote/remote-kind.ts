// 插件市场里的「remote」这一类插件包
import { Injectable } from '@nestjs/common';
import { currentLanguage } from '../../i18n/language-context';
import { MarketInvalidError } from '../market/market-errors';
import type { PackageKind } from '../market/package-kind';
// Nest 按构造函数参数的类型注入，必须值导入
import { PackageKinds } from '../market/package-kind';
import type { Localized } from '../plugin.types';
import { parseRemotePackage, RemotePackageError, remoteReviewFacts, retireRemote, sameEndpoint, type RemotePackage } from './remote-package';
import { remoteReason } from './remote-reasons';
import { RemotePluginsService } from './remote-plugins.service';
import type { RemoteProvider } from './remote.provider';

@Injectable()
export class RemoteKind implements PackageKind<RemotePackage> {
  readonly kind = 'remote';

  constructor(private readonly plugins: RemotePluginsService, kinds: PackageKinds) {
    kinds?.register(this);
  }

  source(userId: string, pluginId: string): Promise<unknown | null> {
    return this.plugins.sourceOf(userId, pluginId);
  }

  // 市场只把 MarketInvalidError 的原因给用户看，别的错误是 500
  parse(raw: unknown): RemotePackage {
    try {
      return parseRemotePackage(raw);
    } catch (err) {
      if (err instanceof RemotePackageError) throw new MarketInvalidError(remoteReason(err.reason));
      throw err;
    }
  }

  toProvider(id: string, pkg: RemotePackage): RemoteProvider {
    return this.plugins.installedProvider(id, pkg);
  }

  reviewFacts(pkg: RemotePackage): { label: Localized; text: string; inChat?: boolean; external?: boolean }[] {
    return remoteReviewFacts(pkg);
  }

  /** 新版审过后装了的人自动换过去：地址或密钥方式一变，他们填过的密钥就发到别处去了 */
  checkUpgrade(previous: RemotePackage, next: RemotePackage): void {
    // 下架时地址已经去掉了，没法核对是不是还发给原来那台
    const zh = currentLanguage() === 'zh';
    if (previous.retired) {
      throw new MarketInvalidError(zh
        ? '这个插件审核下架过，不能直接交新版；删掉以后重新建一个再交'
        : 'This plugin was taken down in review and cannot take a new version. Delete it, create a new one and submit that.');
    }
    if (!sameEndpoint(previous, next)) {
      throw new MarketInvalidError(zh
        ? '新版的服务地址和密钥方式要和旧版一样；要换地址请当新插件重新上架'
        : 'A new version must keep the same address and key type. To change them, publish it as a new plugin.');
    }
  }

  retire(pkg: RemotePackage): RemotePackage {
    return retireRemote(pkg);
  }
}
