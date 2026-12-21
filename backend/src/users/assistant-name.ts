import { Language } from '../i18n/language';

export const DEFAULT_ASSISTANT_NAME: Record<Language, string> = { zh: '小白', en: 'Xiaobai' };

// 设置过的名字，否则当前语言的默认名；返回值永远不为空
export function resolveAssistantName(stored: string | null | undefined, language: Language): string {
  return stored && stored.trim() ? stored : DEFAULT_ASSISTANT_NAME[language];
}
