## Purpose

让受信任的服务端调用方（博客服务器）在代访客调用登录、注册、发验证码和重置密码接口时，用服务密钥把访客的真实 IP 传给后端，使「每个 IP 每分钟 10 次」的限流按访客计数，而不是把所有访客算成调用方服务器的同一个 IP。没带有效密钥的请求不受任何影响。

## ADDED Requirements

### Requirement: 服务密钥由配置提供，可以关闭和轮换

系统 SHALL 从配置项 `auth.trusted_client_ip_keys`（字符串列表）读取服务密钥，每个密钥至少 32 个字符。配置项不写或为空列表时，本能力 SHALL 关闭，所有请求的行为 SHALL 与没有本能力时完全一样。配置了多个密钥时，其中任何一个都 SHALL 被视为有效；从列表里删掉的密钥重启后 SHALL 不再有效。配置项存在但不是字符串列表，或某个密钥短于 32 个字符时，后端 SHALL 启动失败，并 SHALL 只指出是第几项、什么原因，SHALL NOT 在报错里出现任何密钥的内容。

#### Scenario: 没有配置密钥

WHEN 配置里没有 `auth.trusted_client_ip_keys`，或它是空列表
THEN 带着 `X-Service-Key` 和 `X-Trusted-Client-IP` 的请求 SHALL 被当作没带这两个头处理。

#### Scenario: 轮换期间新旧密钥同时有效

WHEN 配置里同时有旧密钥和新密钥
THEN 带旧密钥的请求和带新密钥的请求 SHALL 都按有效密钥处理。

#### Scenario: 旧密钥被删除后失效

WHEN 旧密钥已从配置里删除并重启，博客服务器仍带着旧密钥请求
THEN 该请求 SHALL 按没带有效密钥处理。

#### Scenario: 密钥太短

WHEN 配置里有一个短于 32 个字符的密钥
THEN 后端 SHALL 启动失败，报错 SHALL 指出是列表里的第几项太短，SHALL NOT 包含该密钥的内容。

#### Scenario: 配置格式不对

WHEN `auth.trusted_client_ip_keys` 是单个字符串、数字或键值对，而不是字符串列表
THEN 后端 SHALL 启动失败，报错 SHALL 指出配置项的类型不对，SHALL NOT 包含其中的值。

### Requirement: 密钥有效时按访客 IP 限流

请求带有效的服务密钥（请求头 `X-Service-Key`）和一个合法的访客 IP（请求头 `X-Trusted-Client-IP`，只能是单个 IPv4 或 IPv6 地址）时，系统 SHALL 在登录、注册、发验证码和重置密码接口上按访客 IP 限制每分钟最多 10 个请求，而不是按连接来源的 IP；这四个接口 SHALL 共用同一份额度，与不带密钥时一致。IPv6 地址 SHALL 按所在的 /64 网段归并为同一个访客，IPv4 映射的 IPv6 地址 SHALL 按对应的 IPv4 地址计。

#### Scenario: 不同访客互不影响

WHEN 博客服务器带有效密钥，代访客 A（`203.0.113.7`）在一分钟内发出超过 10 个登录请求
THEN A 在该分钟内的后续请求 SHALL 被拒绝，返回 HTTP 429；同一时间代访客 B（`203.0.113.8`）发出的请求 SHALL 不受影响。

#### Scenario: 四个接口共用额度

WHEN 博客服务器带有效密钥，代同一访客在一分钟内共发出 10 个登录、注册、发验证码和重置密码请求
THEN 该访客同一分钟内的下一个这四类请求 SHALL 被拒绝，返回 HTTP 429。

#### Scenario: 同一个 IPv6 网段算同一个访客

WHEN 博客服务器带有效密钥，代两个只有后 64 位不同的 IPv6 访客地址在一分钟内合计发出超过 10 个请求
THEN 超出的请求 SHALL 被拒绝，返回 HTTP 429。

#### Scenario: IPv4 映射地址按 IPv4 计

WHEN 博客服务器带有效密钥，访客 IP 分别以 `203.0.113.7` 和 `::ffff:203.0.113.7` 的形式出现，合计超过 10 个请求
THEN 超出的请求 SHALL 被拒绝，返回 HTTP 429。

### Requirement: 没带有效密钥时行为和今天完全一样

请求没带服务密钥、密钥错误，或 `X-Service-Key` 出现了多次导致内容不是单个值时，系统 SHALL 忽略 `X-Service-Key` 和 `X-Trusted-Client-IP` 两个头，限流 SHALL 仍按连接来源的 IP（经过负载均衡器的上一跳）计数，响应 SHALL 与没带这两个头时完全一样，SHALL NOT 返回 401 或任何透露这个功能存在的信息。普通客户端 SHALL NOT 能通过 `X-Trusted-Client-IP` 或自己写的 `X-Forwarded-For` 改变限流使用的 IP。

#### Scenario: 没带密钥却带了访客 IP

WHEN 一个客户端只带 `X-Trusted-Client-IP: 203.0.113.9`，没带 `X-Service-Key`，在一分钟内发出超过 10 个登录请求
THEN 限流 SHALL 按它的连接来源 IP 计数，超出的请求 SHALL 被拒绝，返回 HTTP 429；它换一个 `X-Trusted-Client-IP` 的值 SHALL NOT 重置额度。

#### Scenario: 密钥错误

WHEN 一个客户端带错误的 `X-Service-Key` 和任意的 `X-Trusted-Client-IP` 请求登录
THEN 响应 SHALL 与没带这两个头时完全一样，限流 SHALL 按它的连接来源 IP 计数。

#### Scenario: 普通客户端伪造 X-Forwarded-For

WHEN 一个普通客户端在请求里自己写 `X-Forwarded-For: 198.51.100.1`，并在一分钟内发出超过 10 个登录请求
THEN 限流 SHALL 仍按负载均衡器看到的连接来源 IP 计数，超出的请求 SHALL 被拒绝，返回 HTTP 429。

#### Scenario: 服务密钥头重复

WHEN 请求里 `X-Service-Key` 出现了多次（即使每一次的值都是有效密钥）
THEN 系统 SHALL 按没带有效密钥处理。

### Requirement: 密钥有效但访客 IP 缺失或不合法时回退

请求带有效服务密钥，但 `X-Trusted-Client-IP` 缺失、为空、不是合法的 IP 地址、含有多个地址（例如逗号分隔的列表），或这个头出现了多次时，系统 SHALL 不报错、照常处理请求，限流 SHALL 回退为按连接来源的 IP（即调用方服务器自己的 IP）计数，并且这个请求仍 SHALL 计入服务密钥的总上限。

#### Scenario: 访客 IP 缺失

WHEN 博客服务器带有效密钥登录，但没带 `X-Trusted-Client-IP`
THEN 请求 SHALL 被正常处理，限流 SHALL 按博客服务器自己的 IP 计数。

#### Scenario: 访客 IP 不合法

WHEN 博客服务器带有效密钥，`X-Trusted-Client-IP` 的值是 `unknown`、`203.0.113.7, 10.0.0.1` 或空字符串
THEN 请求 SHALL 被正常处理，限流 SHALL 按博客服务器自己的 IP 计数，响应 SHALL NOT 是 400。

#### Scenario: 访客 IP 头重复

WHEN 博客服务器带有效密钥，`X-Trusted-Client-IP` 出现了两次
THEN 请求 SHALL 被正常处理，限流 SHALL 按博客服务器自己的 IP 计数，并 SHALL 计入总上限。

### Requirement: 带有效密钥的请求有总上限

系统 SHALL 对所有带有效服务密钥的请求合计限制每分钟最多 60 个（所有访客、所有有效密钥合计，只统计登录、注册、发验证码和重置密码接口），超过后这类请求 SHALL 被拒绝，返回 HTTP 429。没带有效密钥的请求 SHALL NOT 计入这个总上限，也 SHALL NOT 受它影响。

#### Scenario: 访客很多但每个都没超额

WHEN 博客服务器带有效密钥，代 100 个不同的访客在一分钟内各发 1 个登录请求
THEN 前 60 个请求 SHALL 被正常处理，之后同一分钟内的这类请求 SHALL 被拒绝，返回 HTTP 429。

#### Scenario: 总上限不影响普通客户端

WHEN 带有效密钥的请求已经用满当前分钟的总上限
THEN 没带有效密钥的客户端发来的登录请求 SHALL 仍按各自 IP 的额度正常处理。

#### Scenario: 额度每分钟恢复

WHEN 总上限被用满后过了一分钟
THEN 带有效密钥的请求 SHALL 再次被正常处理。

### Requirement: 访客 IP 的额度与直连的额度互不影响

按访客 IP 计数（带有效密钥的通道）和按连接来源 IP 计数（直连，包括 App）SHALL 分开记账：同一个 IP 地址即使两种方式都用，在一边用满额度也 SHALL NOT 影响另一边。

#### Scenario: 访客用满额度不影响 App 直连

WHEN 博客服务器带有效密钥，代访客 `203.0.113.7` 用满当前分钟的 10 次额度，同一分钟内一个 App 用户从 `203.0.113.7` 直接登录
THEN App 用户的登录请求 SHALL 被正常处理。

#### Scenario: 直连用满额度不影响博客访客

WHEN 一个 App 用户从 `203.0.113.7` 直接请求，用满当前分钟的 10 次额度，博客服务器同一分钟内带有效密钥代访客 `203.0.113.7` 登录
THEN 该访客的登录请求 SHALL 被正常处理。

### Requirement: 不限流的接口保持不限流

`refresh`、`logout` 接口 SHALL 继续不限流，即使请求带了有效服务密钥；这类请求 SHALL NOT 计入服务密钥的总上限。其他不限流的接口（如 `/users/me`、`/legal/*`）带不带这两个头 SHALL 都不受影响。

#### Scenario: 带密钥的刷新和登出

WHEN 博客服务器带有效密钥，一分钟内发出超过 60 个令牌刷新或登出请求
THEN 这些请求 SHALL 都被正常处理，SHALL NOT 返回 429。

#### Scenario: 总上限被用满时刷新仍可用

WHEN 带有效密钥的请求已经用满当前分钟的总上限
THEN 同一分钟内带有效密钥的令牌刷新请求 SHALL 仍被正常处理。

### Requirement: 密钥和访客 IP 不外泄、不挪作他用

服务密钥 SHALL 只存放在密钥存储（Secrets Manager）里，SHALL NOT 出现在日志、响应、错误信息、容器镜像或任何被 git 跟踪的文件中。访客 IP SHALL 只用于上述限流计数，SHALL NOT 写入日志，SHALL NOT 影响限流以外的任何行为。

#### Scenario: 日志里没有密钥和访客 IP

WHEN 博客服务器带有效密钥和访客 IP 请求登录，无论成功、失败或被限流
THEN 后端日志 SHALL NOT 包含服务密钥，也 SHALL NOT 包含 `X-Trusted-Client-IP` 的值。

#### Scenario: 响应里没有密钥

WHEN 带有效密钥的请求被限流或处理失败
THEN 响应内容 SHALL NOT 包含服务密钥。
