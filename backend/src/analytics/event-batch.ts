import type { Language } from '../i18n/language';
import { ClientPlatform, isAppVersion, isPlatform, UUID_RE } from './client-context';
import { cleanProps, EVENTS, EventName, EventProps, isEventName } from './event-manifest';

const MAX_EVENTS = 100;
const MAX_SEQ = 1e9;
const MAX_SKEW_MS = 7 * 86_400_000;

export interface ClientEvent {
  id: string;
  name: EventName;
  at: Date;
  session: string;
  seq: number;
  props: EventProps;
}

export interface EventBatch {
  platform: ClientPlatform;
  /** 没带或不合规的是 null */
  appVersion: string | null;
  language: Language;
  events: ClientEvent[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 整个结构不对返回 null；单条不合规的丢掉那一条，单个字段不合规的丢掉那个字段 */
export function parseBatch(body: unknown, now: number): EventBatch | null {
  if (!isObject(body)) return null;
  const { platform, appVersion, language, events } = body;
  if (!isPlatform(platform)) return null;
  if (language !== 'zh' && language !== 'en') return null;
  if (!Array.isArray(events) || events.length > MAX_EVENTS) return null;
  return {
    platform, language,
    appVersion: isAppVersion(appVersion) ? appVersion : null,
    events: events.map((e) => parseEvent(e, platform, now)).filter((e) => e !== null),
  };
}

function parseEvent(raw: unknown, platform: ClientPlatform, now: number): ClientEvent | null {
  if (!isObject(raw)) return null;
  const { id, name, at, session, seq, props = {} } = raw;
  if (!isEventName(name)) return null;
  const def = EVENTS[name];
  if (def.by !== 'client' || !def.platforms.includes(platform === 'web' ? 'web' : 'app')) return null;
  if (typeof id !== 'string' || !UUID_RE.test(id) || typeof session !== 'string' || !UUID_RE.test(session)) return null;
  if (!Number.isInteger(seq) || (seq as number) < 0 || (seq as number) > MAX_SEQ || !isObject(props)) return null;
  const time = typeof at === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(at) ? Date.parse(at) : NaN;
  if (Number.isNaN(time)) return null;
  return {
    id, name, session, seq: seq as number,
    // 设备时钟差得太远（或攒了太久）的按接收时间
    at: new Date(Math.abs(now - time) > MAX_SKEW_MS ? now : time),
    props: cleanProps(name, props).props,
  };
}
