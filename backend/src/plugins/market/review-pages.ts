import { Injectable } from '@nestjs/common';
import type { Language } from '../../i18n/language';
import type { User } from '../../users/entities/user.entity';
import type { PluginActionResult, PluginBlock, PluginPage } from '../plugin-output';
import type { PluginActionRequest } from '../plugin.types';
import type { MarketPlugin } from './entities/market-plugin.entity';
import { MarketChangedError, MarketInvalidError } from './market-errors';
import { mt, type MarketTextKey } from './market-texts';
import { MarketService } from './market.service';

const authorLabel = { zh: mt('authorLabel', 'zh'), en: mt('authorLabel', 'en') };

type Fact = { label: { zh: string; en: string }; text: string };

/** 同一个名目第几次出现对着第几次比；多出来、少掉的另一边是空的。多行的只留不一样的行 */
export function changedFacts(before: Fact[], after: Fact[]): Array<{ label: Fact['label']; before: string; after: string }> {
  const keyed = (facts: Fact[]) => {
    const seen = new Map<string, number>();
    return new Map(facts.map(f => {
      const n = seen.get(f.label.zh) ?? 0;
      seen.set(f.label.zh, n + 1);
      return [`${f.label.zh}#${n}`, f] as const;
    }));
  };
  const a = keyed(before), b = keyed(after);
  return [...new Set([...a.keys(), ...b.keys()])].flatMap(key => {
    const old = a.get(key), now = b.get(key);
    if (old?.text === now?.text) return [];
    const oldLines = old?.text.split('\n') ?? [], newLines = now?.text.split('\n') ?? [];
    const gone = oldLines.filter(l => !newLines.includes(l)).join('\n');
    const came = newLines.filter(l => !oldLines.includes(l)).join('\n');
    // 只是换了行的先后，两边都整段给出
    const moved = !gone && !came;
    return [{ label: (now ?? old)!.label, before: moved ? old?.text ?? '' : gone, after: moved ? now?.text ?? '' : came }];
  });
}

// 审核页是我们自己用积木拼的，不过 validatePage：积木的条数和字数上限是给插件定的，这里要一页看完整个包
@Injectable()
export class ReviewPages {
  constructor(private readonly market: MarketService) {}

  async home(language: Language): Promise<PluginPage> {
    const { pending, listed, reported, counts } = await this.market.reviewQueue();
    const list = (title: MarketTextKey, rows: MarketPlugin[]): PluginBlock[] => (rows.length === 0 ? [] : [
      { type: 'section', title: mt(title, language) },
      {
        type: 'card_list',
        items: rows.map(r => ({
          title: r.name,
          body: mt('author', language, { name: r.pendingAuthorName ?? r.authorName ?? '' }),
          ...(counts.has(r.id) ? { meta: `${mt('reports', language)} ${counts.get(r.id)}` } : {}),
          action: { id: 'open', payload: { id: r.id } },
        })),
      },
    ]);
    const blocks = [...list('pending', pending), ...list('reported', reported), ...list('listed', listed)];
    return {
      title: mt('reviewTitle', language),
      blocks: blocks.length > 0 ? blocks : [{ type: 'empty', title: mt('nothing', language) }],
    };
  }

  /** 某一份：全部内容、试用、通过和不通过、下架、反映的问题。trialled 是刚试出来的结果 */
  private async detail(user: User, id: string, language: Language, input?: string): Promise<PluginPage> {
    const item = await this.market.reviewItem(id);
    if (!item) return this.home(language);
    const { row, kind, pkg, reports } = item;
    const say = (key: MarketTextKey) => mt(key, language);
    const pending = !!row.pendingPackage;
    const ctx = { userId: user.id, timezone: user.timezone || 'Asia/Shanghai', language, now: new Date() };
    const preview = await kind.trial?.(pkg, ctx);
    const trialled = input === undefined ? undefined : await kind.trial?.(pkg, ctx, input);
    const at = { id, rev: row.pendingRev };

    const blocks: PluginBlock[] = [
      { type: 'buttons', buttons: [{ label: say('back'), style: 'secondary', action: { id: 'home' } }] },
      { type: 'text', text: mt('author', language, { name: row.pendingAuthorName ?? row.authorName ?? '' }) },
      ...(pending && row.state === 'listed' ? [{ type: 'notice' as const, tone: 'info' as const, text: say('newVersion') }] : []),
    ];
    if (reports.length > 0) {
      blocks.push(
        { type: 'section', title: say('reports') },
        { type: 'card_list', items: reports.map(r => ({ body: r.text })) },
        { type: 'buttons', buttons: [{ label: say('dismiss'), style: 'secondary', action: { id: 'dismiss', payload: { id } } }] },
      );
    }
    const facts = kind.reviewFacts(pkg);
    if (pending && row.package) {
      const items = changedFacts(
        [{ label: authorLabel, text: row.authorName ?? '' }, ...kind.reviewFacts(kind.parse(row.package))],
        [{ label: authorLabel, text: row.pendingAuthorName ?? '' }, ...facts],
      ).map(c => ({
        title: c.label[language],
        body: `${say('before')}：${c.before || say('none')}\n${say('after')}：${c.after || say('none')}`,
      }));
      if (items.length > 0) blocks.push({ type: 'section', title: say('changes') }, { type: 'card_list', items });
    }
    const list = (of: typeof facts): PluginBlock => ({ type: 'card_list', items: of.map(f => ({ title: f.label[language], body: f.text })) });
    blocks.push(
      { type: 'section', title: say('inChat') },
      { type: 'notice', tone: 'warning', text: say('inChatHint') },
      list(facts.filter(f => f.inChat)),
      { type: 'section', title: say('contents') },
      list(facts.filter(f => !f.inChat)),
    );
    if (preview) {
      blocks.push({ type: 'section', title: say('trial') }, ...preview.blocks);
      if (preview.takesInput) {
        blocks.push({ type: 'input', placeholder: say('trialInput'), multiline: true, submitLabel: say('trialRun'), action: { id: 'trial', payload: at } });
      }
      if (trialled) blocks.push({ type: 'section', title: say('trialResult') }, ...trialled.blocks);
    }
    if (pending) {
      blocks.push(
        { type: 'buttons', buttons: [{ label: say('approve'), style: 'primary', action: { id: 'approve', payload: at } }] },
        { type: 'input', placeholder: say('rejectHint'), multiline: false, submitLabel: say('reject'), action: { id: 'reject', payload: at } },
      );
    }
    if (row.package && row.state !== 'blocked') {
      blocks.push({ type: 'input', placeholder: say('blockHint'), multiline: false, submitLabel: say('block'), action: { id: 'block', payload: { id } } });
    }
    return { title: row.name, blocks };
  }

  async act(user: User, req: PluginActionRequest, language: Language): Promise<PluginActionResult> {
    const id = String(req.payload?.['id'] ?? '');
    const rev = Number(req.payload?.['rev'] ?? -1);
    const done = async (key: MarketTextKey): Promise<PluginActionResult> => ({ page: await this.home(language), toast: mt(key, language) });
    try {
      switch (req.action) {
        case 'open': return { page: await this.detail(user, id, language) };
        case 'trial': return { page: await this.detail(user, id, language, (req.text ?? '').trim()) };
        case 'approve': await this.market.approve(id, rev); return done('approved');
        case 'reject': await this.market.reject(id, rev, req.text ?? ''); return done('rejected');
        case 'block': await this.market.block(id, req.text ?? ''); return done('blocked');
        case 'dismiss': await this.market.dismissReports(id); return done('dismissed');
        default: return { page: await this.home(language) };
      }
    } catch (err) {
      if (err instanceof MarketChangedError) return done('changed');
      if (err instanceof MarketInvalidError) return { toast: err.message };
      throw err;
    }
  }
}
