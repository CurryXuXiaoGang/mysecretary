# plugin/remote Specification

## Purpose
TBD - created by archiving change add-remote-plugins. Update Purpose after archive.

## Requirements

### Requirement: 只对名单里的账户开放
接外部服务的功能 SHALL 只对配置名单里的账户开放；名单为空时对所有人关闭。测试账户 SHALL 跟着主人账户走。不在名单里的账户 SHALL 看不到入口，相关接口 SHALL 返回 403，已有的外部服务插件 SHALL 不出现、不被调用；删除 SHALL 仍然可用。

#### Scenario: 不在名单
- **WHEN** 不在名单的账户请求列出某个地址的功能
- **THEN** 系统 SHALL 返回 403，并且 SHALL NOT 访问那个地址

### Requirement: 列出对方的功能并建成插件
用户 SHALL 能填地址和密钥方式（不用密钥、Bearer 密钥、自定义请求头密钥、写在网址参数里），看到对方提供的功能名和说明，从中选 1 到 5 个，填名字（最多 12 字）、图标字和颜色后保存。保存时系统 SHALL 以对方此刻给出的功能为准存下所选功能的名字、说明、参数结构和是否只读，插件编号 SHALL 以 `r-` 开头并自动装上。每个账户最多 10 个。

#### Scenario: 建一个
- **WHEN** 名单里的用户填了可访问的地址、选了 2 个功能并保存
- **THEN** 插件列表 SHALL 出现这个插件且已安装

#### Scenario: 密钥不对
- **WHEN** 对方拒绝了密钥
- **THEN** 系统 SHALL 说明是密钥不对；对方连不上时 SHALL 说明是连不上，两种提示不同

#### Scenario: 选了对方没有的功能
- **WHEN** 保存时所选的某个功能对方没有提供
- **THEN** 系统 SHALL 拒绝保存

### Requirement: 试一次
保存前用户 SHALL 能输入一句话试一次，看到和聊天里一样的结果卡片；试用会真的调用对方，按模型输出扣点，不保存任何东西。

#### Scenario: 试一次
- **WHEN** 用户填好功能后输入一句话点「试一次」
- **THEN** 页面 SHALL 显示结果卡片，插件列表 SHALL 没有新增

### Requirement: 聊天里使用
装了外部服务插件时，秘书 SHALL 能在用户提到相关的事时用它，结果 SHALL 以插件卡片显示在回复下面，卡片上 SHALL 标明内容来自哪个外部服务。没办成时秘书 SHALL 如实说。

#### Scenario: 查东西
- **WHEN** 用户说「在我的笔记里找一下周会纪要」
- **THEN** 回复下面 SHALL 出现带查询结果的卡片

#### Scenario: 对方连不上
- **WHEN** 调用时对方超时
- **THEN** 回复 SHALL 说明没办成，SHALL NOT 声称办好

### Requirement: 插件页说清楚
插件页 SHALL 显示：地址的主机名、连接状态、所选功能（名字、说明、会不会改对方的数据、是否已停用）、会发给对方什么、怎么断开和删除。

#### Scenario: 看插件页
- **WHEN** 用户打开外部服务插件的页面
- **THEN** 页面 SHALL 显示上述内容

### Requirement: 删除
用户 SHALL 能删除自己的外部服务插件，插件内容、停用记录、安装记录和密钥 SHALL 一起删掉。注销账号 SHALL 删掉这些数据。

#### Scenario: 卸载
- **WHEN** 用户卸载插件
- **THEN** 密钥和这个用户的停用记录 SHALL 删掉，插件内容保留

#### Scenario: 删除
- **WHEN** 用户删除插件
- **THEN** 数据库里 SHALL 不再有它的内容和密钥

### Requirement: 没标只读的功能可以标成只是查
对方没有声明只读与否的功能，用户 SHALL 能在勾选时标成「只是查」，并 SHALL 看到标错的后果；对方明确声明会改数据的 SHALL 不能标。这个标记 SHALL 存进插件包，插件页和审核材料 SHALL 看得出是用户标的。

#### Scenario: 先查再打开
- **WHEN** 对方两个功能都没标只读，用户把它们都标成只是查
- **THEN** 秘书查到以后 SHALL 能接着打开其中一篇

#### Scenario: 标明会改数据的
- **WHEN** 请求把对方标明会改数据的功能标成只是查
- **THEN** 系统 SHALL 拒绝保存

### Requirement: 结果可以复制
结果卡片里的内容 SHALL 能一键复制。

#### Scenario: 复制结果
- **WHEN** 聊天里出现外部服务的结果卡片
- **THEN** 卡片 SHALL 有复制

### Requirement: 能被插件市场上架
外部服务插件 SHALL 能把作者自己那份插件包交给市场，里面 SHALL NOT 有密钥；新版的服务地址和密钥方式和旧版不完全一样时 SHALL 拒绝；下架后留给装过的人的 SHALL 只有名字和图标，SHALL NOT 再访问对方。名单外的账户装了市场里的外部服务插件也 SHALL 看不到、用不了。

#### Scenario: 新版换地址
- **WHEN** 作者提交的新版换了服务地址
- **THEN** 系统 SHALL 拒绝，装过的人的密钥 SHALL NOT 发到新地址

#### Scenario: 下架
- **WHEN** 插件被下架
- **THEN** 装过的人 SHALL 只看到已下架的说明，系统 SHALL NOT 再访问对方

#### Scenario: 名单外的账户看市场
- **WHEN** 能用插件市场、但不在外部服务名单里的账户浏览市场
- **THEN** 外部服务插件 SHALL NOT 出现，SHALL NOT 能安装

#### Scenario: 作者删掉原件
- **WHEN** 作者删掉已经上架的外部服务插件
- **THEN** 市场里那一份 SHALL 下架
