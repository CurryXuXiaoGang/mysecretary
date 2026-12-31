// 外部服务插件的插件包：只有地址、密钥方式和选功能时对方给的样子，不含密钥
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { RECIPE_COLORS } from '../recipes/recipe-package';
import type { Localized } from '../plugin.types';
import type { McpTool } from './contracts';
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
}).strip();

export const authSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }).strip(),
  z.object({ type: z.literal('bearer') }).strip(),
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
  tools: z.array(toolSchema).min(1).max(REMOTE_LIMITS.tools)
    .refine((tools) => new Set(tools.map((t) => t.name)).size === tools.length),
}).strip();
export type RemotePackage = z.infer<typeof packageSchema>;

export function parseRemotePackage(raw: unknown): RemotePackage {
  const parsed = packageSchema.safeParse(raw);
  if (!parsed.success) throw new RemotePackageError(String(parsed.error.issues[0]?.path[0] ?? 'package'));
  const pkg = parsed.data;
  if (!(pkg.language === 'zh' ? /^[一-鿿]$/ : /^[A-Z]{1,2}$/).test(pkg.glyph)) throw new RemotePackageError('glyph');
  try {
    checkRemoteUrl(pkg.url);
  } catch {
    throw new RemotePackageError('url');
  }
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
  return createHash('sha256').update(stable({ name, description, inputSchema, readOnly: readOnly === true })).digest('hex');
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
export function remoteReviewFacts(pkg: RemotePackage): { label: Localized; text: string }[] {
  return [
    { label: { zh: '会调用谁', en: 'Who it calls' }, text: pkg.url },
    {
      label: { zh: '发出去什么', en: 'What is sent' },
      text: pkg.auth.type === 'none' ? '功能名和参数（参数由模型从用户当前这句话里提取）' : '用户自己的密钥、功能名和参数（参数由模型从用户当前这句话里提取）',
    },
    ...pkg.tools.map((t) => ({
      label: { zh: `功能 ${t.name}${t.readOnly ? '（只读）' : '（会改数据）'}`, en: `Tool ${t.name}${t.readOnly ? ' (read only)' : ' (changes data)'}` },
      text: `${t.description}\n${JSON.stringify(t.inputSchema)}`,
    })),
  ];
}
