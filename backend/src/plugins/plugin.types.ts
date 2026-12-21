import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import type { Language } from '../i18n/language';

export const PLUGIN_PROVIDERS = Symbol('PLUGIN_PROVIDERS');

// 给用户看的文字都要有中文和英文，接口按请求语言取一种（见 plugin/catalog「插件文字的语言」）
export interface Localized { zh: string; en: string }

export function pick(text: Localized, language: Language): string {
  return text[language];
}

export interface PluginIcon { glyph: Localized; color: string }

export interface PluginManifest {
  id: string; name: Localized; icon: PluginIcon; intro: Localized; description: Localized;
  dataLocation: Localized; willDo: Localized[]; cannotDo: Localized[];
  needsAccount: boolean; hasDailyCard: boolean;
}

export interface PluginUserContext { userId: string; timezone: string; language: Language; now: Date }

export interface CapabilityResult { result: Record<string, unknown>; card?: unknown }

export interface PluginCapability {
  name: string;
  description: Localized;
  // 会不会改动数据（写第三方、改用户的东西）。true 的成功调用在「声称办好」检查里与任务修改工具同等对待
  changesData: boolean;
  schema: z.ZodObject<z.ZodRawShape>;
  invoke(ctx: PluginUserContext, args: Record<string, unknown>): Promise<CapabilityResult>;
}

export interface PluginActionRequest { action: string; payload?: Record<string, unknown>; text?: string }

export interface PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  isAvailableTo?(userId: string): boolean;
  getPage(ctx: PluginUserContext, name: string): Promise<unknown>;
  handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown>;
  dailyCard?(ctx: PluginUserContext): Promise<unknown>;
  onUninstall(userId: string, manager: EntityManager): Promise<void>;
}
