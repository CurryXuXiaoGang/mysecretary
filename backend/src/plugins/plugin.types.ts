import type { EntityManager } from 'typeorm';
import type { z } from 'zod';

export const PLUGIN_PROVIDERS = Symbol('PLUGIN_PROVIDERS');

export interface PluginIcon { glyph: string; color: string }

export interface PluginManifest {
  id: string; name: string; icon: PluginIcon; intro: string; description: string;
  dataLocation: string; willDo: string[]; cannotDo: string[];
  needsAccount: boolean; hasDailyCard: boolean;
}

export interface PluginUserContext { userId: string; timezone: string; now: Date }

export interface CapabilityResult { result: Record<string, unknown>; card?: unknown }

export interface PluginCapability {
  name: string;
  description: string;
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
