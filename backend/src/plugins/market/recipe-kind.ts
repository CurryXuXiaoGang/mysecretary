import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
// Nest 按构造函数参数的类型注入，这几个类必须值导入
import { CreditService } from '../../billing/credit.service';
import { dateToCN } from '../../common/date.util';
import { currentLanguage } from '../../i18n/language-context';
import { dailyHours } from '../goal-plans/plan-schedule';
import type { Language } from '../../i18n/language';
import { scheduleText } from '../recipes/recipe-remind';
import { UserPlugin } from '../recipes/entities/user-plugin.entity';
import { previewScenes, type RecipeScene } from '../recipes/recipe-preview';
import { RECIPE_CHAT_MODEL, runAuthorPrompt, type RecipeModel } from '../recipes/recipe-model';
import { checkRecipePackage, type RecipePackage } from '../recipes/recipe-package';
import { RecipeRecordsService } from '../recipes/recipe-records.service';
import { RecipeProvider } from '../recipes/recipe.provider';
import { lockedFieldIssues } from '../recipes/user-plugins.service';
import type { PluginBlock } from '../plugin-output';
import type { Localized, PluginUserContext } from '../plugin.types';
import { MarketInvalidError } from './market-errors';
import { mt } from './market-texts';
import { PackageKinds, type PackageKind } from './package-kind';
import { retireRecipe } from './recipe-retire';

const L = (zh: string, en: string): Localized => ({ zh, en });
/** 审核页里我们自己补的几个字，跟审核人的界面语言走 */
const say = (zh: string, en: string) => (currentLanguage() === 'zh' ? zh : en);
const FIELD_TYPE = { text: L('文字', 'text'), number: L('数字', 'number'), boolean: L('是否', 'yes/no'), choice: L('选项', 'choice') };

const ACTION_LABEL = {
  add_record: L('记一条', 'Add a record'),
  show_recent: L('看最近记的', 'Show recent records'),
  ask_model: L('让 AI 帮忙写', 'Ask AI to write'),
  suggest_tasks: L('让 AI 建议任务', 'Ask AI to suggest tasks'),
};

/** 自建插件这一类包 */
@Injectable()
export class RecipePackageKind implements PackageKind<RecipePackage> {
  readonly kind = 'recipe' as const;

  constructor(
    @InjectRepository(UserPlugin) private readonly repo: Repository<UserPlugin>,
    private readonly records: RecipeRecordsService,
    private readonly credits: CreditService,
    @Inject(RECIPE_CHAT_MODEL) private readonly model: RecipeModel,
    kinds: PackageKinds,
  ) {
    kinds.register(this);
  }

  async source(userId: string, pluginId: string): Promise<unknown | null> {
    if (!pluginId.startsWith('u-')) return null;
    return (await this.repo.findOneBy({ id: pluginId, userId }))?.package ?? null;
  }

  parse(raw: unknown): RecipePackage {
    const language = (raw as { language?: unknown } | null)?.language === 'en' ? 'en' : 'zh';
    const check = checkRecipePackage(raw, language, currentLanguage());
    if (!check.ok) throw new MarketInvalidError(check.issues[0].reason);
    return check.pkg;
  }

  toProvider(id: string, pkg: RecipePackage): RecipeProvider {
    // 主人一栏留空：市场插件不按主人决定谁能用
    return new RecipeProvider(id, '', pkg, { records: this.records, credits: this.credits, model: this.model });
  }

  checkUpgrade(previous: RecipePackage, next: RecipePackage): void {
    const [issue] = lockedFieldIssues(previous.record?.fields ?? [], next.record?.fields ?? [], currentLanguage());
    if (!issue) return;
    const lost = previous.record!.fields.find(f => !next.record?.fields.some(n => n.key === f.key && n.type === f.type
      && (f.options ?? []).every(o => n.options?.includes(o))));
    throw new MarketInvalidError(mt('locked', currentLanguage(), { label: lost?.label ?? '' }));
  }

  retire(pkg: RecipePackage): RecipePackage {
    return retireRecipe(pkg);
  }

  reviewFacts(pkg: RecipePackage): Array<{ label: Localized; text: string; inChat?: boolean }> {
    const facts: Array<{ label: Localized; text: string; inChat?: boolean }> = [];
    const add = (label: Localized, text: string | undefined) => { if (text) facts.push({ label, text }); };
    // 进系统提示词和工具说明的那几样
    const chat = (label: Localized, text: string | undefined) => { if (text) facts.push({ label, text, inChat: true }); };
    const usesModel = pkg.abilities.some(a => a.prompt) || pkg.daily?.source === 'model';

    chat(L('名字', 'Name'), pkg.name);
    add(L('图标上的字', 'Icon'), pkg.icon.glyph);
    chat(L('简介', 'Intro'), pkg.intro);
    add(L('会调用谁、发出去什么', 'What it calls and sends'), usesModel
      ? say('只用我们的模型服务。发出去的是下面的提示词、用户说的话，设置了带记录的还有他自己的记录。',
        'Only our AI model service. It gets the prompts below, what the user says and, where set, their own records.')
      : say('不调用任何外部服务。', 'No outside service.'));
    // 能记一条的，记录项的名字、单位、选项写在工具的参数说明里
    (pkg.abilities.some(a => a.action === 'add_record') ? chat : add)(L('记什么', 'What it records'), pkg.record?.fields
      .map(f => [f.label, FIELD_TYPE[f.type][currentLanguage()], f.unit, f.options?.join('/')].filter(Boolean).join(' · ')).join('\n'));
    for (const a of pkg.abilities) {
      add(L('能做什么', 'Ability'), ACTION_LABEL[a.action][currentLanguage()]);
      chat(L('什么时候用', 'When to use'), a.when);
      add(L('例句', 'Example'), a.example);
      add(L('给 AI 的提示词', 'AI prompt'), a.prompt);
      add(L('带给 AI 的记录', 'Records sent to AI'), a.recentDays ? say(`最近 ${a.recentDays} 天`, `Last ${a.recentDays} days`) : undefined);
    }
    if (pkg.daily?.source === 'pool') add(L('每天一条（写好的内容）', 'Daily lines'), pkg.daily.pool.join('\n'));
    if (pkg.daily?.source === 'model') add(L('每天一条（AI 提示词）', 'Daily AI prompt'), pkg.daily.prompt);
    if (pkg.daily?.source === 'records_summary') add(L('每天一条', 'Daily card'), say('记录汇总', 'Summary of records'));
    if (pkg.page?.show === 'text') add(L('插件页上的文字', 'Page text'), pkg.page.text);
    if (pkg.remind) {
      add(L('提醒时间', 'Reminder time'), scheduleText(pkg.remind, currentLanguage()));
      add(L('提醒的话', 'Reminder text'), pkg.remind.text);
    }
    if (pkg.plan) {
      chat(L('开始练时说的话', 'Start phrase'), pkg.plan.start);
      for (const s of pkg.plan.stages) {
        add(L('练习阶段', 'Practice stage'), [
          say(`${s.name}（${s.weeks} 周）：${s.outcome}`, `${s.name} (${s.weeks} weeks): ${s.outcome}`),
          ...s.practices.map(p => [say(`${p.title} · 每周 ${p.timesPerWeek} 次 · ${p.minutes} 分钟`, `${p.title} · ${p.timesPerWeek}/week · ${p.minutes} min`), p.howTo].filter(Boolean).join(' · ')),
        ].join('\n'));
      }
    }
    return facts;
  }

  async trial(pkg: RecipePackage, ctx: PluginUserContext, input?: string) {
    const prompts = [
      ...pkg.abilities.filter(a => a.prompt).map(a => ({ mode: a.action === 'suggest_tasks' ? 'suggest' as const : 'write' as const, prompt: a.prompt! })),
      ...(pkg.daily?.source === 'model' ? [{ mode: 'write' as const, prompt: pkg.daily.prompt }] : []),
    ];
    const takesInput = prompts.length > 0;
    if (input === undefined) {
      const scenes = await previewScenes(pkg, ctx, dailyHours({ sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00' }));
      return { blocks: scenes.flatMap(s => sceneBlocks(s, ctx.language)), takesInput };
    }
    const blocks: PluginBlock[] = [];
    for (const { mode, prompt } of prompts) {
      if (!(await this.credits.hasBalance(ctx.userId))) {
        blocks.push({ type: 'notice', tone: 'warning', text: mt('noCredits', ctx.language) });
        break;
      }
      try {
        const out = await runAuthorPrompt(this.model, { mode, prompt, material: input, today: dateToCN(ctx.now, ctx.timezone) }, pkg.language);
        await this.credits.consume(ctx.userId, out.outputTokens, 'plugin');
        blocks.push({ type: 'text', text: out.text });
      } catch {
        blocks.push({ type: 'notice', tone: 'warning', text: mt('trialFailed', ctx.language) });
      }
    }
    return { blocks, takesInput };
  }
}

/** 预览的一个场合画成积木 */
function sceneBlocks(scene: RecipeScene, language: Language): PluginBlock[] {
  const line = (who: 'user' | 'secretary', text: string | undefined): PluginBlock[] => (text
    ? [{ type: 'text', text: `${who === 'user' ? (language === 'zh' ? '用户：' : 'User: ') : (language === 'zh' ? '秘书：' : 'Secretary: ')}${text}` }]
    : []);
  switch (scene.type) {
    case 'chat': return [...line('user', scene.say), ...line('secretary', scene.reply), ...scene.card.blocks];
    case 'daily': return scene.card.blocks;
    case 'remind': return [{ type: 'notice', tone: 'info', text: `${scene.schedule} · ${scene.text}` }];
    case 'page': return scene.blocks;
    case 'plan': return [...line('user', scene.say), ...line('secretary', scene.reply), ...scene.card.blocks];
    case 'organize': return [...line('user', scene.say), ...line('secretary', scene.list), ...line('user', scene.agree), ...line('secretary', scene.done)];
  }
}
