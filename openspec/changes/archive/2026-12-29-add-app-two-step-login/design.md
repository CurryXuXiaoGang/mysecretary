## Context

见 proposal.md。约定：缺验证码或验证码错都是 401 加 `mfaRequired: true`；次数用满是 429 加 `retryAfterSeconds`，没有 `mfaRequired`。服务端先按完整密码校验，新版 App 不带 `code` 的第一次请求即使密码以 6 位数字结尾也能正确得到 `mfaRequired`。

## Goals / Non-Goals

**Goals：** 开了两步验证的账号在 App 里不用拼密码就能登录。
**Non-Goals：** 见 proposal.md「不做」。

## Decisions

- D1 `AuthState` 带 `mfaRequired` 和 `retryAfterSeconds`，登录页据此显示。放弃让 `login` 返回枚举：注册和登录共用一条认证路径，现有页面都从状态取错误。
- D2 输入框是否显示记在登录页自己：网络错误、429、密码错都不收起，只有改邮箱才收起。
- D3 第一次缺验证码时不显示服务端的提示：它是写给旧版 App 的「接在密码后面」，和新输入框矛盾。这是按「本次请求没带 `code`」判断的，不看文字。
- D4 验证码错时不清空，只全选，和现有规格「已输入的内容保持不变」一致。
- D5 429 只写一次等待时间，不做按钮倒计时：按钮禁用会让人没法换账号登录。

## 界面

<table><tr><th>改前</th><th>改后（收到 mfaRequired 之后）</th></tr><tr><td><pre>
| [邮箱          ]
| [密码          ]
| [     登录     ]
</pre></td><td><pre>
| [邮箱          ]
| [密码          ]
| [1 两步验证码  ]
|  2 请输入验证器里的 6 位验证码
| [     登录     ]
</pre></td></tr></table>

1 新增：数字键盘、只收 6 位数字、出现时自动聚焦。2 新增：说明文字。

只改 App 登录页，不涉及后端，不画影响范围图。

## Risks / Trade-offs

- 验证器丢了只有恢复码时 App 里登不了 → 先在网页账号页关闭两步验证；要在 App 里支持恢复码另开变更。
