## ADDED Requirements

### Requirement: PR 检查网页改动
指向 main 的 PR 改到网页目录 `web/` 时，检查流程 SHALL 运行网页一组（静态检查、测试、构建），其结果 SHALL 计入聚合检查；没改到时 SHALL 跳过。

#### Scenario: 网页测试失败
- **WHEN** PR 的网页测试失败
- **THEN** 聚合检查 SHALL 失败

#### Scenario: 只改后端
- **WHEN** PR 只改后端
- **THEN** 网页一组 SHALL 被跳过
