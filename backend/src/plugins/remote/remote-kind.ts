// 插件市场里的「remote」这一类插件包
import { Injectable } from '@nestjs/common';
import type { PackageKind } from '../market/package-kind';
// Nest 按构造函数参数的类型注入，必须值导入
import { PackageKinds } from '../market/package-kind';
import type { Localized } from '../plugin.types';
import { parseRemotePackage, remoteReviewFacts, retireRemote, sameEndpoint, type RemotePackage } from './remote-package';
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

  parse(raw: unknown): RemotePackage {
    return parseRemotePackage(raw);
  }

  toProvider(id: string, pkg: RemotePackage): RemoteProvider {
    return this.plugins.installedProvider(id, pkg);
  }

  reviewFacts(pkg: RemotePackage): { label: Localized; text: string; inChat?: boolean }[] {
    return remoteReviewFacts(pkg);
  }

  /** 新版审过后装了的人自动换过去：地址或密钥方式一变，他们填过的密钥就发到别处去了 */
  checkUpgrade(previous: RemotePackage, next: RemotePackage): void {
    // 下架时地址已经去掉了，没法核对是不是还发给原来那台
    if (previous.retired) throw new Error('审核下架过的不能直接交新版；删掉以后重新建一个再交');
    if (!sameEndpoint(previous, next)) throw new Error('新版的服务地址和密钥方式要和旧版一样；要换地址请当新插件重新上架');
  }

  retire(pkg: RemotePackage): RemotePackage {
    return retireRemote(pkg);
  }
}
