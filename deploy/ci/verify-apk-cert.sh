#!/usr/bin/env bash
# 校验 APK 的签名证书指纹等于预期值；不一致、没有签名、读不到指纹都算失败。
# 这样能防止用错密钥库发出一个装不上、也让支付宝登记的指纹失效的包。
# 用法：verify-apk-cert.sh <apk> <预期的证书 SHA-256，冒号和大小写都不限>
# 环境变量 APKSIGNER：apksigner 的路径，默认取 PATH 里的 apksigner。
set -euo pipefail

apk="${1:?用法：verify-apk-cert.sh <apk> <预期的证书SHA-256>}"
expected="${2:?用法：verify-apk-cert.sh <apk> <预期的证书SHA-256>}"
apksigner="${APKSIGNER:-apksigner}"

normalize() { printf '%s' "$1" | tr -d ':[:space:]' | tr '[:upper:]' '[:lower:]'; }

expected_norm="$(normalize "$expected")"
if [ -z "$expected_norm" ]; then
  echo "预期的证书指纹是空的，没有配置 ANDROID_CERT_SHA256？" >&2
  exit 1
fi

if ! out="$("$apksigner" verify --print-certs "$apk" 2>&1)"; then
  echo "apksigner 校验失败，APK 没有有效签名：${out}" >&2
  exit 1
fi

# 不同版本的 apksigner 输出格式不同："Signer #1 certificate SHA-256 digest: …" 或 "V2 Signer: certificate SHA-256 digest: …"
digests="$(printf '%s\n' "$out" | sed -n -E 's/^.*certificate SHA-256 digest: ([0-9A-Fa-f:]+).*$/\1/p')"
if [ -z "$digests" ]; then
  echo "没能从 apksigner 的输出里读到证书指纹：${out}" >&2
  exit 1
fi

# 输出里有多个签名者（v1/v2/v3）时，每一个都必须是预期的证书
while IFS= read -r digest; do
  actual_norm="$(normalize "$digest")"
  if [ "$actual_norm" != "$expected_norm" ]; then
    echo "签名证书指纹不符：期望 ${expected_norm}，实际 ${actual_norm}。" >&2
    exit 1
  fi
done <<<"$digests"
echo "签名证书指纹一致：${expected_norm}"
