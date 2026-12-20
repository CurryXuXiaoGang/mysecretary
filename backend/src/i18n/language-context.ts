import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_LANGUAGE, Language, parseLanguage } from './language';

interface LanguageStore {
  header: Language | null;
  user: Language | null;
}

const storage = new AsyncLocalStorage<LanguageStore>();

export function runWithRequest<T>(header: Language | null, fn: () => T): T {
  return storage.run({ header, user: null }, fn);
}

export function runWithLanguage<T>(language: Language, fn: () => T): T {
  return runWithRequest(language, fn);
}

export function languageMiddleware(req: Request, _res: Response, next: NextFunction): void {
  runWithRequest(parseLanguage(req.headers['accept-language']), next);
}

// JwtAuthGuard 认证成功后调用：请求头没有语言时，用这个用户记录里的语言
export function setUserLanguage(value: unknown): void {
  const store = storage.getStore();
  if (store) store.user = value === 'zh' || value === 'en' ? value : null;
}

export function currentLanguage(): Language {
  const store = storage.getStore();
  return store?.header ?? store?.user ?? DEFAULT_LANGUAGE;
}
