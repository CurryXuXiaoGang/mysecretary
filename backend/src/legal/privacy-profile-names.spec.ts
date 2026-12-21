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

  it('DeepSeek 一行的个人信息里有昵称和秘书名字，且不再写"不含邮箱和昵称"', () => {
    const row = deepseekRow(privacyZh);
    expect(row).toContain('昵称和秘书名字');
    expect(row).not.toContain('不含邮箱和昵称');
  });

  it('保存期限表那一行含"秘书名字"', () => {
    expect(privacyZh).toContain('<tr><td>账号信息（邮箱、密码摘要、昵称、秘书名字）和设置</td>');
  });

  it('更新说明有 V2.1 且保留此前（V2.0）的主要变化，标题和生效日期也是 V2.1 / 2026年12月22日', () => {
    expect(privacyZh).toContain('本次更新（V2.1）的主要变化');
    expect(privacyZh).toContain('此前（V2.0）的主要变化');
    expect(privacyZh).toContain('本政策自2026年12月22日起生效（V2.1）');
    expect(privacyZh).toContain('我的秘书隐私政策（V2.1）');
    expect(privacyZh).toContain('生效日期：2026年12月22日');
  });

  it('GitHub 公开 Issue 那几句「不含您的邮箱、昵称和用户编号」仍然保留（反馈不含昵称）', () => {
    expect(privacyZh).toContain('不含邮箱、昵称和用户编号');
  });
});

describe('privacy.en.html 里的昵称和秘书名字', () => {
  it('不再说昵称默认取邮箱前缀，改成注册时由用户自己填写，并说明可以给助手起名', () => {
    expect(privacyEn).not.toContain('by default we use the part of your email address');
    expect(privacyEn).toContain('you choose your own nickname when you register');
    expect(privacyEn).toContain('give the assistant a name');
  });

  it('DeepSeek 一行的个人信息里有 nickname and assistant name，且不再写"no email or nickname"', () => {
    const row = deepseekRow(privacyEn);
    expect(row).toContain('nickname and assistant name');
    expect(row).not.toContain('no email or nickname');
  });

  it('保存期限表那一行含 "assistant name"', () => {
    expect(privacyEn).toContain('<tr><td>Account information (email, password digest, nickname, assistant name) and settings</td>');
  });

  it('更新说明有 V2.1 且保留 previous update (V2.0)，标题和生效日期也是 V2.1 / December 22, 2026', () => {
    expect(privacyEn).toContain('Main changes in this update (V2.1)');
    expect(privacyEn).toContain('previous update (V2.0)');
    expect(privacyEn).toContain('This Policy takes effect on December 22, 2026 (V2.1)');
    expect(privacyEn).toContain('mysecretary Privacy Policy (V2.1)');
    expect(privacyEn).toContain('Effective date: December 22, 2026');
  });

  it('GitHub 公开 Issue 那几句 "no email, nickname, or user ID" 仍然保留', () => {
    expect(privacyEn).toContain('no email, nickname, or user ID');
  });

  it('不含汉字', () => {
    expect(privacyEn).not.toMatch(/[一-鿿]/);
  });
});

describe('用户协议的注销清单和版本标记', () => {
  it('中文版注销清单含秘书名字', () => {
    expect(termsZh).toContain('邮箱、密码摘要、昵称和秘书名字');
  });

  it('中文版更新说明有 V2.1 且保留此前（V2.0）的主要变化，标题和生效日期也是 V2.1 / 2026年12月22日', () => {
    expect(termsZh).toContain('本次更新（V2.1）的主要变化');
    expect(termsZh).toContain('此前（V2.0）的主要变化');
    expect(termsZh).toContain('我的秘书用户协议（V2.1）');
    expect(termsZh).toContain('生效日期：2026年12月22日');
  });

  it('英文版注销清单含 assistant name', () => {
    expect(termsEn).toContain('email, password digest, nickname, and assistant name');
  });

  it('英文版更新说明有 V2.1 且保留 previous update (V2.0)，标题和生效日期也是 V2.1 / December 22, 2026', () => {
    expect(termsEn).toContain('Main changes in this update (V2.1)');
    expect(termsEn).toContain('previous update (V2.0)');
    expect(termsEn).toContain('mysecretary Terms of Service (V2.1)');
    expect(termsEn).toContain('Effective date: December 22, 2026');
  });

  it('中文版收集清单（第六条）含秘书名字', () => {
    expect(termsZh).toContain('账号信息（邮箱地址、登录密码的加盐哈希摘要、昵称、秘书名字）');
  });

  it('英文版收集清单（Article 6）含 assistant name', () => {
    expect(termsEn).toContain('account information (email address, salted hash digest of your login password, nickname, assistant name)');
  });

  it('中文版更新说明覆盖收集清单和注销清单两处变动', () => {
    expect(termsZh).toContain('并在收集的账号信息和注销时清除的信息里补上秘书名字');
  });

  it('英文版更新说明覆盖收集清单和注销清单两处变动', () => {
    expect(termsEn).toContain('and the assistant name was added to the account information collected and to the information cleared on account deletion');
  });

  it('中文版「不含您的邮箱、昵称和用户编号」仍然保留（GitHub 反馈不含昵称）', () => {
    expect(termsZh).toContain('不含您的邮箱、昵称和用户编号');
  });

  it('英文版 "without your email, nickname, or user ID" 仍然保留', () => {
    expect(termsEn).toContain('without your email, nickname, or user ID');
  });

  it('英文版不含汉字', () => {
    expect(termsEn).not.toMatch(/[一-鿿]/);
  });
});

describe('版本号', () => {
  it('升到 V2.1（2026-12-22）之后（日期字符串可以直接比较）', () => {
    expect(LEGAL_CURRENT_VERSION > '2026-12-21').toBe(true);
  });
});
