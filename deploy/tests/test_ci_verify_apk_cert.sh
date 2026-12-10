#!/usr/bin/env bash
# deploy/ci/verify-apk-cert.sh：APK 的签名证书指纹必须等于预期值。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

FINGERPRINT=2a34690432dfaf2e3b53901a23ab1d361187c60f71d15ba20893223e8ac4f1c6

# 假的 apksigner：输出和真实的一样的格式；STUB_APKSIGNER_MODE 决定行为
stub_apksigner() {
  cat >"$STUB_DIR/bin/apksigner" <<'EOF'
#!/usr/bin/env bash
echo "apksigner $*" >>"$STUB_LOG"
case "${STUB_APKSIGNER_MODE:-signed}" in
  signed)
    echo "Signer #1 certificate DN: CN=mysecretary"
    echo "Signer #1 certificate SHA-256 digest: ${STUB_FINGERPRINT}"
    echo "Signer #1 certificate SHA-1 digest: 7add69230cb26240ffa8c01644bf19c0bdee4da4"
    ;;
  v2format)
    # 另一个版本的 apksigner（GitHub runner 上的）用的格式
    echo "V2 Signer: certificate DN: CN=mysecretary, OU=Mobile"
    echo "V2 Signer: certificate SHA-256 digest: ${STUB_FINGERPRINT}"
    echo "V2 Signer: certificate SHA-1 digest: 7add69230cb26240ffa8c01644bf19c0bdee4da4"
    echo "V2 Signer: certificate MD5 digest: c79017484c03f3af551f5033e9abb036"
    ;;
  twosigners)
    echo "V1 Signer: certificate SHA-256 digest: ${STUB_FINGERPRINT}"
    echo "V2 Signer: certificate SHA-256 digest: ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
    ;;
  unsigned)
    echo "DOES NOT VERIFY"
    echo "ERROR: Missing META-INF/MANIFEST.MF"
    exit 1
    ;;
  nodigest)
    echo "Verified using v2 scheme: true"
    ;;
esac
EOF
  chmod +x "$STUB_DIR/bin/apksigner"
}

verify() { # 预期指纹 [额外的 env...]
  local expected="$1"
  shift
  run env APKSIGNER="$STUB_DIR/bin/apksigner" STUB_FINGERPRINT="$FINGERPRINT" "$@" \
    "$DEPLOY_DIR/ci/verify-apk-cert.sh" /tmp/whatever.apk "$expected"
}

test_matching_fingerprint_passes() {
  stub_apksigner
  verify "$FINGERPRINT"
  assert_rc "一致" 0
  assert_called "对这个 APK 做了校验" 'apksigner verify --print-certs /tmp/whatever.apk'
}

test_expected_fingerprint_may_use_colons_and_upper_case() {
  stub_apksigner
  verify "2A:34:69:04:32:DF:AF:2E:3B:53:90:1A:23:AB:1D:36:11:87:C6:0F:71:D1:5B:A2:08:93:22:3E:8A:C4:F1:C6"
  assert_rc "keytool 的写法也认" 0
}

test_the_v2_signer_output_format_is_understood() {
  stub_apksigner
  verify "$FINGERPRINT" STUB_APKSIGNER_MODE=v2format
  assert_rc "GitHub runner 上的 apksigner 格式也认" 0
}

test_every_signer_must_match_not_just_the_first() {
  stub_apksigner
  verify "$FINGERPRINT" STUB_APKSIGNER_MODE=twosigners
  assert_rc_nonzero "第二个签名者的证书不对时失败"
  assert_out_contains "说明原因" "指纹不符"
}

test_a_different_fingerprint_fails() {
  stub_apksigner
  verify "0000000000000000000000000000000000000000000000000000000000000000"
  assert_rc_nonzero "不一致"
  assert_out_contains "说明原因" "指纹不符"
}

test_an_unsigned_apk_fails() {
  stub_apksigner
  verify "$FINGERPRINT" STUB_APKSIGNER_MODE=unsigned
  assert_rc_nonzero "没有签名"
  assert_out_contains "说明原因" "没有有效签名"
}

test_output_without_a_fingerprint_fails() {
  stub_apksigner
  verify "$FINGERPRINT" STUB_APKSIGNER_MODE=nodigest
  assert_rc_nonzero "读不到指纹"
}

test_an_empty_expected_fingerprint_fails() {
  stub_apksigner
  verify ""
  assert_rc_nonzero "没有配置预期指纹时不能放行"
}

run_tests
