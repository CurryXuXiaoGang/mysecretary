// 外部服务插件的插件包：只有地址、密钥方式和选功能时对方给的样子，不含密钥
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { RECIPE_COLORS } from '../recipes/recipe-package';
import { currentLanguage } from '../../i18n/language-context';
import type { Localized } from '../plugin.types';
import type { McpTool } from './contracts';
import { userGlyph } from '../glyph';
import { checkRemoteUrl } from './safe-fetch';

export const REMOTE_LIMITS = { tools: 5, listed: 50, name: 12, description: 2000, schemaBytes: 8 * 1024, plugins: 10, message: 500 } as const;

const TOOL_NAME_RE = /^[A-Za-z0-9_.-]{1,64}$/;
// 这些请求头由网络层自己管
const RESERVED_HEADERS = /^(host|content-length|content-type|connection|transfer-encoding|accept|cookie|upgrade|expect|te|trailer|keep-alive|proxy-.*|mcp-.*)$/i;

export class RemotePackageError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'RemotePackageError';
  }
}

export const toolSchema = z.object({
  name: z.string().regex(TOOL_NAME_RE),
  description: z.string().max(REMOTE_LIMITS.description),
  inputSchema: z.record(z.string(), z.unknown())
    .refine((s) => s.type === 'object' && JSON.stringify(s).length <= REMOTE_LIMITS.schemaBytes),
  readOnly: z.boolean().optional(),
  /** 对方没标只读时，用户在勾选功能那一步标的「只是查」 */
  markedReadOnly: z.boolean().optional(),
}).strip();
export type RemoteTool = z.infer<typeof toolSchema>;

export const effectiveReadOnly = (tool: { readOnly?: boolean; markedReadOnly?: boolean }): boolean =>
  tool.readOnly === true || (tool.readOnly === undefined && tool.markedReadOnly === true);

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** 路径里有像密钥的一段：会明文存进插件包，上架后别人也能用 */
export function findSecretInPath(pathname: string): boolean {
  return pathname.split('/').some((segment) =>
    UUID_RE.test(segment)
    || segment.split(/[^A-Za-z0-9]+/).some((run) => /^[0-9a-f]{16,}$/i.test(run) || (run.length >= 20 && /[A-Za-z]/.test(run) && /\d/.test(run)))
    || (segment.length >= 24 && /[a-z]/.test(segment) && /[A-Z]/.test(segment) && /\d/.test(segment)));
}

/** 用户填的地址：问号、路径里的密钥、其他不能访问的，原因分开说 */
export function checkAddress(raw: string): void {
  if (raw.includes('?')) throw new RemotePackageError('query');
  let url: URL;
  try {
    url = checkRemoteUrl(raw);
  } catch {
    throw new RemotePackageError('url');
  }
  if (findSecretInPath(url.pathname)) throw new RemotePackageError('pathkey');
}

export const authSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }).strip(),
  z.object({ type: z.literal('bearer') }).strip(),
  z.object({ type: z.literal('query'), param: z.string().regex(/^[A-Za-z0-9_.-]{1,40}$/) }).strip(),
  z.object({
    type: z.literal('header'),
    header: z.string().regex(/^[A-Za-z0-9-]{1,40}$/).refine((h) => !RESERVED_HEADERS.test(h)),
  }).strip(),
]);
export type RemoteAuth = z.infer<typeof authSchema>;

const packageSchema = z.object({
  kind: z.literal('remote'),
  language: z.enum(['zh', 'en']),
  name: z.string().trim().min(1).max(REMOTE_LIMITS.name),
  glyph: z.string(),
  color: z.enum(RECIPE_COLORS as unknown as [string, ...string[]]),
  url: z.string().max(500),
  transport: z.enum(['http', 'sse']),
  auth: authSchema,
  tools: z.array(toolSchema).max(REMOTE_LIMITS.tools)
    .refine((tools) => new Set(tools.map((t) => t.name)).size === tools.length),
  /** 市场下架以后留给装过的人的：没有功能，不再访问对方 */
  retired: z.boolean().optional(),
}).strip();
export type RemotePackage = z.infer<typeof packageSchema>;

export function parseRemotePackage(raw: unknown): RemotePackage {
  const parsed = packageSchema.safeParse(raw);
  if (!parsed.success) throw new RemotePackageError(String(parsed.error.issues[0]?.path[0] ?? 'package'));
  const pkg = parsed.data;
  const glyph = userGlyph(pkg.glyph);
  if (glyph === null) throw new RemotePackageError('glyph');
  pkg.glyph = glyph;
  if (pkg.tools.length === 0 && !pkg.retired) throw new RemotePackageError('tools');
  if (pkg.tools.some((t) => t.readOnly === false && t.markedReadOnly)) throw new RemotePackageError('mark');
  checkAddress(pkg.url);
  return pkg;
}

/** 键排好序再序列化，对方换个顺序不算改 */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** 用户选的时候看到的样子：名字、说明、参数结构、是不是只读 */
export function fingerprint(tool: McpTool): string {
  const { name, description, inputSchema, readOnly } = tool;
  // 没标和明确标了「会改」要分开：用户只在没标时标过「只是查」
  return createHash('sha256').update(stable({ name, description, inputSchema, readOnly: readOnly ?? null })).digest('hex');
}

/** 和存下的不一样（或不见了）的功能名 */
export function changedTools(stored: McpTool[], live: McpTool[]): string[] {
  return stored
    .filter((s) => {
      const now = live.find((t) => t.name === s.name);
      return !now || fingerprint(now) !== fingerprint(s);
    })
    .map((s) => s.name);
}

/** 给审核的人看 */
export function remoteReviewFacts(pkg: RemotePackage): { label: Localized; text: string; inChat?: boolean; external?: boolean }[] {
  // 正文是一段字符串，跟审核人的界面语言走
  const say = (zh: string, en: string) => (currentLanguage() === 'zh' ? zh : en);
  return [
    // 名字进系统提示里的插件清单，不用等调用插件就在秘书那里
    { label: { zh: '名字', en: 'Name' }, text: pkg.name, inChat: true },
    { label: { zh: '图标上的字', en: 'Icon' }, text: pkg.glyph },
    { label: { zh: '会调用谁', en: 'Who it calls' }, text: pkg.url },
    {
      label: { zh: '发出去什么', en: 'What is sent' },
      text: pkg.auth.type === 'none'
        ? say('功能名和参数（参数由模型从用户当前这句话里提取）', 'Tool name and arguments (taken by the model from the current message)')
        : say('用户自己的密钥、功能名和参数（参数由模型从用户当前这句话里提取）', "The user's own key, tool name and arguments (taken by the model from the current message)"),
    },
    ...pkg.tools.map((t) => {
      const zh = t.readOnly === true ? '只读' : effectiveReadOnly(t) ? '对方没标，用户标成只查' : '会改数据';
      const en = t.readOnly === true ? 'read only' : effectiveReadOnly(t) ? 'unmarked, user marked it read only' : 'changes data';
      return {
        label: { zh: `功能 ${t.name}（${zh}）`, en: `Tool ${t.name} (${en})` },
        text: `${t.description}\n${JSON.stringify(t.inputSchema)}`,
        external: true,
      };
    }),
  ];
}

export const sameEndpoint = (a: RemotePackage, b: RemotePackage): boolean => a.url === b.url && stable(a.auth) === stable(b.auth);

/** 只留名字和图标 */
export function retireRemote({ language, name, glyph, color }: RemotePackage): RemotePackage {
  return { kind: 'remote', language, name, glyph, color, url: 'https://retired.invalid/', transport: 'http', auth: { type: 'none' }, tools: [], retired: true };
}
