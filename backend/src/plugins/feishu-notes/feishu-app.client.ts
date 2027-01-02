// 用户自己的飞书应用：一键建应用、设备码授权、令牌和撤销。请求格式按实测通过的写法
import { Logger } from '@nestjs/common';
import { gzipSync } from 'node:zlib';
import { OwnAppError, type OwnAppErrorKind } from '../plugin-errors';
import type { DeviceLink, OwnApp, TokenSet } from '../plugin.types';
import type { FeishuConfig } from './feishu.config';

const APP_NAME = '我的秘书';
const SCOPES = ['bitable:app', 'offline_access'];

type Reply = { status: number; json: Record<string, any> };

/** 飞书的答复归类。21001 有三种形状：只有 code、OAuth 的 error 加 code、错误放在对象里 */
export function kindOf({ status, json }: Reply): { kind: OwnAppErrorKind; code?: number; unknown?: boolean } {
  const object = json.error && typeof json.error === 'object' ? json.error : null;
  const code = Number(json.code || object?.code) || undefined;
  const error = typeof json.error === 'string' ? json.error : '';
  const text = `${json.msg ?? ''} ${json.error_description ?? ''} ${object?.message ?? ''}`;
  const as = (kind: OwnAppErrorKind) => ({ kind, code });
  if (code === 21001 || /(data security|platform|access control) policy/i.test(text)) return as('blocked');
  if (status === 0 || status >= 500 || status === 429) return as('unreachable');
  if (error === 'authorization_pending') return as('pending');
  if (error === 'slow_down') return as('slow_down');
  if (error === 'expired_token') return as('expired');
  if (code === 20048 || error === 'invalid_client') return as('gone');
  if (code === 20010 || code === 20069 || /审批|审核|pending (approval|audit)|under review/i.test(text)) return as('approval');
  // 续期凭证本身不能用了
  if ([20024, 20026, 20037, 20064, 20073, 20074].includes(code ?? 0) || error === 'invalid_grant') return as('invalid');
  if (error === 'access_denied') return as('denied');
  return { kind: 'unreachable', code, unknown: status !== 0 };
}

export class FeishuAppClient {
  private readonly logger = new Logger(FeishuAppClient.name);

  constructor(
    private readonly cfg: FeishuConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 10_000,
  ) {}

  async beginApp(): Promise<DeviceLink> {
    const json = await this.form('/oauth/v1/app/registration', {
      action: 'begin', archetype: 'PersonalAgent', auth_method: 'client_secret', request_user_info: 'open_id tenant_brand',
    });
    const link = this.checkedLink(json.verification_uri_complete);
    // 这三个照官方 SDK 带着，也是实测通过的写法；不确定能不能去掉
    link.searchParams.set('from', 'sdk');
    link.searchParams.set('source', 'node-sdk');
    link.searchParams.set('tp', 'sdk');
    link.searchParams.set('name', APP_NAME);
    link.searchParams.set('addons', gzipSync(Buffer.from(JSON.stringify({ preset: false, scopes: { user: SCOPES } }))).toString('base64url'));
    link.searchParams.set('createOnly', 'true');
    return this.deviceLink(json, link, 600);
  }

  async pollApp(deviceCode: string): Promise<OwnApp> {
    const path = '/oauth/v1/app/registration';
    const reply = await this.send(path, { action: 'poll', device_code: deviceCode });
    if (reply.json.user_info?.tenant_brand === 'lark') throw new OwnAppError('lark');
    const { client_id: appId, client_secret: appSecret } = reply.json;
    if (typeof appId === 'string' && typeof appSecret === 'string') return { appId, appSecret };
    throw this.failure(path, reply);
  }

  async deviceAuth(app: OwnApp): Promise<DeviceLink> {
    const json = await this.form('/oauth/v1/device_authorization', { client_id: app.appId, scope: SCOPES.join(' ') }, {
      Authorization: `Basic ${Buffer.from(`${app.appId}:${app.appSecret}`).toString('base64')}`,
    });
    return this.deviceLink(json, this.checkedLink(json.verification_uri_complete ?? json.verification_uri), 240);
  }

  pollAuth(app: OwnApp, deviceCode: string): Promise<TokenSet> {
    return this.token(app, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: deviceCode });
  }

  refresh(app: OwnApp, refreshToken: string): Promise<TokenSet> {
    return this.token(app, { grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  async revoke(app: OwnApp, token: string): Promise<void> {
    await this.form('/oauth/v1/revoke', { client_id: app.appId, client_secret: app.appSecret, token, token_type_hint: 'refresh_token' });
  }

  private async token(app: OwnApp, grant: Record<string, string>): Promise<TokenSet> {
    const json = await this.form('/oauth/v3/token', { ...grant, client_id: app.appId, client_secret: app.appSecret });
    if (typeof json.access_token !== 'string') throw new OwnAppError('unreachable');
    const now = Date.now();
    return {
      accessToken: json.access_token,
      refreshToken: typeof json.refresh_token === 'string' ? json.refresh_token : '',
      accessExpiresAt: new Date(now + (Number(json.expires_in) || 7200) * 1000),
      refreshExpiresAt: json.refresh_token_expires_in ? new Date(now + Number(json.refresh_token_expires_in) * 1000) : null,
      scopes: typeof json.scope === 'string' ? json.scope : null,
    };
  }

  /** 给两端的链接只认 https 的 feishu.cn */
  private checkedLink(raw: unknown): URL {
    let url: URL;
    try { url = new URL(String(raw)); } catch { throw new OwnAppError('unreachable'); }
    if (url.protocol !== 'https:' || !/(^|\.)feishu\.cn$/.test(url.hostname)) throw new OwnAppError('unreachable');
    return url;
  }

  private deviceLink(json: Record<string, any>, link: URL, fallbackSeconds: number): DeviceLink {
    if (typeof json.device_code !== 'string') throw new OwnAppError('unreachable');
    return {
      deviceCode: json.device_code,
      link: link.toString(),
      expiresIn: Number(json.expire_in || json.expires_in) || fallbackSeconds,
      interval: Number(json.interval) || 5,
    };
  }

  private async form(path: string, form: Record<string, string>, headers: Record<string, string> = {}): Promise<Record<string, any>> {
    const reply = await this.send(path, form, headers);
    const { status, json } = reply;
    if (status === 0 || status >= 400 || json.error || (typeof json.code === 'number' && json.code !== 0)) {
      throw this.failure(path, reply);
    }
    return json;
  }

  // 只记路径和错误码：对方的说明里可能带着请求内容
  private failure(path: string, reply: Reply): OwnAppError {
    const { kind, code, unknown } = kindOf(reply);
    if (code === 20074) this.logger.warn('飞书续期没成：这个应用没开续期开关（code=20074），重新授权后还会再掉');
    if (unknown) {
      // 只记代号，看着不像代号的不要
      const error = /^[\w.:-]{1,40}$/.test(String(reply.json.error ?? '')) ? reply.json.error : '-';
      this.logger.warn(`飞书给了没见过的答复：${path} status=${reply.status} error=${error} code=${code ?? '-'}`);
    }
    if (kind !== 'pending' && kind !== 'slow_down') {
      this.logger.warn(`飞书请求没成：${path} status=${reply.status} code=${code ?? '-'} kind=${kind}`);
    }
    return new OwnAppError(kind, code);
  }

  private async send(path: string, form: Record<string, string>, headers: Record<string, string> = {}): Promise<Reply> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.cfg.accountsUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
        body: new URLSearchParams(form).toString(),
        redirect: 'error',
        signal: controller.signal,
      });
      const json: unknown = await res.json().catch(() => null);
      // 网关的错误页不是 JSON
      return { status: res.status, json: json && typeof json === 'object' ? json as Record<string, any> : {} };
    } catch {
      return { status: 0, json: {} };
    } finally {
      clearTimeout(timer);
    }
  }
}
