#!/usr/bin/env bash
# 列出这次发布前要对生产库执行的迁移文件，每行一个路径，按文件名升序。
# 起点是 HEAD 的祖先里最近的 backend-* tag（上一次成功的后端发布），只列起点之后新增的 backend/migrations/*.sql：
# 上次失败的部署、被取代的排队运行里新增的迁移会在这次一并执行；改动旧文件不会重跑，要改就新增文件。
# 还没有任何 backend-* tag（第一次自动部署）时输出为空：已有的迁移都手工执行过，其中有的重跑会重置数据
# （例如 2026-12-02-alipay-package-pricing.sql 会把套餐价格重置）。
# 任何一个待执行文件超过 admin-run-sql.sh 的大小上限，就在输出任何文件之前失败，一个迁移都不会执行。
# 在仓库根目录运行，需要完整的 git 历史和 tag。
set -euo pipefail

# 与 deploy/admin-run-sql.sh 的上限一致（base64 编码后的字符数）
MAX_ENCODED_CHARS=7000

if ! last_tag="$(git describe --tags --abbrev=0 --match 'backend-*' HEAD 2>/dev/null)"; then
  exit 0
fi

files="$(git diff --name-only --diff-filter=A "$last_tag" HEAD -- 'backend/migrations/*.sql' | sort)"

too_big=""
while IFS= read -r f; do
  [ -n "$f" ] || continue
  n="$(base64 <"$f" | tr -d '\n' | wc -c | tr -d ' ')"
  if [ "$n" -gt "$MAX_ENCODED_CHARS" ]; then
    echo "迁移文件 ${f} 太大（编码后 ${n} 字符，上限 ${MAX_ENCODED_CHARS}），请拆成几个文件。" >&2
    too_big=1
  fi
done <<<"$files"
[ -z "$too_big" ] || exit 1

[ -z "$files" ] || printf '%s\n' "$files"
