import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { LEGAL_CURRENT_VERSION } from './legal.seed';

const privacy = fs.readFileSync(path.join(__dirname, 'seeds', 'privacy.zh.html'), 'utf8');
const privacyEn = fs.readFileSync(path.join(__dirname, 'seeds', 'privacy.en.html'), 'utf8');

describe('隐私政策里的语音内容', () => {
  it('版本号已经升到语音功能之后（日期字符串可以直接比较）', () => {
    expect(LEGAL_CURRENT_VERSION > '2026-12-19').toBe(true);
  });

  it('收集信息一条写明语音信息，并且不保存录音', () => {
    expect(privacy).toContain('（七）语音信息');
    expect(privacy).toContain('我们不保存录音');
  });

  it('使用目的里有把语音转写为文字', () => {
    expect(privacy).toContain('将您按住说话的语音转写为文字');
  });

  it('出境说明里列出语音音频', () => {
    expect(privacy).toContain('语音音频（仅实时转发，不保存）');
  });

  it('委托处理表格里有 Amazon Transcribe 一行', () => {
    expect(privacy).toMatch(/<tr><td>[^<]*Amazon Transcribe[^<]*<\/td>/);
  });
});

describe('privacy.en.html 里的语音内容', () => {
  it('有语音信息说明（audio information section）', () => {
    expect(privacyEn).toContain('(7) Audio information');
  });

  it('有 Amazon Transcribe', () => {
    expect(privacyEn).toContain('Amazon Transcribe');
  });

  it('委托处理表格里有 Amazon Transcribe 一行', () => {
    expect(privacyEn).toMatch(/<tr><td>[^<]*Amazon Transcribe[^<]*<\/td>/);
  });

  it('不含汉字', () => {
    expect(privacyEn).not.toMatch(/[一-鿿]/);
  });
});
