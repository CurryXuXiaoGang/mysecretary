import { Injectable } from '@nestjs/common';
import type { Localized, PluginProvider } from '../plugin.types';

/**
 * 插件市场不关心包里装的是什么：每一类包实现这一个接口，登记进 PackageKinds。
 * 'recipe' 是现在的自建插件，'remote' 是第三方接入。
 */
export interface PackageKind<P = unknown> {
  readonly kind: 'recipe' | 'remote';
  /** 检查一份插件包，不合格就抛，带原因 */
  parse(raw: unknown): P;
  /** 用这份包造出能用的插件 */
  toProvider(id: string, pkg: P): PluginProvider;
  /** 给审核的人看：会调用谁、发出去什么、全部提示词和说明文字 */
  reviewFacts(pkg: P): { label: Localized; text: string }[];
}

/** 已登记的包种类。各类在自己的构造函数里 register 自己 */
@Injectable()
export class PackageKinds {
  private readonly kinds = new Map<PackageKind['kind'], PackageKind>();

  register(kind: PackageKind): void {
    if (this.kinds.has(kind.kind)) throw new Error(`插件包种类 "${kind.kind}" 重复登记`);
    this.kinds.set(kind.kind, kind);
  }

  /** 没登记过的返回 undefined */
  get(kind: string): PackageKind | undefined {
    return this.kinds.get(kind as PackageKind['kind']);
  }
}
