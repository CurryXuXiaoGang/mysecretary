import type { AccountConnector, AccessHandle, TokenSet, PluginUserContext } from '../plugin.types';
import type { FeishuClient } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';

export class FeishuNotesConnector implements AccountConnector {
  constructor(
    private readonly client: FeishuClient,
    private readonly targets: FeishuNotesTargets,
  ) {}

  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    return this.client.authorizeUrl(p);
  }

  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    return this.client.exchangeCode(p);
  }

  refresh(refreshToken: string): Promise<TokenSet> {
    return this.client.refresh(refreshToken);
  }

  async onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> {
    const existing = await this.targets.get(ctx.userId);
    if (existing) return;
    const { appToken, tableId, url } = await this.client.createNotesBase(await access.token());
    await this.targets.save(ctx.userId, { appToken, tableId, tableUrl: url });
  }
}
