import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Language } from '../i18n/language';
import type { Localized, PluginAudience, PluginProvider } from './plugin.types';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { PluginNotFoundError } from './plugin-errors';
import { userGlyph } from './glyph';
import { TestAccountOwners } from '../test-account/test-account-owners';

const PLUGIN_ID_RE = /^[a-z0-9-]{1,40}$/;
const CAPABILITY_NAME_RE = /^[a-z][a-z0-9_]{0,30}$/;
const HAN_CHAR_RE = /^[一-鿿]$/;
const EN_GLYPH_RE = /^[A-Z]{1,2}$/;
// 只有一种语言的插件（自建、外部服务、练习计划）：用户可能填汉字也可能填字母

const LANGS = [['zh', '中文'], ['en', '英文']] as const;

type LangsArray = ReadonlyArray<readonly [string, string]>;

// 按 langs 只查指定语言；缺了报出插件编号、语言和字段
function checkLocalized(
  id: string,
  label: string,
  text: Localized | undefined,
  langs: LangsArray = LANGS,
): void {
  for (const [lang, langLabel] of langs) {
    const v = text?.[lang as keyof Localized];
    if (typeof v !== 'string' || v.trim() === '') {
      throw new Error(`插件 "${id}" 缺少${langLabel}${label}`);
    }
  }
}

function validateManifestTexts(p: PluginProvider, langs: LangsArray): void {
  const m = p.manifest;
  const id = m.id;
  const sl = m.singleLanguage;

  checkLocalized(id, '名字', m.name, langs);
  checkLocalized(id, '图标上的字', m.icon?.glyph, langs);
  checkLocalized(id, '简介', m.intro, langs);
  checkLocalized(id, '详细说明', m.description, langs);
  checkLocalized(id, '"数据存在哪"', m.dataLocation, langs);
  m.willDo.forEach((x, i) => checkLocalized(id, `"它会"第 ${i + 1} 条`, x, langs));
  m.cannotDo.forEach((x, i) => checkLocalized(id, `"它碰不到"第 ${i + 1} 条`, x, langs));

  if (!sl || sl === 'zh') {
    if (m.intro.zh.length > 30) {
      throw new Error(`插件 "${id}" 的中文简介超过 30 字（当前 ${m.intro.zh.length} 字）`);
    }
    if (!sl && !HAN_CHAR_RE.test(m.icon.glyph.zh)) {
      throw new Error(`插件 "${id}" 的中文图标上的字必须是一个汉字`);
    }
  }
  if (!sl || sl === 'en') {
    if (m.intro.en.length > 80) {
      throw new Error(`插件 "${id}" 的英文简介超过 80 个字符（当前 ${m.intro.en.length} 个）`);
    }
    if (!sl && !EN_GLYPH_RE.test(m.icon.glyph.en)) {
      throw new Error(`插件 "${id}" 的英文图标上的字必须是一到两个大写字母`);
    }
  }
  if (sl && userGlyph(m.icon.glyph[sl]) !== m.icon.glyph[sl]) {
    throw new Error(`插件 "${id}" 的图标上的字必须是一个汉字，或一到两个大写字母、数字`);
  }
}

// 登记检查；官方插件在启动时、自建插件在新建和编辑时都用它
export function validateProviders(providers: PluginProvider[]): void {
  const seenIds = new Set<string>();
  for (const p of providers) {
    const id = p.manifest.id;
    if (!PLUGIN_ID_RE.test(id)) {
      throw new Error(`插件 "${id}" 编号不合格：必须匹配 ^[a-z0-9-]{1,40}$`);
    }
    if (seenIds.has(id)) {
      throw new Error(`插件 "${id}" 编号重复`);
    }
    seenIds.add(id);

    const sl = p.manifest.singleLanguage as Language | undefined;
    const langs: LangsArray = sl ? LANGS.filter(([l]) => l === sl) : LANGS;

    validateManifestTexts(p, langs);

    if (p.manifest.needsAccount && !p.account) {
      throw new Error(`插件 "${id}" 声明了 needsAccount: true 但没有提供 account`);
    }
    if (!p.manifest.needsAccount && p.account) {
      throw new Error(`插件 "${id}" 有 account 但 needsAccount 不为 true`);
    }
    if (p.account) {
      checkLocalized(id, 'serviceName', p.account.serviceName);
    }
    if (p.capabilities.length > 6) {
      throw new Error(`插件 "${id}" 能力数量超过 6 项（当前 ${p.capabilities.length} 项）`);
    }
    for (const cap of p.capabilities) {
      if (!CAPABILITY_NAME_RE.test(cap.name)) {
        throw new Error(`插件 "${id}" 能力名 "${cap.name}" 不合格：必须匹配 ^[a-z][a-z0-9_]{0,30}$`);
      }
      if (typeof cap.changesData !== 'boolean') {
        throw new Error(`插件 "${id}" 能力 "${cap.name}" 没有声明会不会改动数据（changesData）`);
      }
      checkLocalized(id, `能力 "${cap.name}" 的说明`, cap.description, langs);
      for (const [lang, langLabel] of langs) {
        const len = cap.description[lang as keyof Localized].length;
        if (len > 200) {
          throw new Error(`插件 "${id}" 能力 "${cap.name}" 的${langLabel}说明超过 200 字（当前 ${len} 字）`);
        }
      }
    }
  }
}

@Injectable()
export class PluginRegistry {
  constructor(
    @Inject(PLUGIN_PROVIDERS) private readonly providers: PluginProvider[],
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {
    // u- 开头的编号留给用户自建插件，官方插件不能用，两类编号不会撞
    for (const p of providers) {
      if (/^[um]-/.test(p.manifest.id)) {
        throw new Error(`插件 "${p.manifest.id}" 编号不合格：u- 开头留给用户自建插件，m- 开头留给插件市场`);
      }
    }
    validateProviders(providers);
  }

  all(): PluginProvider[] { return this.providers; }

  // 测试账户能看到主人名单里任一人能看到的插件，不需要把它的编号手填进各插件自己的名单
  availableTo(audience: PluginAudience, isTestAccount = false): PluginProvider[] {
    if (isTestAccount) {
      const ownerIds = this.testAccountOwners?.all() ?? [];
      return this.providers.filter(p => !p.isAvailableTo
        || ownerIds.some(userId => p.isAvailableTo!({ ...audience, userId })));
    }
    return this.providers.filter(p => !p.isAvailableTo || p.isAvailableTo(audience));
  }

  // 不存在或对该用户不可用时抛 PluginNotFoundError
  getAvailable(id: string, audience: PluginAudience, isTestAccount = false): PluginProvider {
    const provider = this.availableTo(audience, isTestAccount).find(p => p.manifest.id === id);
    if (!provider) throw new PluginNotFoundError();
    return provider;
  }
}
