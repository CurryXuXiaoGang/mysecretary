## MODIFIED Requirements

### Requirement: 摄像头拍照并将图像传入模型

摄像头服务 SHALL 调用 `rpicam-jpeg` 命令行工具拍摄一张分辨率为 640×480 的 JPEG 照片（曝光时间 500ms），将其以 Base64 编码附加前缀 `__IMAGE_JPEG__` 返回。收到图像后，LLM 服务 MUST 将其以 `image_url` content block（`data:image/jpeg;base64,<b64>`）构造为 ToolMessage 传入下一轮模型调用，使模型能够"看到"现场画面。临时文件保存在系统 temp 目录，拍照后 MUST 删除。发给客户端的 `tool_result` 帧里 SHALL NOT 带图像数据：拍照成功时显示「[已拍摄照片]」，摄像头繁忙时显示「[摄像头正忙，请稍后再试]」。

#### Scenario: 拍照成功
- **WHEN** `capture_image` 工具被调用且摄像头空闲
- **THEN** 系统 SHALL 执行 `rpicam-jpeg -o <tmp>.jpg --width 640 --height 480 -t 500 --nopreview`，读取文件后以 `image_url` block 传入模型，并删除临时文件，客户端收到的 `tool_result` SHALL 为「[已拍摄照片]」

#### Scenario: 摄像头繁忙
- **WHEN** 一次拍照正在进行期间再次调用 `capture_image`
- **THEN** 系统 SHALL 立即返回 `__IMAGE_JPEG__BUSY`，不启动新的拍照进程，模型收到的工具结果 SHALL 是该原始文本，客户端收到的 `tool_result` SHALL 为「[摄像头正忙，请稍后再试]」而不是「[已拍摄照片]」

#### Scenario: 拍照失败
- **WHEN** `rpicam-jpeg` 命令退出非零状态（如摄像头未连接）
- **THEN** 系统 SHALL 抛出"拍照失败：<原始错误>"，模型收到工具执行出错信息
