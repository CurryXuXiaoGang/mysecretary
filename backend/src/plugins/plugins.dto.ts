import { IsObject, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { PluginIcon, PluginManifest } from './plugin.types';

export type PluginSummaryDto = {
  id: string; name: string; icon: PluginIcon; intro: string;
  needsAccount: boolean; hasDailyCard: boolean; installed: boolean;
};

export type PluginDetailDto = PluginSummaryDto & {
  description: string; dataLocation: string; willDo: string[]; cannotDo: string[];
};

export function toSummary(m: PluginManifest, installed: boolean): PluginSummaryDto {
  return { id: m.id, name: m.name, icon: m.icon, intro: m.intro, needsAccount: m.needsAccount, hasDailyCard: m.hasDailyCard, installed };
}

export function toDetail(m: PluginManifest, installed: boolean): PluginDetailDto {
  return { ...toSummary(m, installed), description: m.description, dataLocation: m.dataLocation, willDo: m.willDo, cannotDo: m.cannotDo };
}

export class PluginActionDto {
  @IsString() @Length(1, 64)
  action!: string;

  // 字节大小（≤ 4 KB）在控制器层校验（Task 1.5 实现）
  @IsOptional() @IsObject()
  payload?: Record<string, unknown>;

  @IsOptional() @IsString() @MaxLength(2000)
  text?: string;
}
