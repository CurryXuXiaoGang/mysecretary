import { Injectable } from '@nestjs/common';
import type { PluginBlock } from '../plugin-output';
import type { Localized, PluginProvider, PluginUserContext } from '../plugin.types';

/**
 * 插件市场不关心包里装的是什么：每一类包实现这一个接口，登记进 PackageKinds。
 * 'recipe' 是现在的自建插件，'remote' 是第三方接入。
 */
export interface PackageKind<P = unknown> {
  readonly kind: 'recipe' | 'remote';
  /**
   * 「申请上架」时取作者自己那份插件包。不是他的、不存在的，都返回 null。
   * 返回的包会存成快照、给审核的人看、给装的人用，里面不能有密钥：
   * 作者填的密钥留在账号连接那边，装的人各填各的。
   */
  source(userId: string, pluginId: string): Promise<unknown | null>;
  /** 检查一份插件包，不合格就抛，带原因 */
  parse(raw: unknown): P;
  /** 用这份包造出能用的插件 */
  toProvider(id: string, pkg: P): PluginProvider;
  /** external：外部服务那边写的，只进隔离的模型调用，上架时不查工具名 */
  /** 给审核的人看：会调用谁、发出去什么、全部提示词和说明文字 */
  /** inChat：这段文字从对话一开始就在秘书那里（不用等调用插件），审核页单独标出来 */
  reviewFacts(pkg: P): { label: Localized; text: string; inChat?: boolean; external?: boolean }[];

  // ── 下面三个可以不实现 ──
  /** 已经有上架版本时交新版：装过的人的数据会坏就抛，带原因 */
  checkUpgrade?(previous: P, next: P): void;
  /** 下架停用后留给装过的人的包：不带能力和作者写的话，只够看、删自己的数据。不实现则给一个空插件 */
  retire?(pkg: P): P;
  /** 审核页里试用，不保存任何东西。input 是审核人输入的材料，花的点记在他头上 */
  trial?(pkg: P, ctx: PluginUserContext, input?: string): Promise<{ blocks: PluginBlock[]; takesInput: boolean }>;
}

/** 已登记的包种类。各类在自己的构造函数里 register 自己 */
@Injectable()
export class PackageKinds {
  private readonly kinds = new Map<PackageKind['kind'], PackageKind>();

  register(kind: PackageKind): void {
    if (this.kinds.has(kind.kind)) throw new Error(`插件包种类 "${kind.kind}" 重复登记`);
    this.kinds.set(kind.kind, kind);
  }

  all(): PackageKind[] { return [...this.kinds.values()]; }

  /** 没登记过的返回 undefined */
  get(kind: string): PackageKind | undefined {
    return this.kinds.get(kind as PackageKind['kind']);
  }
}
