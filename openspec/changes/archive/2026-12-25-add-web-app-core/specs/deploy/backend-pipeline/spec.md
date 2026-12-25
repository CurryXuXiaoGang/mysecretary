## ADDED Requirements

### Requirement: 网页改动随后端一起部署
合并到 main 的改动涉及网页目录 `web/`（不含测试文件）时，系统 SHALL 按后端部署流程部署，部署出的版本 SHALL 同时包含该提交的网页和后端；后端 release 的说明 SHALL 包含这类提交。网页构建失败时 SHALL NOT 发布新版本。

#### Scenario: 只改网页
- **WHEN** 一个只改了网页页面的 PR 合并到 main
- **THEN** 系统 SHALL 部署新版本，网页显示改动

#### Scenario: 网页构建失败
- **WHEN** 网页无法构建
- **THEN** 部署 SHALL 失败，线上 SHALL 保持旧版本
