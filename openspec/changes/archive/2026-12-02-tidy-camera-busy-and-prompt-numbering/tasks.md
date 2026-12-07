## 1. 先写失败的测试

- [x] 1.1 `llm.service.spec.ts` 增加：`toClientToolResult` 的三种情况（成功、繁忙、普通文本）；系统提示词里的规则编号恰好是 1 到 N 且不重复；验证：实现前失败
  - 实际：新增 `llm.service.prompt.spec.ts` 5 个用例；实现前全部失败（编号是 1,2,3,4,5,6,6,7,8,9；`toClientToolResult` 不存在）。

## 2. 实现

- [x] 2.1 抽出并导出 `toClientToolResult`，`streamChat` 改用它；规则编号改成 1–10；验证：新测试通过，原有 `llm.service` 测试不受影响
  - 实际：导出 `toClientToolResult`，`streamChat` 改用它，并用同一个常量判断繁忙；规则编号改成 1–10，规则文字没动。
- [x] 2.2 变异检查：去掉繁忙分支、把规则编号改回重复，对应用例变红；验证：恢复后全绿
  - 实际：3 个变异（去掉繁忙分支、编号改回重复、去掉成功占位）各让 1 个用例变红，恢复后 8 个全绿。

## 3. 验证和发布

- [x] 3.1 后端 `vitest` 全量通过，类型检查通过，`openspec validate tidy-camera-busy-and-prompt-numbering --strict` 通过
  - 实际：后端 31 个文件 407 个用例全过，类型检查通过，`--strict` 校验通过。
- [x] 3.2 随同批后端变更一起 `deploy/release.sh` 发布；验证：滚动完成、`/health` 200
  - 实际：已发布（用户确认后执行），镜像 `e5583a3e-dirty-130f691a`，运行 1/期望 1，滚动完成；`/health` 200。
- [x] 3.3 归档（同步进 `robot/control`）；验证：`openspec validate --specs` 通过
  - 实际：已把修改后的「摄像头拍照并将图像传入模型」同步进主规格 `robot/control`（要求数不变），`openspec validate --specs` 全过；变更已归档。
