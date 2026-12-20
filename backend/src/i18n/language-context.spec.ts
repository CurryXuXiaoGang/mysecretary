import { describe, it, expect } from 'vitest';
import {
  currentLanguage,
  languageMiddleware,
  runWithLanguage,
  runWithRequest,
  setUserLanguage,
} from './language-context';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('currentLanguage', () => {
  it('没有请求上下文时是 zh', () => {
    expect(currentLanguage()).toBe('zh');
  });

  it('runWithLanguage 设定请求头语言', () => {
    expect(runWithLanguage('en', () => currentLanguage())).toBe('en');
  });

  it('没有请求头时用用户记录', () => {
    runWithRequest(null, () => {
      setUserLanguage('en');
      expect(currentLanguage()).toBe('en');
    });
  });

  it('请求头优先于用户记录', () => {
    runWithRequest('zh', () => {
      setUserLanguage('en');
      expect(currentLanguage()).toBe('zh');
    });
  });

  it('用户记录不是 zh 或 en 时忽略', () => {
    runWithRequest(null, () => {
      setUserLanguage('fr');
      expect(currentLanguage()).toBe('zh');
    });
  });

  it('异步调用链里保持不变', async () => {
    await runWithLanguage('en', async () => {
      await sleep(2);
      expect(currentLanguage()).toBe('en');
    });
  });

  it('并发请求互不影响', async () => {
    const [a, b] = await Promise.all([
      runWithLanguage('en', async () => {
        await sleep(8);
        return currentLanguage();
      }),
      runWithLanguage('zh', async () => {
        await sleep(1);
        return currentLanguage();
      }),
    ]);
    expect([a, b]).toEqual(['en', 'zh']);
  });
});

describe('languageMiddleware', () => {
  it('把 Accept-Language 放进上下文再继续下一步', () => {
    let seen: string | undefined;
    languageMiddleware({ headers: { 'accept-language': 'en-US' } } as never, {} as never, () => {
      seen = currentLanguage();
    });
    expect(seen).toBe('en');
  });

  it('请求头缺失时下一步里是 zh', () => {
    let seen: string | undefined;
    languageMiddleware({ headers: {} } as never, {} as never, () => {
      seen = currentLanguage();
    });
    expect(seen).toBe('zh');
  });
});
