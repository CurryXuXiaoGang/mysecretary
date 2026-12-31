export function errorParts(err: unknown): { message: string; stack?: string } {
  return err instanceof Error ? { message: err.message, stack: err.stack } : { message: String(err) };
}

/** 报错只记种类和状态码：数据库的原话会带出写不进去的那个值，模型服务的原话里可能夹着交给它的内容，或者它写了一半的 */
export function errorKind(err: unknown): string {
  if (!(err instanceof Error)) return 'UnknownError';
  const { status, code } = err as Error & { status?: unknown; code?: unknown };
  return [
    err.name === 'Error' ? err.constructor.name : err.name,
    typeof status === 'number' && status,
    // 有时是模型服务给的，不像代号的不要，里面可能是一句话
    /^[\w.:-]{1,40}$/.test(String(code ?? '')) && code,
  ].filter(Boolean).join(' ');
}
