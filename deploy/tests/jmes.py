"""用真的 jmespath 对样例 JSON 执行一条 --query，按 aws --output text 的样子打印。用法：jmes.py 查询 JSON文件 [json]"""
import json
import sys

import jmespath

with open(sys.argv[2], encoding="utf-8") as f:
    result = jmespath.search(sys.argv[1], json.load(f))


def text(value):
    if value is None:
        return "None"
    if isinstance(value, bool):
        return "True" if value else "False"
    return str(value)


if sys.argv[3:] == ["json"]:
    print(json.dumps(result, ensure_ascii=False))
else:
    # 和 aws --output text 一样：列表的列表一行一条，单层列表用制表符分隔
    rows = result if isinstance(result, list) and result and all(isinstance(r, list) for r in result) else [result]
    for row in rows:
        print("\t".join(text(v) for v in row) if isinstance(row, list) else text(row))
