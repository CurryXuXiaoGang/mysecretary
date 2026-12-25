## ADDED Requirements

### Requirement: 动作返回新页面后的显示
插件动作返回了新的页面说明书时，App SHALL 整页替换并回到顶部，输入框 SHALL 清空。只返回提示、没有新页面，或者动作失败时，App SHALL 保留原来的页面、位置和已输入的文字。输入框没有内容（含只有空白）时，提交按钮 SHALL 不可用。飞书笔记的内容已经存好、只是没能重新取回列表时，插件 SHALL 仍返回新页面，SHALL NOT 让用户以为没存上而再存一次。

#### Scenario: 记下一条笔记
- **WHEN** 用户在飞书笔记的插件页写一条笔记并点「记下」，保存成功
- **THEN** 输入框 SHALL 清空，提示「已记到飞书」；再点「记下」SHALL NOT 再存一条

#### Scenario: 没存上
- **WHEN** 点「记下」时飞书连不上
- **THEN** SHALL 提示原因，写好的文字 SHALL 还在输入框里

#### Scenario: 空着点
- **WHEN** 输入框是空的，或只有空格和换行
- **THEN** 「记下」SHALL 不可用，SHALL NOT 发出请求

#### Scenario: 往下翻着点一条记录
- **WHEN** 自建插件有很多条记录，用户翻到下面点了一条
- **THEN** 页面 SHALL 回到顶部，看得到「删除这条记录？」的确认

#### Scenario: 存上了但列表没取回来
- **WHEN** 笔记已经写进飞书，随后取最近笔记失败
- **THEN** 输入框 SHALL 清空，提示「已记到飞书」，页面 SHALL 说明已经存好、只是最近的笔记没取到，SHALL NOT 只写飞书不可用
