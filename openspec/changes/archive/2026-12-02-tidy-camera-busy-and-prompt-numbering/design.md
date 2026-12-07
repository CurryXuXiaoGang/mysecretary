## Context

`streamChat` 里工具执行后：`const yieldResult = result.startsWith(IMAGE_PREFIX) ? '[已拍摄照片]' : result;`。`CameraService.capture()` 忙时返回 `__IMAGE_JPEG__BUSY`，同样以 `IMAGE_PREFIX` 开头，被当成拍照成功。下面给模型的 ToolMessage 已经单独排除了 `BUSY`，所以只有发给客户端的那一帧是错的。系统提示词（`buildSystemPrompt`）是一个很长的模板字符串，三个小节各自写了编号，编号没有统一。

## Goals / Non-Goals

**Goals**
- 客户端看到的繁忙提示如实；提示词规则编号连续。

**Non-Goals**
- 不改模型收到的内容，不改规则文字，不重新开放机器人工具。

## Decisions

### D1：把「给客户端的工具结果」抽成一个小函数
`toClientToolResult(result)`（`llm.service.ts` 里导出）：繁忙返回「[摄像头正忙，请稍后再试]」，其他图像结果返回「[已拍摄照片]」，非图像原样返回。抽出来才能不启动整个对话循环就测试。判断「繁忙」用和下面 ToolMessage 分支同一个常量，避免两处写法不一致。

### D2：规则编号改成 1–10，不动文字
「处理任务的规则」1–6 不变，「任务查找与语义匹配」改 7、8，「主动推断任务完成」改 9、10。提示词里没有任何地方按编号引用别的规则，所以只是改数字。测试检查「所有规则编号恰好是 1 到 N 且不重复」，以后加规则忘了改编号也会被发现。

## Risks / Trade-offs

- 提示词改了几个数字，理论上会让模型输出有极小的变化；规则文字完全一样，风险可以忽略。
- 繁忙提示目前碰不到（工具没开放），测试只能直接测函数，不能走完整对话循环。
