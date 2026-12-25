#!/usr/bin/env bash
# 后端部署成功之后发布一条 GitHub Release：标签 backend-<镜像标签>，不占 Latest。
# 环境变量：IMAGE_TAG（镜像标签，即提交 SHA 前 8 位）、MIGRATIONS（本次执行的迁移文件，每行一个，可以为空）、GH_TOKEN。
# 说明里只列和后端相关的提交标题（squash 合并后就是 PR 标题）；还没有上一条后端 release 时只列本次提交。
# 在仓库根目录运行，需要完整的 git 历史和 tag。
set -euo pipefail

image_tag="${IMAGE_TAG:?没有设置 IMAGE_TAG}"
migrations="${MIGRATIONS:-}"
tag="backend-${image_tag}"

if gh release view "$tag" >/dev/null 2>&1; then
  echo "release ${tag} 已经存在，跳过。"
  exit 0
fi

# 后端相关路径：和 .github/workflows/deploy-backend.yml 的 paths 保持一致
backend_paths=(
  backend/src backend/package.json backend/package-lock.json
  backend/tsconfig.json backend/tsconfig.build.json backend/nest-cli.json
  backend/Dockerfile backend/migrations
  deploy/docker .dockerignore deploy/cfn/app.yaml web
  ':(exclude,glob)**/*.spec.ts' ':(exclude,glob)**/*.test.js'
  ':(exclude,glob)web/**/*.test.ts' ':(exclude,glob)web/**/*.test.tsx'
)

prev_tag="$(git describe --tags --abbrev=0 --match 'backend-*' HEAD 2>/dev/null || true)"
if [ -n "$prev_tag" ]; then
  titles="$(git log --format='- %s' "${prev_tag}..HEAD" -- "${backend_paths[@]}")"
else
  titles="$(git log -1 --format='- %s' HEAD)"
fi

notes="$(mktemp)"
trap 'rm -f "$notes"' EXIT
{
  printf '镜像标签：%s\n\n' "\`${image_tag}\`"
  if [ -n "$migrations" ]; then
    printf '数据库迁移（已在发布前执行）：\n'
    while IFS= read -r file; do
      printf -- '- %s\n' "\`${file}\`"
    done <<<"$migrations"
  else
    printf '本次没有数据库迁移。\n'
  fi
  printf '\n变更：\n%s\n' "${titles:-（没有后端相关的提交）}"
} >"$notes"

gh release create "$tag" \
  --target "$(git rev-parse HEAD)" \
  --title "后端 ${image_tag}" \
  --notes-file "$notes" \
  --latest=false
