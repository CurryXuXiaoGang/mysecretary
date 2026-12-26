"""用真的 jmespath 对样例 JSON 执行一条 --query，按 aws --output text 的样子打印。用法：jmes.py 查询 JSON文件"""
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


print("\t".join(text(v) for v in result) if isinstance(result, list) else text(result))
