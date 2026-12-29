import { z } from 'zod';

// 接口免登录，内容会进公开 Issue：每个字段只收代码标识符形状的值，塞不进一段话。
// 不走全局 ValidationPipe：它会逐层递归多余字段，匿名请求用几千层嵌套就能让它爆栈。

export const MAX_POSITION = 10_000_000;
const MAX_OFFSET = 2 ** 40; // 原生帧的 col 放的是库内偏移
const MAX_FRAMES = 30;
const MAX_DEPTH = 5; // 合规的上报只有 3 层：上报、frames、帧

const position = z.number().int().min(0).max(MAX_POSITION);

const frame = z
  .object({
    fn: z.string().regex(/^\+?[A-Za-z0-9_.$<>#[\]-]{0,120}$/).nullish(), // 开头的 + 是原生帧的 +0x偏移
    file: z
      .string()
      .max(200)
      .regex(
        /^(?!.*\.\.)(package:[A-Za-z0-9_./-]+|dart:[A-Za-z0-9_./-]+|\/assets\/[A-Za-z0-9_-]+\.js|java:[A-Za-z0-9_.$]{1,180}|(so|macho):[A-Za-z0-9_.+-]{1,80})$/,
      ),
    line: position,
    col: z.number().int().min(0).max(MAX_OFFSET),
    id: z.string().regex(/^(?=(?:-*[0-9A-Fa-f]){8})[0-9A-Fa-f-]{8,64}$/).nullish(), // 二进制的构建编号
  })
  .refine(({ file, line, col, id }) => {
    if (/^(so|macho):/.test(file)) return line === 0;
    if (id != null) return false;
    return file.startsWith('java:') ? col === 0 : col <= MAX_POSITION;
  });

/** 客户端实际发的版本号：App 是 1.0.0 或 1.0.0+12，网页是构建日期 2026.12.29 */
export const NUMERIC_VERSION_PATTERN = /^\d{1,4}\.\d{1,4}\.\d{1,4}(\+\d{1,10})?$/;

const report = z.object({
  platform: z.enum(['android', 'ios', 'web']),
  type: z.string().regex(/^[A-Za-z0-9_.$<>]{1,80}$/),
  // 先看个数，合格了才逐项校验
  frames: z.array(z.unknown()).max(MAX_FRAMES).pipe(z.array(frame)),
  page: z.string().regex(/^\/[A-Za-z0-9_:/-]{0,60}$/),
  appVersion: z.string().regex(NUMERIC_VERSION_PATTERN),
  occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/),
});

export type ClientErrorReport = z.infer<typeof report>;

const deeperThan = (value: unknown, levels: number): boolean =>
  typeof value === 'object' && value !== null && (levels === 0 || Object.values(value).some((v) => deeperThan(v, levels - 1)));

/** 只留契约里的字段；不合规时返回 null */
export function parseReport(body: unknown): ClientErrorReport | null {
  if (deeperThan(body, MAX_DEPTH)) return null;
  const { data } = report.safeParse(body);
  return data ?? null;
}
