import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { LEGAL_CURRENT_VERSION } from './legal.seed';

// 对应 openspec/changes/refine-legal-for-global-stores/specs/legal/consent/spec.md 的各条要求

const EMAIL = 'support@curryxu.com';
const ZH = ['terms.zh.html', 'privacy.zh.html'];
const EN = ['terms.en.html', 'privacy.en.html'];

const read = (name: string) => fs.readFileSync(path.join(__dirname, 'seeds', name), 'utf8');
const clause = (html: string, marker: string) => {
  const start = html.indexOf(marker);
  expect(start, `找不到「${marker}」`).toBeGreaterThan(-1);
  return html.slice(start, html.indexOf('</p>', start));
};
// 接收方表格是 4 列的那张表，保存期限表只有 2 列，别取到后者
const rowOf = (html: string, party: string) => {
  const row = (html.match(/<tr>[\s\S]*?<\/tr>/g) ?? []).find((r) => r.includes(party) && (r.match(/<td>/g) ?? []).length === 4);
  expect(row, `接收方表格里找不到「${party}」`).toBeDefined();
  return row as string;
};
// 英文断言不区分大小写：句首大写不该让测试失败
const hasText = (html: string, part: string) => html.toLowerCase().includes(part.toLowerCase());
const cellsOf = (row: string) => [...row.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => m[1]);

describe('协议内容：运营者主体和联系方式', () => {
  it('四份文档写同一个联系邮箱', () => {
    for (const name of [...ZH, ...EN]) expect(read(name), name).toContain(EMAIL);
  });

  it('中文版载明徐小刚，英文版载明 Xiaogang Xu', () => {
    for (const name of ZH) expect(read(name), name).toContain('徐小刚');
    for (const name of EN) expect(read(name), name).toContain('Xiaogang Xu');
  });

  it('不含信用代码、工作室、占位电话和旧产品名', () => {
    for (const name of ZH) {
      for (const bad of ['统一社会信用代码', '工作室', '400-000-0000', '智能日程助手', 'XXXXXXXX']) expect(read(name), `${name} ${bad}`).not.toContain(bad);
    }
    for (const name of EN) {
      for (const bad of ['social credit code', 'Studio', '400-000-0000', 'Smart Schedule Assistant', 'XXXXXXXX']) expect(read(name), `${name} ${bad}`).not.toContain(bad);
    }
  });

  it('中文版称「我的秘书」，英文版称 mysecretary', () => {
    for (const name of ZH) expect(read(name), name).toContain('我的秘书');
    for (const name of EN) expect(read(name), name).toContain('mysecretary');
  });

  it('英文版没有汉字', () => {
    for (const name of EN) expect(read(name), name).not.toMatch(/[一-鿿]/);
  });

  it.each(['terms', 'privacy'])('%s：英文版与中文版结构一一对应', (type) => {
    const count = (html: string, tag: string) => (html.match(new RegExp(`<${tag}[\\s>]`, 'gi')) ?? []).length;
    const zh = read(`${type}.zh.html`);
    const en = read(`${type}.en.html`);
    for (const tag of ['h1', 'h2', 'h3', 'p', 'li', 'ul', 'ol', 'table', 'tr', 'td', 'th', 'strong']) {
      expect(count(en, tag), `${type} <${tag}>`).toBe(count(zh, tag));
    }
  });

  it('描述邮箱注册和密码的加盐哈希，不再提阿里云或微信', () => {
    expect(read('terms.zh.html')).toContain('邮箱注册');
    expect(read('privacy.zh.html')).toContain('加盐哈希');
    expect(read('terms.en.html')).toMatch(/email/i);
    expect(read('privacy.en.html')).toMatch(/salted hash/i);
    for (const name of [...ZH, ...EN]) expect(read(name), name).not.toMatch(/阿里云|微信|Alibaba|Aliyun|WeChat/i);
  });
});

describe('协议内容：不声称系统没有的功能', () => {
  it('中文版不含年龄档位、时长限制、内容审查、电子发票、操作审计', () => {
    for (const name of ZH) {
      for (const bad of ['年龄档位', '使用时长提醒', '连续使用限制', '内容审查', '电子发票', '操作审计', '应急管理', '内容进行标识', '不会读取您的既有日程']) {
        expect(read(name), `${name} ${bad}`).not.toContain(bad);
      }
    }
  });

  it('英文版不含 age bracket、usage time、invoice、operation auditing 等', () => {
    for (const name of EN) {
      for (const bad of [/age bracket/i, /usage time/i, /continuous usage/i, /invoice/i, /operation auditing/i, /emergency (management|response)/i, /review and filter/i, /do not read your existing calendar/i]) {
        expect(read(name), `${name} ${bad}`).not.toMatch(bad);
      }
    }
  });

  it('日历说明与实现一致：只处理带本 App 标记的事件，本地查询，不上传日历内容，服务器只收回执', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['带有本 App 标记', '在您的设备本地按时间范围查询日历', '不会把日历内容上传到服务器', '同步日期、任务条数']) expect(zh, part).toContain(part);
    const en = read('privacy.en.html');
    for (const part of ["carry this app's marker", 'queries your calendar locally on your device by time range', 'does not upload calendar content to our servers', 'the sync date, the number of tasks']) expect(en, part).toContain(part);
  });
});

describe('协议内容：最低使用年龄', () => {
  it('四份文档都载明 16 周岁', () => {
    for (const name of ZH) expect(read(name), name).toMatch(/16周岁/);
    for (const name of EN) expect(read(name), name).toMatch(/16 years/);
  });

  it('不含按 14 周岁分档的流程', () => {
    for (const name of ZH) expect(read(name), name).not.toContain('十四周岁');
    for (const name of EN) expect(read(name), name).not.toMatch(/under 14|aged 14/i);
  });

  it('用户协议写明不满 16 周岁不得使用，发现后停止服务并删除数据', () => {
    const zh = read('terms.zh.html');
    expect(zh).toContain('不满16周岁');
    expect(zh).toContain('停止向其提供服务并删除');
    const en = read('terms.en.html');
    expect(en).toMatch(/under 16/);
    expect(en).toMatch(/stop providing the Service .* and delete/i);
  });
});

describe('隐私政策：接收方表格', () => {
  const ZH_PARTIES: [string, RegExp][] = [
    ['亚马逊云科技', /新加坡/],
    ['DeepSeek', /中国境内/],
    ['Tavily', /美国/],
    ['支付宝', /中国/],
    ['Apple', /美国/],
    ['GitHub', /美国/],
  ];
  const EN_PARTIES: [string, RegExp][] = [
    ['Amazon Web Services', /Singapore/],
    ['DeepSeek', /mainland China/],
    ['Tavily', /United States/],
    ['Alipay', /China/],
    ['Apple', /United States/],
    ['GitHub', /United States/],
  ];

  it('中文版每个接收方一行，含目的、数据和所在地四列', () => {
    const html = read('privacy.zh.html');
    for (const [party, location] of ZH_PARTIES) {
      const cells = cellsOf(rowOf(html, party));
      expect(cells, party).toHaveLength(4);
      expect(cells.every((c) => c.trim().length > 0), party).toBe(true);
      expect(cells[3], `${party} 所在地`).toMatch(location);
    }
  });

  it('英文版每个接收方一行，含目的、数据和所在地四列', () => {
    const html = read('privacy.en.html');
    for (const [party, location] of EN_PARTIES) {
      const cells = cellsOf(rowOf(html, party));
      expect(cells, party).toHaveLength(4);
      expect(cells.every((c) => c.trim().length > 0), party).toBe(true);
      expect(cells[3], `${party} location`).toMatch(location);
    }
  });

  it('披露聊天内容发往中国境内的 DeepSeek，数据存储在新加坡', () => {
    const zh = read('privacy.zh.html');
    expect(zh).toContain('新加坡的亚马逊云科技');
    expect(zh).toMatch(/聊天内容[^。]*DeepSeek[^。]*中国境内/);
    const en = read('privacy.en.html');
    expect(en).toContain('Amazon Web Services data centers in Singapore');
    expect(en).toMatch(/chat content[^.]*DeepSeek[^.]*mainland China/i);
  });

  it('联网搜索只发搜索关键词，不发账号信息', () => {
    expect(cellsOf(rowOf(read('privacy.zh.html'), 'Tavily')).join(' ')).toMatch(/搜索关键词.*不发送账号信息/);
    expect(cellsOf(rowOf(read('privacy.en.html'), 'Tavily')).join(' ')).toMatch(/search keywords.*account information is not sent/i);
  });

  it('Tavily 披露完整：公司名、保存并用于改进其服务、保存期限以其政策为准、官方链接和联系方式', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['AlphaAI Technologies Inc.', '保存并用于改进其服务', '以对方隐私政策为准', 'https://tavily.com/privacy', 'support@tavily.com', 'Privacy Inquiry']) expect(zh, part).toContain(part);
    const en = read('privacy.en.html');
    for (const part of ['AlphaAI Technologies Inc.', 'retain and use them to improve its services', "governed by Tavily's privacy policy", 'https://tavily.com/privacy', 'support@tavily.com', 'Privacy Inquiry']) expect(en, part).toContain(part);
    expect(read('terms.zh.html')).toContain('可能保存关键词并用于改进其服务');
    expect(read('terms.en.html')).toContain('may retain the keywords and use them to improve its services');
  });

  it('声明不出售个人信息、不含广告和第三方统计 SDK、不做跨应用跟踪', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['不出售您的个人信息', '不含广告和第三方统计 SDK', '不做跨应用跟踪']) expect(zh, part).toContain(part);
    const en = read('privacy.en.html');
    for (const part of ['do not sell your personal information', 'no advertising or third-party analytics SDKs', 'does not track you across other apps']) expect(en, part).toContain(part);
  });
});

describe('协议内容：意见反馈和错误日志会公开', () => {
  it('隐私政策说明反馈匿名公开到 GitHub，已公开的内容不因注销撤回', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['GitHub', '匿名公开', '不会因您注销账号而撤回']) expect(zh, part).toContain(part);
    const en = read('privacy.en.html');
    for (const part of ['GitHub', 'anonymously', 'will not be withdrawn when you delete your account']) expect(en, part).toContain(part);
  });

  it('隐私政策说明错误日志经脱敏后可能成为公开 Issue', () => {
    expect(read('privacy.zh.html')).toMatch(/错误日志[^。]*脱敏[^。]*公开/);
    expect(read('privacy.en.html')).toMatch(/error logs[^.]*redacted[^.]*public/i);
  });

  it('用户协议写明提交反馈即同意匿名公开', () => {
    expect(read('terms.zh.html')).toContain('提交意见反馈即视为您同意其内容被匿名公开');
    expect(read('terms.en.html')).toContain('By submitting feedback you consent to its anonymous publication');
  });
});

describe('隐私政策：语音输入', () => {
  it('中文版说明按住说话的音频经我们的服务器实时转给 Amazon Transcribe，不保存录音，键盘听写由系统厂商处理', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['按住说话输入', '经加密连接实时发送到我们的服务器', 'Amazon Transcribe', '我们不保存录音', '也不记录识别出的文字', '键盘自带的听写', '关闭麦克风权限', '不影响文字聊天']) expect(zh, part).toContain(part);
    expect(zh).not.toContain('可能由设备操作系统');
  });

  it('英文版同样说明', () => {
    const en = read('privacy.en.html');
    for (const part of ['press-and-hold voice input', 'in real time to our servers', 'Amazon Transcribe', 'we do not store recordings', 'we do not log the recognized text', "keyboard's built-in dictation", 'does not affect text chat']) expect(hasText(en, part), part).toBe(true);
  });

  it('用途和接收方表格都写了转写语音，且不保存音频', () => {
    expect(read('privacy.zh.html')).toContain('您按住说话时转写您的声音');
    expect(read('privacy.en.html')).toContain('transcribing your voice when you press and hold to speak');
    for (const [name, party] of [['privacy.zh.html', '亚马逊云科技'], ['privacy.en.html', 'Amazon Web Services']] as const) {
      const row = cellsOf(rowOf(read(name), party)).join(' ');
      expect(row, `${name} Transcribe 行`).toContain('Amazon Transcribe');
      expect(row, `${name} 不保存音频`).toMatch(/不保存|not stored/);
    }
  });

  it('日志说明：服务日志带用户编号和每次语音识别的用量信息，不含音频和识别出的文字', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['服务日志里还会带您的用户编号', '每次语音识别的时长、音频大小、识别字数', '不含音频和识别出的文字']) expect(zh, part).toContain(part);
    const en = read('privacy.en.html');
    for (const part of ['Service logs also carry your user ID', 'for each voice recognition session (duration, audio size, number of recognized characters)', 'but not the audio or the recognized text']) expect(hasText(en, part), part).toBe(true);
  });

  it('用户协议说明按住说话由 Amazon Transcribe 转写，不保存录音', () => {
    expect(read('terms.zh.html')).toContain('经我们的服务器实时转发给 Amazon Transcribe 转写');
    expect(read('terms.en.html')).toContain('forwarded in real time through our servers to Amazon Transcribe for transcription');
  });
});

describe('协议内容：保存期限和注销后保留的数据', () => {
  it('隐私政策载明验证码 24 小时、服务日志 14 天、访问日志 30 天、备份 7 天', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['24小时', '14天', '30天', '7天']) expect(zh, part).toContain(part);
    const en = read('privacy.en.html');
    for (const part of ['24 hours', '14 days', '30 days', '7 days']) expect(en, part).toContain(part);
  });

  it('隐私政策和用户协议载明注销后保留充值订单、点数流水和余额', () => {
    for (const name of ['privacy.zh.html', 'terms.zh.html']) {
      const html = read(name);
      expect(html, name).toContain('充值订单');
      expect(html, name).toContain('点数流水');
    }
    for (const name of ['privacy.en.html', 'terms.en.html']) {
      const html = read(name);
      expect(hasText(html, 'top-up orders'), `${name} top-up orders`).toBe(true);
      expect(hasText(html, 'points transactions'), `${name} points transactions`).toBe(true);
    }
  });

  it('隐私政策载明注销时清除的数据范围', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['聊天消息', '任务', '习惯', '反馈', '邮箱', '密码摘要', '昵称']) expect(zh, part).toContain(part);
  });
});

describe('隐私政策：用户权利和答复时限', () => {
  it('中文版列出权利、自助途径和 30 天答复，不含 15 个工作日', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['导出', '撤回同意', '反对', '投诉', '30天内', '在 App 内自助注销账号', '助手记住的习惯']) expect(zh, part).toContain(part);
    for (const name of ZH) expect(read(name), name).not.toMatch(/15\s*个工作日/);
  });

  it('英文版列出权利、自助途径和 30 天答复，不含 15 business days', () => {
    const en = read('privacy.en.html');
    for (const part of ['export', 'withdraw your consent', 'object', 'complaint', 'within 30 days', 'delete your account in the app', 'habits']) expect(hasText(en, part), part).toBe(true);
    for (const name of EN) expect(read(name), name).not.toMatch(/15 business days/i);
  });
});

describe('用户协议：法律适用、语言版本和商店条款', () => {
  it('适用中华人民共和国法律，保留不可放弃的消费者权利，向开发者住所地法院起诉', () => {
    const zh = read('terms.zh.html');
    for (const part of ['中华人民共和国法律', '不可放弃', '开发者住所地']) expect(zh, part).toContain(part);
    expect(zh).not.toContain('被告住所地');
    const en = read('terms.en.html');
    for (const part of ["laws of the People's Republic of China", 'mandatory', "developer's place of residence"]) expect(en, part).toContain(part);
    expect(en).not.toMatch(/defendant/i);
  });

  it('两个语言版本冲突时以界面语言对应的版本为准', () => {
    expect(read('terms.zh.html')).toContain('以您在 App 界面中使用的语言对应的版本为准');
    expect(read('terms.en.html')).toContain('the version in the language you use in the app interface shall prevail');
  });

  it('商店条款：协议只在用户和开发者之间，Apple 是第三方受益人，商店内购适用商店退款规则', () => {
    const zh = read('terms.zh.html');
    for (const part of ['Apple 和 Google 不是本协议的一方', '第三方受益人', '商店的退款规则', '维护和支持', '禁运', '商店页面展示']) expect(zh, part).toContain(part);
    const en = read('terms.en.html');
    for (const part of ['Apple and Google are not parties to this agreement', 'third-party beneficiary', 'refund rules of the store', 'maintenance and support', 'embargo', 'displayed on the store page']) expect(hasText(en, part), part).toBe(true);
  });
});

describe('用户协议：计费和退款', () => {
  it('支付按渠道写，以充值页展示为准，目前 Android 上为支付宝', () => {
    const zh = read('terms.zh.html');
    expect(zh).toContain('以 App 内充值页展示为准');
    expect(zh).toContain('目前 Android 上为支付宝');
    const en = read('terms.en.html');
    expect(en).toContain('as shown on the in-app top-up page');
    expect(en).toContain('currently Alipay on Android');
  });

  it('中文退款条款与 App 公示规则和后端判定一致，不承诺固定到账天数', () => {
    const text = clause(read('terms.zh.html'), '（五）退款');
    for (const part of ['已消耗的点数不予退还', '付款后两个月内', '一点都尚未被消耗', '该笔订单的实际支付金额', '原路退回', '赠送的点数（目前仅有新用户注册赠送）不可退款', '不计入可退款金额', '先使用赠送点数，再按充值时间由早到晚使用', '联网搜索']) {
      expect(text, part).toContain(part);
    }
    expect(text).not.toMatch(/\d+\s*个工作日/);
  });

  it('英文退款条款与中文一致', () => {
    const text = clause(read('terms.en.html'), '(5) Refunds');
    for (const part of ['Consumed points are non-refundable', 'two months', 'none of the points', 'actually paid', 'original', 'currently only the new-user registration bonus', 'do not count toward the refundable amount', 'earliest to latest', 'web search']) {
      expect(text, part).toContain(part);
    }
    expect(text).not.toMatch(/\d+ business days/i);
  });

  it('旧的部分退款承诺不再出现', () => {
    const html = read('terms.zh.html');
    expect(html).not.toContain('就尚未消耗的充值点数申请退款');
    expect(html).not.toContain('按比例相应扣减');
  });
});

describe('协议版本', () => {
  it('版本号比已发布的 V2.0（2026-12-21）更晚，四份文档标记 V2.1 和同一个生效日期，并说明本次变化', () => {
    expect(LEGAL_CURRENT_VERSION).toBe('2026-12-22');
    expect(LEGAL_CURRENT_VERSION > '2026-12-21').toBe(true);
    for (const name of ZH) {
      const html = read(name);
      expect(html, name).toContain('V2.1');
      expect(html, name).toContain('2026年12月22日');
      expect(html, name).toContain('本次更新（V2.1）的主要变化');
      expect(html, name).toContain('此前（V2.0）的主要变化');
      expect(html, name).toContain('此前（V1.4）的主要变化');
    }
    for (const name of EN) {
      const html = read(name);
      expect(html, name).toContain('V2.1');
      expect(html, name).toContain('December 22, 2026');
      expect(html, name).toContain('Main changes in this update (V2.1)');
      expect(html, name).toContain('Main changes in the previous update (V2.0)');
    }
  });

  it('隐私政策的版本历史里有 V1.4（2026-12-20）', () => {
    expect(read('privacy.zh.html')).toContain('2026年12月20日生效的V1.4');
    expect(read('privacy.en.html')).toContain('V1.4 effective December 20, 2026');
  });

  it('隐私政策的版本历史里有 V2.0（2026-12-21）', () => {
    expect(read('privacy.zh.html')).toContain('2026年12月21日生效的V2.0');
    expect(read('privacy.en.html')).toContain('V2.0 effective December 21, 2026');
  });
});

describe('插件', () => {
  it('隐私政策写明插件信息：安装记录、新闻摘要只留最近一天、卸载时删除，原来的（九）顺延为（十）', () => {
    const zh = read('privacy.zh.html');
    for (const part of ['（九）插件信息', '每人只保留最近一天的那一份', '卸载插件时，我们会删除该插件为您保存的数据', '（十）我们不收集']) {
      expect(zh, part).toContain(part);
    }
    const en = read('privacy.en.html');
    for (const part of ['(9) Plugin information', 'we keep only your most recent day', 'When you uninstall a plugin, we delete the data it saved for you', '(10) We do not collect']) {
      expect(en, part).toContain(part);
    }
  });

  it('隐私政策的保存期限表有插件两行，DeepSeek 一行写明挑新闻只发公开候选', () => {
    const zh = read('privacy.zh.html');
    expect(zh).toContain('<tr><td>插件安装记录</td><td>保存到您卸载该插件或注销账号</td></tr>');
    expect(zh).toContain('<tr><td>「每日AI新闻」生成的新闻摘要</td><td>每人只保留最近一天的一份；卸载插件或注销账号时删除</td></tr>');
    expect(zh).toContain('挑选新闻时只有公开的新闻候选、日期和界面语言');
    const en = read('privacy.en.html');
    expect(en).toContain('<tr><td>Plugin installation records</td><td>Kept until you uninstall the plugin or delete your account</td></tr>');
    expect(en).toContain('<tr><td>News summaries generated by Daily AI News</td><td>Only your most recent day is kept; deleted when you uninstall the plugin or delete your account</td></tr>');
    expect(en).toContain('for picking news, only public news candidates, the date, and your interface language');
  });

  it('用户协议的服务清单有插件', () => {
    const zh = read('terms.zh.html');
    expect(zh).toContain('联网搜索（可选）、插件（可选）、点数计费与充值');
    expect(zh).toContain('6.插件（可选，例如「每日AI新闻」，按插件详情页公示的口径扣点）；7.点数计费与充值等配套功能');
    const en = read('terms.en.html');
    expect(en).toContain('web search (optional), plugins (optional), points billing and top-ups');
    expect(en).toContain("6. plugins (optional, such as Daily AI News, with points charged as shown on the plugin's detail page); 7. points billing, top-ups, and other ancillary features");
  });
});
