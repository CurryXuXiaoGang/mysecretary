# 英文协议律师审阅清单

> **声明：** 本文件及所附英文协议（`terms.en.html`、`privacy.en.html`）均为对中文版本的**忠实译本**，不构成任何法律意见或建议。正式对外使用前，须由具有相关执业资质的律师审阅。

---

## 一、第十四条　法律适用与争议解决（用户协议）

**条款位置：** 用户协议 Article 14 Governing Law and Dispute Resolution

**为什么需要确认：** 中文原文规定适用中华人民共和国法律，并约定向被告住所地有管辖权的**人民法院**提起诉讼。对于非中国大陆用户，在其所在地司法管辖下，这一条款的可执行性存在不确定性；且"人民法院"（People's Court）这一术语对境外用户而言可能陌生。

**采用的译法：** "governed by the laws of the People's Republic of China" / "competent people's court at the defendant's domicile"。如实翻译，不作实质改动。建议律师确认：（1）对境外用户此条款是否有效；（2）是否需要为境外用户单独说明仲裁或其他争议解决途径。

---

## 二、个人信息出境 & 新加坡数据中心（隐私政策 Section 3(5) + Section 4 表格；用户协议 Article 6(3)）

**条款位置：** 隐私政策 Section 3(5) Cross-border transfer notice；用户协议 Article 6(3)

**为什么需要确认：** 中文原文按中国《个人信息保护法》(PIPL) 要求披露了境外接收方信息。英文译本面向可能位于欧盟（GDPR）、加拿大（PIPEDA）、美国（州级隐私法）等不同司法管辖区的用户，仅遵循 PIPL 框架的披露可能不满足这些地区对数据跨境传输的合规要求（如标准合同条款、充分性认定等）。

**采用的译法：** 如实翻译 PIPL 要求的全套披露内容（境外接收方、目的、方式、数据类型、权利行使途径）。经忠实性校对，"mainland China"（中国大陆）已全部改为"outside the territory of the People's Republic of China"（中华人民共和国境外），与中文原文"中华人民共和国境外"一一对应；部分较长句后第二次出现时使用"the PRC"缩写以保持可读性。建议律师确认是否需要针对 GDPR 等框架补充相应合规声明。

---

## 三、第五条（五）退款条款（用户协议）

**条款位置：** 用户协议 Article 5(5) Refunds

**为什么需要确认：** 中文约定退款"原路退回您的支付宝账户"，对于不使用支付宝的境外用户，此表述存在实际可行性问题（Alipay 在部分国家/地区不支持退款到本地账户）。此外，"最迟不超过 15 个工作日"时限在某些司法管辖区可能受当地消费者保护法规约束。

**采用的译法：** "goes back to your original Alipay account" / "no later than 15 business days"。与中文原文一致。建议律师就退款可行性和法定时限要求逐一确认。

---

## 四、第二条 & 第十二条　未成年人保护（用户协议）/ Section 6（隐私政策）

**条款位置：** 用户协议 Article 2、Article 12；隐私政策 Section 6

**为什么需要确认：** 中文"未满十四周岁"对应的监护人同意要求，以及相关处理规则，均基于中国《未成年人保护法》及《儿童个人信息保护规则》。在欧盟（GDPR 第 8 条，各成员国年龄线在 13–16 岁之间）、美国（COPPA，13 岁）等地区，未成年人保护的年龄门槛和合规要求不同。

**采用的译法：** "under 14"、"aged 14 to under 18"，法规名称翻为对应英文加拼音注括号，如 "Rules for the Protection of Children's Personal Information (Ertong Geren Xinxi Baohu Guize)"。建议律师确认法规名称的通行英译，以及是否需针对境外用户说明本软件不特意面向该地区未成年人。

---

## 五、中国法律法规名称的英译

**条款位置：** 用户协议多处；隐私政策 preamble、Section 6

**为什么需要确认：** 以下几部法规采用的是本译本中的英文通用译名，括注了拼音（而非中文字符，因英文版不允许出现汉字）。律师应确认这些译名是否与官方英文版或国际通行说法一致：

| 中文原文 | 本译本采用的英文 |
|---------|----------------|
| 《中华人民共和国个人信息保护法》 | Personal Information Protection Law of the People's Republic of China (PIPL) |
| 《网络数据安全管理条例》 | Regulations on Network Data Security Management (Wangluo Shuju Anquan Guanli Tiaoli) |
| 《中华人民共和国未成年人保护法》 | Law of the People's Republic of China on the Protection of Minors (Zhonghua Renmin Gongheguo Weichengnianren Baohufa) |
| 《儿童个人信息网络保护规定》 | Provisions on the Cyber Protection of Children's Personal Information (Ertong Geren Xinxi Wangluo Baohu Guiding) |
| 《儿童个人信息保护规则》 | Rules for the Protection of Children's Personal Information (Ertong Geren Xinxi Baohu Guize) |

---

## 六、App 界面退款规则与协议文本的对应关系，以及中文原版内部的不一致

**条款位置：** 用户协议 Article 5(5)；前端 `frontend/lib/l10n/app_en.arb` 的 `refundRule1`–`refundRule4`

**为什么需要确认：** 中文原文内部存在预先存在的不一致，英文版忠实地反映了各文件各自的措辞，但这一差异需由业主/律师裁定并统一：

1. **用户协议 第五条（五）**（`terms.zh.html`）写的是**"注册赠送的点数"**（registration bonus points）不可退款；
2. **App 界面退款规则 `refundRule3`**（`app_zh.arb`）写的是**"赠送的点数"**（all bonus points）不可退款——范围更广；
3. **用户协议 第五条（二）**写的是所有"赠送点数"均"不计入可退款金额"。

英文处理方式：
- `terms.en.html` Article 5(5) 忠实译自协议原文："**Points granted as a registration bonus** are not refundable and do not count toward the refund amount."
- `app_en.arb` `refundRule3` 忠实译自 ARB 中文："**Bonus points** are not refundable and don't count toward the refund amount."（未改动）

两者措辞不同，是刻意为之以忠实各自的中文原文。**建议业主和律师确认退款规则的真实意图**（是仅注册赠送不可退、还是所有赠送都不可退），然后在同一次修订中同步更新用户协议中文版、App 中文 ARB、英文协议和英文 ARB，并升级 `LEGAL_CURRENT_VERSION`。

此外，建议律师以界面展示版本为准，核实完整段落是否传达了全部约束条件（尤其是"已消耗点数不予退还"这一前置说明在 ARB 中未单独列出）。

---

## 七、V1.3 新增联网搜索（Tavily）披露的英文译文

**条款位置：** 用户协议 Article 6(2)、Article 9(3)；隐私政策 Section 2(1)、Section 4 委托处理表格、Section 7 版本历史

**为什么需要确认：** V1.3 在中文版各处新增了对联网搜索服务商 Tavily 的披露，英文译本（`terms.en.html`、`privacy.en.html`）已对应更新，披露内容与中文版一一对应：处理目的（查询实时信息/检索公开网页）、处理方式（发送搜索关键词；不发送账号信息）、涉及个人信息（搜索关键词）。建议律师确认：（1）英文措辞是否准确传达中文原文含义，特别是"联网搜索服务商"译为"web-search service provider"是否恰当；（2）针对 GDPR 等框架，是否需要额外说明此类处理的法律依据（合法利益/合同履行等）。

---

## 八、统一社会信用代码占位符

**条款位置：** 用户协议 preamble；隐私政策 preamble

**为什么需要确认：** 中文原文中该字段为 `XXXXXXXXXXXXXXXXXX` 占位符，并附注"这是开源代码，不用于商业目的，如需商用请填上社会信用代码"。英文版保留了这一占位符和注释（译为 "this is open-source code, not for commercial use; if you intend to use it commercially, please fill in the social credit code"）。**正式商用前必须替换为真实信用代码，并由律师确认主体信息完整性。**
