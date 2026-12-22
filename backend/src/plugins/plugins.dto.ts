import { IsObject, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { Language } from '../i18n/language';
import { pick, type ConnectionStatus, type PluginManifest } from './plugin.types';

export type PluginSummaryDto = {
  id: string; name: string; icon: { glyph: string; color: string }; intro: string;
  needsAccount: boolean; hasDailyCard: boolean; installed: boolean;
  /** 账号类插件按请求语言取 serviceName；非账号类插件为 null */
  serviceName: string | null;
  /** 账号类插件的连接状态；非账号类插件为 null */
  connection: ConnectionStatus | null;
};

export type PluginDetailDto = PluginSummaryDto & {
  description: string; dataLocation: string; willDo: string[]; cannotDo: string[];
};

export function toSummary(
  m: PluginManifest,
  installed: boolean,
  language: Language,
  extra?: { serviceName: string | null; connection: ConnectionStatus | null },
): PluginSummaryDto {
  return {
    id: m.id,
    name: pick(m.name, language),
    icon: { glyph: pick(m.icon.glyph, language), color: m.icon.color },
    intro: pick(m.intro, language),
    needsAccount: m.needsAccount,
    hasDailyCard: m.hasDailyCard,
    installed,
    serviceName: extra?.serviceName ?? null,
    connection: extra?.connection ?? null,
  };
}

export function toDetail(
  m: PluginManifest,
  installed: boolean,
  language: Language,
  extra?: { serviceName: string | null; connection: ConnectionStatus | null },
): PluginDetailDto {
  return {
    ...toSummary(m, installed, language, extra),
    description: pick(m.description, language),
    dataLocation: pick(m.dataLocation, language),
    willDo: m.willDo.map((x) => pick(x, language)),
    cannotDo: m.cannotDo.map((x) => pick(x, language)),
  };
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
