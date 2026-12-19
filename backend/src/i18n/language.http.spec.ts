import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { setupApp } from '../app.setup';
import { currentLanguage } from './language-context';

@Controller('lang')
class LangController {
  @Get()
  get() {
    return { language: currentLanguage() };
  }
}

describe('经过 setupApp 的请求语言', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [LangController] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
  });

  it.each([
    [{ 'Accept-Language': 'en' }, 'en'],
    [{ 'Accept-Language': 'en-US,en;q=0.9' }, 'en'],
    [{ 'Accept-Language': 'zh-CN' }, 'zh'],
    [{ 'Accept-Language': 'fr' }, 'zh'],
    [{}, 'zh'],
  ])('请求头 %j → %s', async (headers, expected) => {
    const res = await request(baseUrl).get('/api/lang').set(headers as Record<string, string>);
    expect(res.body).toEqual({ language: expected });
  });
});
