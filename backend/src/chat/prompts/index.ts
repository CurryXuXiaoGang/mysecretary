import { Language } from '../../i18n/language';
import { PromptContext } from './context';
import { buildEnSystemPrompt } from './system-prompt.en';
import { buildZhSystemPrompt } from './system-prompt.zh';

export { PromptContext, formatNow } from './context';

export function buildSystemPromptFor(ctx: PromptContext, language: Language): string {
  return language === 'en' ? buildEnSystemPrompt(ctx) : buildZhSystemPrompt(ctx);
}
