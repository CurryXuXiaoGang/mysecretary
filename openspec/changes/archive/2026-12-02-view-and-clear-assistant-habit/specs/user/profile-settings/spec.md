## ADDED Requirements

### Requirement: 查看和清除助手记住的习惯

已登录用户 SHALL 能查看和清除助手通过 `update_user_habit` 记下的习惯文字。`GET /users/me/habit` SHALL 返回 `{ habit: string }`，没有习惯文字时 `habit` 为空字符串；`DELETE /users/me/habit` SHALL 清除当前用户的习惯文字并返回 HTTP 200 和 `{ success: true }`，对没有习惯文字的用户重复调用也 SHALL 成功且没有副作用。两个接口都 MUST 需要登录，并且 SHALL 只作用于当前用户自己的数据。设置页 SHALL 提供「助手记住的习惯」入口：有内容时显示全文并提供「清除」操作，没有内容时说明助手还没有记住任何习惯；清除失败时 SHALL 提示「清除失败，请稍后重试」并保留原内容。

#### Scenario: 查看习惯文字

- **WHEN** 助手已经为用户记下了习惯，用户请求 `GET /users/me/habit`
- **THEN** 系统 SHALL 返回 HTTP 200 和包含该习惯全文的 `habit`

#### Scenario: 没有习惯文字

- **WHEN** 助手还没有为用户记下任何习惯，用户请求 `GET /users/me/habit`
- **THEN** 系统 SHALL 返回 `habit` 为空字符串

#### Scenario: 清除习惯文字

- **WHEN** 用户调用 `DELETE /users/me/habit`
- **THEN** 系统 SHALL 清除该用户的习惯文字，随后的 `GET /users/me/habit` SHALL 返回空字符串

#### Scenario: 重复清除没有副作用

- **WHEN** 用户在已经没有习惯文字时再次调用 `DELETE /users/me/habit`
- **THEN** 系统 SHALL 返回 HTTP 200 和 `{ success: true }`，不报错

#### Scenario: 只能看到和清除自己的

- **WHEN** 用户 A 清除了自己的习惯文字，用户 B 也有习惯文字
- **THEN** 用户 B 的习惯文字 SHALL 保持不变，用户 A 请求 `GET /users/me/habit` SHALL NOT 看到用户 B 的内容

#### Scenario: 未登录不能访问

- **WHEN** 没有携带有效令牌调用 `GET /users/me/habit` 或 `DELETE /users/me/habit`
- **THEN** 系统 SHALL 返回 HTTP 401，且 SHALL NOT 清除任何数据

#### Scenario: 设置页清除失败

- **WHEN** 用户在设置页点击「清除」，请求失败
- **THEN** 客户端 SHALL 提示「清除失败，请稍后重试」，对话框里仍显示原来的习惯文字
