#!/usr/bin/env bash
# 发布 APK 的 GitHub Release：标签 app-v<versionName>-<提交SHA前8位>，占 Latest，资产固定叫 mysecretary.apk，
# 这样 README 里的 releases/latest/download/mysecretary.apk 永远指向最新的包。
# 环境变量：VERSION_NAME、VERSION_CODE、APK_PATH（已签名的 APK）、GH_TOKEN。
# 同一个标签的 release 已经存在时失败，不覆盖已发布的 APK。
# 说明里只列和前端相关的提交标题；还没有上一条 APK release 时只列本次提交。
# 在仓库根目录运行，需要完整的 git 历史和 tag。
set -euo pipefail

version_name="${VERSION_NAME:?没有设置 VERSION_NAME}"
version_code="${VERSION_CODE:?没有设置 VERSION_CODE}"
apk="${APK_PATH:?没有设置 APK_PATH}"
if [ ! -f "$apk" ]; then
  echo "找不到 APK：${apk}" >&2
  exit 1
fi

sha8="$(git rev-parse --short=8 HEAD)"
tag="app-v${version_name}-${sha8}"
if gh release view "$tag" >/dev/null 2>&1; then
  echo "release ${tag} 已经存在，不覆盖已发布的 APK。" >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp "$apk" "$work/mysecretary.apk"
sha256="$(shasum -a 256 "$work/mysecretary.apk" | cut -d' ' -f1)"

# 前端相关路径：和 .github/workflows/release-android.yml 的 paths 保持一致
frontend_paths=(
  frontend/lib frontend/android frontend/assets
  frontend/pubspec.yaml frontend/pubspec.lock
)

prev_tag="$(git describe --tags --abbrev=0 --match 'app-v*' HEAD 2>/dev/null || true)"
if [ -n "$prev_tag" ]; then
  titles="$(git log --format='- %s' "${prev_tag}..HEAD" -- "${frontend_paths[@]}")"
else
  titles="$(git log -1 --format='- %s' HEAD)"
fi

{
  printf '版本：%s（versionCode %s）\n' "$version_name" "$version_code"
  printf '最低支持：Android 8.0（API 26）及以上\n'
  printf 'SHA-256：%s\n' "\`${sha256}\`"
  printf '\n变更：\n%s\n' "${titles:-（没有前端相关的提交）}"
} >"$work/notes.md"

gh release create "$tag" "$work/mysecretary.apk" \
  --target "$(git rev-parse HEAD)" \
  --title "我的秘书 ${version_name}" \
  --notes-file "$work/notes.md" \
  --latest
