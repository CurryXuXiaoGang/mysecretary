## MODIFIED Requirements

### Requirement: 网页上的自建插件
自建插件 SHALL 带「我建的」标签，能打开、安装、卸载、编辑（见 `web/plugin-builder`）和删除。删除前 SHALL 确认，说明插件和它记下的内容都会删除；删除后 SHALL 回到插件列表。

读不出来的自建插件 SHALL 带「需要修改」标签。能新建插件的用户点它 SHALL 打开编辑，编辑页上 SHALL 也能删除它；其他用户点它 SHALL 说明内容读不出来，可以删除或取消。

#### Scenario: 删除
- **WHEN** 用户删除自己建的插件并确认
- **THEN** SHALL 回到列表，这个插件 SHALL 不再出现，手机上刷新后也没有

#### Scenario: 读不出来的插件
- **WHEN** 能新建插件的用户点一个带「需要修改」标签的插件
- **THEN** SHALL 打开编辑，不对的地方当场标红；改好保存后 SHALL 能照常打开

#### Scenario: 改不好就删掉
- **WHEN** 用户打开一个连内容都取不出来的插件的编辑页
- **THEN** SHALL 说明原因，SHALL 仍能删除它
