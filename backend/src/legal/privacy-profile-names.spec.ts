import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { LEGAL_CURRENT_VERSION } from './legal.seed';

const read = (name: string) => fs.readFileSync(path.join(__dirname, 'seeds', name), 'utf8');
const privacyZh = read('privacy.zh.html');
const privacyEn = read('privacy.en.html');
const termsZh = read('terms.zh.html');
const termsEn = read('terms.en.html');
const deepseekRow = (html: string) => html.split('\n').find((line) => line.includes('<td>DeepSeek')) ?? '';

describe('隐私政策里的昵称和秘书名字（中文）', () => {
  it('不再说昵称默认取邮箱前缀，改成注册时由用户自己填写，并说明可以给助手起名', () => {
    expect(privacyZh).not.toContain('默认取邮箱');
    expect(privacyZh).toContain('由您自行填写昵称');
    expect(privacyZh).toContain('为助手设置一个名字');
  });

  it('DeepSeek 一行的个人信息里有昵称和秘书名字', () => {
    expect(deepseekRow(privacyZh)).toContain('昵称和秘书名字');
  });

  it('更新说明、版本标记和生效日期都升到 V1.5 / 2026年12月21日', () => {
    expect(privacyZh).toContain('本次更新（V1.5）的主要变化');
    expect(privacyZh).toContain('此前（V1.4）的主要变化');
    expect(privacyZh).toContain('本政策自2026年12月21日起生效（V1.5）');
    expect(privacyZh).toContain('智能日程助手隐私政策（V1.5）');
    expect(privacyZh).toContain('生效日期：2026年12月21日');
  });
});

describe('privacy.en.html 里的昵称和秘书名字', () => {
  it('不再说昵称默认取邮箱前缀', () => {
    expect(privacyEn).not.toContain('derive your nickname by default');
    expect(privacyEn).toContain('you also choose your own nickname when you register');
    expect(privacyEn).toContain('give the assistant a name');
  });

  it('DeepSeek 一行的个人信息里有昵称和秘书名字', () => {
    expect(deepseekRow(privacyEn)).toContain('nickname and assistant name');
  });

  it('更新说明、版本标记和生效日期都升到 V1.5 / December 21, 2026', () => {
    expect(privacyEn).toContain('Main changes in this update (V1.5)');
    expect(privacyEn).toContain('Main changes in the previous update (V1.4)');
    expect(privacyEn).toContain('This Policy takes effect on December 21, 2026 (V1.5)');
    expect(privacyEn).toContain('Smart Schedule Assistant Privacy Policy (V1.5)');
    expect(privacyEn).toContain('Effective date: December 21, 2026');
  });

  it('不含汉字', () => {
    expect(privacyEn).not.toMatch(/[一-鿿]/);
  });
});

describe('用户协议随之更新版本标记', () => {
  it('中文', () => {
    expect(termsZh).toContain('本次更新（V1.5）的主要变化：本协议的内容没有变化');
    expect(termsZh).toContain('智能日程助手用户协议（V1.5）');
    expect(termsZh).toContain('生效日期：2026年12月21日');
  });

  it('英文，且不含汉字', () => {
    expect(termsEn).toContain('Main changes in this update (V1.5): the content of this agreement has not changed');
    expect(termsEn).toContain('Smart Schedule Assistant Terms of Service (V1.5)');
    expect(termsEn).toContain('Effective date: December 21, 2026');
    expect(termsEn).not.toMatch(/[一-鿿]/);
  });
});

describe('版本号', () => {
  it('升到昵称功能之后（日期字符串可以直接比较）', () => {
    expect(LEGAL_CURRENT_VERSION > '2026-12-20').toBe(true);
  });
});
