## MODIFIED Requirements

### Requirement: 插件入口和地址
第二行导航 SHALL 有「插件」入口，打开 `/plugins`。`/plugins/<编号>` SHALL 是插件详情，`/plugin/<编号>` SHALL 是插件自己的页面，直接打开或刷新 SHALL 显示同一个插件。插件不存在或对当前用户不可用时 SHALL 显示「插件不存在」；取回失败 SHALL 显示原因和重试。没安装就打开插件自己的页面时 SHALL 转到它的详情页。

#### Scenario: 没安装就打开
- **WHEN** 用户打开一个没安装的插件自己的页面
- **THEN** SHALL 转到它的详情页

#### Scenario: 从主页进入
- **WHEN** 用户在主页点第二行的「插件」，再点「聊天与日历」
- **THEN** SHALL 显示插件列表，回到主页后聊天里没发出的草稿 SHALL 还在

#### Scenario: 不存在的插件
- **WHEN** 用户打开 `/plugins/no-such-plugin`
- **THEN** SHALL 显示「插件不存在」，SHALL NOT 显示重试

## ADDED Requirements

### Requirement: 插件列表和市场按宽度排卡片
插件列表和插件市场 SHALL 按视口宽度排：不小于 1024 像素一排三张卡片，640 到 1023 像素一排两张，更窄是一列列表。「我的插件」「市场」两个按钮 SHALL 和内容左右对齐，SHALL NOT 贴着屏幕边。

#### Scenario: 电脑上看已安装的插件
- **WHEN** 装了六个插件的用户在 1440 像素宽的浏览器里打开插件列表
- **THEN** SHALL 分两排、每排三张卡片

#### Scenario: 手机上看市场按钮
- **WHEN** 用户在 390 像素宽的浏览器里打开插件列表
- **THEN** 「我的插件」「市场」两个按钮左右 SHALL 留白
