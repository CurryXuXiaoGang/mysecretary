#!/usr/bin/env bash
# deploy/save-symbols.sh 和 deploy/symbolicate.sh：按二进制编号存符号、按 Issue 正文换算地址。
# 假的 llvm-readelf / dwarfdump 从假二进制的内容里读编号和段；假的 llvm-symbolizer / atos 记录调用。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

BUILD=""
SYMS=""

setup_tools() {
  BUILD="$TEST_TMP/build dir" # 带空格，路径要加引号
  SYMS="$TEST_TMP/symbols"
  mkdir -p "$BUILD"
  cat >"$STUB_DIR/bin/llvm-readelf" <<'EOF'
#!/usr/bin/env bash
case "$1" in
  -n) sed -n 's/^id=\(.*\)/    Build ID: \1/p' "$2" ;;
  -S) sed -n 's/^sections=//p' "$2" | tr ' ' '\n' | sed 's/^/  [ 1] /; s/$/  PROGBITS/' ;;
esac
EOF
  cat >"$STUB_DIR/bin/dwarfdump" <<'EOF'
#!/usr/bin/env bash
sed -n "s|^uuid=\(.*\)|UUID: \1 (arm64) $2|p" "$2"
EOF
  cat >"$STUB_DIR/bin/llvm-symbolizer" <<'EOF'
#!/usr/bin/env bash
echo "llvm-symbolizer $*" >>"$STUB_LOG"
case "$*" in
  *0x1a2b) printf 'ChatPage.build\n/src/lib/chat_page.dart:12:5\nChatPage.wrap\n/src/lib/chat_page.dart:30:1\n\n' ;;
  *) printf '??\n??:0:0\n\n' ;;
esac
EOF
  cat >"$STUB_DIR/bin/atos" <<'EOF'
#!/usr/bin/env bash
echo "atos $*" >>"$STUB_LOG"
case "$*" in
  *0x100) echo 'AppDelegate.crash() (in Runner) (AppDelegate.swift:7)' ;;
  *) echo "0x0000000000000999 (in Runner)" ;;
esac
EOF
  chmod +x "$STUB_DIR"/bin/llvm-readelf "$STUB_DIR"/bin/dwarfdump "$STUB_DIR"/bin/llvm-symbolizer "$STUB_DIR"/bin/atos
}

fake_so() { # 路径 编号 段
  mkdir -p "$(dirname "$1")"
  printf 'id=%s\nsections=%s\n' "$2" "$3" >"$1"
}

fake_dsym() { # dSYM 目录 二进制名 UUID
  mkdir -p "$1/Contents/Resources/DWARF"
  printf 'uuid=%s\n' "$3" >"$1/Contents/Resources/DWARF/$2"
}

save() { run env MYSECRETARY_SYMBOLS_DIR="$SYMS" "$DEPLOY_DIR/save-symbols.sh" "$@"; }
symbolicate() { run env MYSECRETARY_SYMBOLS_DIR="$SYMS" "$DEPLOY_DIR/symbolicate.sh" "$@"; }

assert_file() { [ -f "$2" ] || fail "$1：没有文件 $2。输出：$OUT"; }
assert_no_file() { [ ! -e "$2" ] || fail "$1：不该有 $2"; }

ID_APP=ad11f94dbee61a581beb3ccee57f4f3a
UUID_RUNNER=2468E847-D87C-3FA8-BD15-3757F0EF7186
UUID_HEX=2468e847d87c3fa8bd153757f0ef7186

test_save_stores_unstripped_libs_and_dsyms_by_id() {
  setup_tools
  fake_so "$BUILD/lib/arm64-v8a/libapp.so" "$ID_APP" ".dynsym .symtab .debug_info"
  fake_dsym "$BUILD/Runner.app.dSYM" Runner "$UUID_RUNNER"
  save "$BUILD"
  assert_rc "成功" 0
  assert_file "so 按 build id" "$SYMS/android/$ID_APP/libapp.so"
  assert_file "dSYM 按 UUID（小写、去掉 -）" "$SYMS/ios/$UUID_HEX/Runner"
}

test_save_skips_stripped_libs_and_libs_without_build_id() {
  setup_tools
  fake_so "$BUILD/a/libapp.so" "$ID_APP" ".dynsym .symtab .debug_info"
  fake_so "$BUILD/b/libflutter.so" 0123456789abcdef ".dynsym"
  fake_so "$BUILD/b/libnoid.so" "" ".dynsym .symtab"
  save "$BUILD"
  assert_rc "有能存的就成功" 0
  assert_no_file "剥离过的不存" "$SYMS/android/0123456789abcdef"
  assert_out_contains "说明剥离" "libflutter.so：已剥离"
  assert_out_contains "说明没有编号" "libnoid.so：没有 build id"
}

test_save_does_not_let_a_stripped_copy_replace_symbols() {
  setup_tools
  fake_so "$BUILD/a/libapp.so" "$ID_APP" ".symtab .debug_info"
  fake_so "$BUILD/z/libapp.so" "$ID_APP" ".dynsym"
  save "$BUILD"
  grep -q debug_info "$SYMS/android/$ID_APP/libapp.so" || fail "存下的应是带符号的那份"
}

test_save_fails_when_nothing_is_found() {
  setup_tools
  save "$BUILD"
  assert_rc_nonzero "什么都没找到"
  assert_out_contains "提示先构建" "没有找到"
}

test_save_scans_the_default_build_outputs() {
  setup_tools
  local root="$TEST_TMP/root" home="$TEST_TMP/home"
  fake_so "$root/frontend/build/app/intermediates/merged_native_libs/release/x/out/lib/arm64-v8a/libapp.so" "$ID_APP" ".symtab"
  fake_dsym "$root/frontend/build/ios/Release-iphoneos/App.framework.dSYM" App 58FAD493-30DF-997C-85D7-68D20B356CBD
  fake_dsym "$home/Library/Developer/Xcode/DerivedData/Runner-abc/Build/Products/Release-iphoneos/Runner.app.dSYM" Runner "$UUID_RUNNER"
  run env HOME="$home" DEPLOY_REPO_ROOT="$root" MYSECRETARY_SYMBOLS_DIR="$SYMS" "$DEPLOY_DIR/save-symbols.sh"
  assert_rc "成功" 0
  assert_file "Android 中间产物" "$SYMS/android/$ID_APP/libapp.so"
  assert_file "flutter build ios 产物" "$SYMS/ios/58fad49330df997c85d768d20b356cbd/App"
  assert_file "Xcode 直装产物" "$SYMS/ios/$UUID_HEX/Runner"
}

# Issue 正文：二进制行的编号按 10 位用 - 分段
write_issue() {
  printf '%s\n' \
    '### 错误消息' '```' '客户端崩溃 android AndroidNativeCrash.SIGSEGV' \
    '二进制 libapp.so ad11f94dbe-e61a581beb-3ccee57f4f-3a' \
    '二进制 Runner 2468e847d8-7c3fa8bd15-3757f0ef71-86' \
    '二进制 libgone.so 0000000000-0000' \
    '```' '### 堆栈' '```' "$@" '```' >"$TEST_TMP/issue.md"
}

store_symbols() {
  mkdir -p "$SYMS/android/$ID_APP" "$SYMS/ios/$UUID_HEX"
  : >"$SYMS/android/$ID_APP/libapp.so"
  printf 'uuid=%s\n' "$UUID_RUNNER" >"$SYMS/ios/$UUID_HEX/Runner"
}

test_symbolicates_android_frames_with_inlines() {
  setup_tools
  store_symbols
  write_issue '    at +0x1a2b (libapp.so:0:6699)'
  symbolicate "$TEST_TMP/issue.md"
  assert_rc "成功" 0
  assert_out_contains "函数和行号，内联的也列出" \
    '    at +0x1a2b (libapp.so:0:6699) => ChatPage.build (/src/lib/chat_page.dart:12:5) <- ChatPage.wrap (/src/lib/chat_page.dart:30:1)'
  assert_called "按偏移查" "llvm-symbolizer --obj=$SYMS/android/$ID_APP/libapp.so 0x1a2b"
  assert_out_contains "其余内容原样" '客户端崩溃 android AndroidNativeCrash.SIGSEGV'
}

test_symbolicates_ios_frames_including_non_app_paths_and_crlf() {
  setup_tools
  store_symbols
  write_issue $'    at +0x100 (Runner:0:256)\r' '    at start (node_modules/macho/Runner:0:256)'
  symbolicate "$TEST_TMP/issue.md" "$SYMS"
  assert_rc "成功" 0
  assert_out_contains "atos 结果" '(Runner:0:256) => AppDelegate.crash() (in Runner) (AppDelegate.swift:7)'
  assert_out_contains "归到 node_modules 的也换算" 'at start (node_modules/macho/Runner:0:256) => AppDelegate'
  assert_called "atos 按偏移查" "atos -o $SYMS/ios/$UUID_HEX/Runner -arch arm64 -i --offset 0x100"
}

test_unresolvable_frames_are_printed_unchanged() {
  setup_tools
  store_symbols
  write_issue '    at +0x999 (libapp.so:0:2457)' '    at +0x999 (Runner:0:2457)' \
    '    at +0x1 (node_modules/so/libgone.so:0:1)' '    at abort (node_modules/so/libc.so:0:77)' \
    '    at A.b (com.curryxu.A.class:12:0)'
  symbolicate "$TEST_TMP/issue.md"
  assert_rc "成功" 0
  assert_out_not_contains "没有一帧被换算" ' => '
  assert_out_contains "原样输出" '    at abort (node_modules/so/libc.so:0:77)'
  assert_out_contains "提示缺符号" 'libgone.so'
}

test_hostile_issue_content_never_leaves_the_symbols_dir() {
  setup_tools
  store_symbols
  printf '%s\n' '二进制 .. ad11f94dbe-e61a581beb' '二进制 libx.so ../../../etc' \
    '    at x (..:0:6699)' '    at x (libx.so:0:6699)' \
    '    at $(touch PWNED) (libapp.so:0:99999999999999999999)' >"$TEST_TMP/issue.md"
  symbolicate "$TEST_TMP/issue.md"
  assert_rc "成功" 0
  assert_not_called "不调用工具" '^(llvm-symbolizer|atos) '
}

test_symbolicate_needs_an_issue_file() {
  setup_tools
  symbolicate
  assert_rc_nonzero "没给文件"
  symbolicate "$TEST_TMP/none.md"
  assert_rc_nonzero "文件不存在"
}

run_tests
