## MODIFIED Requirements

### Requirement: 进入充值页
已登录用户 SHALL 能从点数不足的横幅、设置页里余额那一行进入 `/billing`。没有登录的 SHALL 先去登录，登录后 SHALL 回到充值页。页头的「设置 ›」SHALL 打开设置页：从设置页进来的是退回去，从别处进来的、直接打开的、从支付宝回来的，也 SHALL 去设置页。浏览器后退 SHALL 照旧回上一页。

#### Scenario: 从横幅进来
- **WHEN** 点数用完的用户在主页点横幅，再按浏览器后退
- **THEN** SHALL 先显示充值页，再回到主页

#### Scenario: 从设置页进来
- **WHEN** 用户在设置页点余额那一行，再点返回
- **THEN** SHALL 先显示充值页，再回到设置页

#### Scenario: 没有登录
- **WHEN** 没有登录的人打开 `/billing`
- **THEN** SHALL 先显示登录页，登录后 SHALL 显示充值页

#### Scenario: 付完回来再点返回
- **WHEN** 用户从支付宝回到充值页，点页头的「设置 ›」
- **THEN** SHALL 显示设置页，SHALL NOT 回到支付宝
