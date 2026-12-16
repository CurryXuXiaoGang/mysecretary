# 任务到点通知 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 日级任务到开始时刻，Android 手机弹出一条只含任务标题的系统通知，点开进入该任务的详情页；全程在客户端完成，后端零改动。

**Architecture:** 在 `calendar_provider.dart` 的 `syncToday()` 拿到 `GET /tasks/upcoming` 的任务列表后，与日历同步并列调用一个新的调度器：串行执行、只保留最新一次请求；每次先取消**待发**的通知（不动通知栏里已弹出的），再按「任务编号哈希」得到的编号，给符合条件的任务重排。所有碰插件的代码只在一个适配器文件里，调度器依赖抽象接口，因此全部业务逻辑都能用假适配器做单元测试。开关只存本设备；权限缺失时给出提示和跳转。

**Tech Stack:** Flutter（Riverpod、go_router、`permission_handler`、`shared_preferences`、`flutter_test`）、新增 `flutter_local_notifications` 和 `timezone`；Android 原生配置（清单、Gradle Kotlin DSL）。

**Spec:** 本计划实现 `openspec/changes/add-task-notifications/` 下的 `proposal.md`、`design.md`、`specs/notification/task-reminder/spec.md` 和 `tasks.md`。执行者要同时读这些文件；本计划的任务编号与 `tasks.md` 一一对应。

## Global Constraints

规格里的数值和文案，所有任务都隐含遵守，值逐字照抄：

- **只做 Android**：iOS 上不申请通知权限、不安排通知、不显示「任务提醒」开关和引导页卡片。
- **哪些任务通知**：`level == 4`、`startTime` 和 `endTime` 都不为空、`status` 不是 2（已完成）也不是 3（已取消）、开始时刻**晚于**当前时刻、且不晚于当前时刻起 **7 × 24 小时**（恰好 7 × 24 小时包含，多 1 分钟不含）。开始时刻是设备本地时间的 `periodStart` 日期 + `startTime`，与日历同步写入事件的开始时刻是同一个值（`Task.startAt`）。
- **通知内容**：标题 = 任务标题，正文为空，不放时间、描述、备注。到点才响，不提前。点击打开 `/task/<任务编号>`（用 `push`，`/task/:id` 在底部标签外壳之外）。
- **渠道**：编号 `task_reminder`，名称 `任务提醒`，重要程度 `high`；小图标资源名 `ic_stat_task`（单色矢量图，不能用彩色启动图标）。
- **通知编号**：任务编号的 FNV-1a 32 位哈希，再 `& 0x7FFFFFFF`（正的 31 位整数）。同一任务永远同一个编号。
- **每次调度**：只取消**待发**通知，不取消已弹出的；失败（取任务列表抛错）时**不调用**调度器，已排的通知原样保留；成功但列表为空要清掉旧通知。调度串行，新请求排在后面，只保留最新一次。只有**退出登录和注销账号成功后**才连已弹出的一起清（`cancelAllIncludingShown`）；令牌被动失效（`sessionExpired`）不清。
- **开关**：键 `task_reminder_enabled`，存本设备的 `SharedPreferences`，**默认关闭，不上传服务端**，不改 `PATCH /users/me/settings`。引导页授权通知权限成功后自动开；老用户升级后保持关闭，且 App **不主动弹**权限申请。
- **精确闹钟**：能力不可用时仍安排通知，改用非精确方式；「我的」页该行显示 `精确提醒未开启，通知可能晚几分钟` 并给跳转系统「闹钟和提醒」的入口；能力可用时不显示。
- **界面文案**：「我的」页行标题 `任务提醒`；权限被关 `通知权限已关闭`（旁边按钮 `去系统设置`）；精确闹钟提示旁按钮 `去开启精确提醒`；引导页卡片按钮 `开启任务提醒`，成功后 `已开启 ✓`；拒绝后的提示 `未授予通知权限，任务提醒未开启`；「不再询问」时的对话框说明 `需要通知权限才能在任务开始时提醒你，请到系统设置里开启`，按钮 `去设置` / `取消`。
- **日历同步不改**：写出的事件保持 `HAS_ALARM = 0`，「删旧写新」不变；通知调度**不嵌在**日历同步成功的分支里，不依赖日历权限。
- **前端样式**一律用 `context.colors`、`AppText`、`AppRadius`，不写裸色值；新增界面先对照现有页面保持一致。
- **测试约定**：测试文件放 `frontend/test/`，包名 `mysecretary`；用 `SharedPreferences.setMockInitialValues`；需要网络的 `ApiService` 用 `ApiService().init(httpClientAdapter: ...)` 注入假适配器；`flutter_secure_storage` 用 `FlutterSecureStorage.setMockInitialValues({})`。在 macOS 上跑 `flutter test` 时 `Platform.isAndroid` 为 false，所以调度器必须允许测试注入 `supported`（见 Task 2.8）。
- **每个任务的收尾门**：`cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings` 不报 error，且相关测试通过；最后整体跑 `flutter test`（CI 就是这两条）。
- 提交信息用中文短句，格式 `提醒：<做了什么>`；每个任务结束提交一次，不要 `--no-verify`。
- **插件版本敏感**：`flutter_local_notifications` 的方法签名随大版本变化（例如是否使用命名参数）。计划里的适配器按我记忆中的 19.x 写法，**只有 `local_notifications_platform.dart` 一个文件碰插件**；装好之后以 `flutter analyze` 的报错和该版本 README 为准改签名，不改行为。

---

## 与 tasks.md 的对照

| 计划里的任务 | tasks.md | 备注 |
|---|---|---|
| Task 0 | （无） | 开分支，确认基线是绿的 |
| Task 1.1 | 1.1 | 先让空壳编译通过，并核实 `USE_EXACT_ALARM` 和插件构建要求 |
| Task 1.2 | 1.2 | 图标的「状态栏里不是白色方块」只能在真机上看，这里先验证资源已打进包，真机复核放在 Task 5.1 |
| Task 2.1 – 2.2 | 2.1 – 2.2 | |
| Task 2.3 | 2.3 | 这一步同时落地调度器依赖的几个小类（抽象平台接口、权限接口及其 `permission_handler` 实现、开关存储），因为调度器核心一开始就要用到；它们各自的行为测试在 4.1、4.2 |
| Task 2.4 | 2.4 | 「取列表失败不清除」这一半依赖 `CalendarNotifier` 的接入，测试放在 Task 3.1；本任务只证明「成功但为空」会清掉旧通知 |
| Task 2.5 | 2.5 | 「按能力选精确/非精确」随 2.3 的 `_apply` 落地，这里补测试并新增对外查询 `exactAvailable()` 与 `openExactAlarmSettings()`（这两个是红灯先行） |
| Task 2.6 | 2.6 | 适配器、渠道、`TaskReminderScheduler.shared`。tasks.md 要求的「真机上看到渠道、有横幅和提示音」需要有开关才能触发，推迟到 Task 4.4 之后和 Task 5.1 同一次真机会话里做 |
| Task 2.7 | 2.7 | 路由与组件测试在这里；tasks.md 要求的「前台、后台、划掉三种状态下真机点击」和「记录登录后的落点」放在 Task 5.3 的真机会话里 |
| Task 2.8 | 2.8 | 加 `supported` 开关后，要把 2.3 的测试辅助函数改成传 `supported: true` |
| Task 3.1 – 3.2 | 3.1 – 3.2 | |
| Task 3.3 | 3.3 | 退出登录和注销都走 `AuthNotifier.logout()`，所以只在那里挂一次钩子；注销失败时不会走到 `logout()` |
| Task 3.4 | 3.4 | 行为随 2.3 的全量重排落地，这里是特性化测试（立即通过），目的是把「换账号」场景锁住 |
| Task 4.1 | 4.1 | 实现随 2.3 落地，这里补行为测试（立即通过） |
| Task 4.2 | 4.2 | `status()`、`enable()`、`disable()` 和状态提供者，红灯先行 |
| Task 4.3 – 4.5 | 4.3 – 4.5 | |
| Task 5.1 – 5.6 | 5.1 – 5.6 | 手工真机验证，没有自动化代码；计划里给出可直接执行的命令和记录模板 |
| Task 6.1 – 6.4 | 6.1 – 6.4 | 6.4 里 release 说明由脚本从提交标题生成，所以「老用户默认关闭」那句话写在最后一次提交的标题里 |

---

### Task 0: 开分支并确认基线是绿的

**Files:** 无

- [ ] **Step 1: 开分支**

```bash
git switch -c add-task-notifications
```

- [ ] **Step 2: 跑基线**

```bash
cd frontend && flutter pub get && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test
```

Expected: `flutter analyze` 退出码 0（可以有 warning 和 info，不能有 error）；`flutter test` 全部通过。记下当前通过的用例数，后面每个任务结束时只增不减。

---

### Task 1.1: 依赖、清单、构建配置（先让空壳编译通过）

**Files:**
- Modify: `frontend/pubspec.yaml`、`frontend/pubspec.lock`
- Modify: `frontend/android/app/src/main/AndroidManifest.xml`
- Modify: `frontend/android/app/build.gradle.kts`
- Modify: `openspec/changes/add-task-notifications/design.md`（决策 6 和 10 的「未核实」改成核实结果）

- [ ] **Step 1: 加依赖**

```bash
cd frontend && flutter pub add flutter_local_notifications timezone
git diff --stat pubspec.yaml pubspec.lock
```

Expected: `pubspec.yaml` 的 `dependencies` 里多两行；`pubspec.lock` 有改动（CI 用 `flutter pub get --enforce-lockfile`，所以 lock 必须一起提交）。记下解析到的 `flutter_local_notifications` 版本号。

- [ ] **Step 2: 读解析到的插件 README，核对 Android 配置要求**

```bash
grep -n -i -E 'desugar|ScheduledNotificationReceiver|ScheduledNotificationBootReceiver|USE_EXACT_ALARM|SCHEDULE_EXACT_ALARM|POST_NOTIFICATIONS|RECEIVE_BOOT_COMPLETED|VIBRATE|proguard|R8|minify|keep' ~/.pub-cache/hosted/pub.dev/flutter_local_notifications-*/README.md
```

对照下面 Step 3 写的清单和 Gradle 配置；README 与计划不一致时**以 README 为准**，并把差异记进 Step 6。如果 README 要求为发布版（R8 混淆）加 keep 规则，现在就加：写进 `frontend/android/app/proguard-rules.pro`（新建），并在 `build.gradle.kts` 的 `release` 构建类型里用 `proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")` 引用；这一步没做，发布包上定时通知可能崩，而调试包上看不出来。

- [ ] **Step 3: 改 `AndroidManifest.xml`**

在 `READ_CALENDAR` 那一行后面加权限：

```xml
    <uses-permission android:name="android.permission.READ_CALENDAR"/>
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS"/>
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED"/>
    <uses-permission android:name="android.permission.VIBRATE"/>
    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32"/>
    <uses-permission android:name="android.permission.USE_EXACT_ALARM"/>
```

在 `</application>` 前面（`flutterEmbedding` 的 `meta-data` 后面）加接收器：

```xml
        <receiver android:exported="false" android:name="com.dexterous.flutterlocalnotifications.ScheduledNotificationReceiver" />
        <receiver android:exported="false" android:name="com.dexterous.flutterlocalnotifications.ScheduledNotificationBootReceiver">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED"/>
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED"/>
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
                <action android:name="com.htc.intent.action.QUICKBOOT_POWERON"/>
            </intent-filter>
        </receiver>
```

- [ ] **Step 4: 改 `android/app/build.gradle.kts`**

在 `compileOptions` 里加一行，并在文件里 `flutter {` 块前面加一个 `dependencies` 块：

```kotlin
    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
```

```kotlin
dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")
}

flutter {
    source = "../.."
}
```

（`desugar_jdk_libs` 的版本号以插件 README 为准。）

- [ ] **Step 5: 编译并检查合并后的清单**

```bash
cd frontend && flutter build apk --debug
find build/app/intermediates -name AndroidManifest.xml -path '*merged_manifests*debug*' | head -1 | xargs grep -E 'POST_NOTIFICATIONS|USE_EXACT_ALARM|SCHEDULE_EXACT_ALARM|RECEIVE_BOOT_COMPLETED|ScheduledNotification'
```

Expected: 第一条以 `✓ Built build/app/outputs/flutter-apk/app-debug.apk` 结束；第二条输出里能看到上述五类字符串各至少一行。再跑一次 `flutter build apk --release`（本机没有 `key.properties` 时出的是未签名包，只用来确认 R8 混淆不报错）。

- [ ] **Step 6: 核实精确闹钟权限，把结果写进 `design.md`**

对照官方文档核实（任一条不成立就按括号里的备选改清单）：

- <https://developer.android.com/about/versions/14/changes/schedule-exact-alarms>：Android 14 起 `SCHEDULE_EXACT_ALARM` 对新装应用默认不授予。
- <https://developer.android.com/reference/android/Manifest.permission#USE_EXACT_ALARM>：Android 13 起安装即授予、用户不能撤销，不需要去系统设置里开。（**若它不会自动授予：** 删掉清单里的 `USE_EXACT_ALARM` 行，并把 `SCHEDULE_EXACT_ALARM` 那一行的 `android:maxSdkVersion="32"` 去掉。）

然后改 `design.md`：决策 6 里「这是我对 Android 文档的记忆，没能联网核实……」那一段改成已核实的说法（写明核实日期和文档链接），决策 10 里「具体配置以插件当前版本文档为准，我没能联网核对」改成实际用的配置和插件版本。

- [ ] **Step 7: 提交**

```bash
git add frontend/pubspec.yaml frontend/pubspec.lock frontend/android/app/src/main/AndroidManifest.xml frontend/android/app/build.gradle.kts openspec/changes/add-task-notifications/design.md
git commit -m "提醒：加入本地通知依赖、权限和构建配置，核实精确闹钟方案"
```

---

### Task 1.2: 单色通知小图标

**Files:**
- Create: `frontend/android/app/src/main/res/drawable/ic_stat_task.xml`

- [ ] **Step 1: 写图标（Material 的 notifications 图标，纯白单色）**

```xml
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M12,22c1.1,0 2,-0.9 2,-2h-4c0,1.1 0.89,2 2,2zM18,16v-5c0,-3.07 -1.64,-5.64 -4.5,-6.32V4c0,-0.83 -0.67,-1.5 -1.5,-1.5s-1.5,0.67 -1.5,1.5v0.68C7.63,5.36 6,7.92 6,11v5l-2,2v1h16v-1l-2,-2z"/>
</vector>
```

- [ ] **Step 2: 编译并确认资源已打进包**

```bash
cd frontend && flutter build apk --debug
"$(ls -d ~/Library/Android/sdk/build-tools/* | tail -1)/aapt2" dump resources build/app/outputs/flutter-apk/app-debug.apk | grep ic_stat_task
```

Expected: 构建成功；第二条输出里有 `drawable/ic_stat_task`。（图标在状态栏里不是白色方块，要等有通知能弹出来才能看，放在 Task 5.1 的真机会话里确认。）

- [ ] **Step 3: 提交**

```bash
git add frontend/android/app/src/main/res/drawable/ic_stat_task.xml
git commit -m "提醒：新增单色通知小图标"
```

---

### Task 2.1: 开始时刻抽成共用的 `Task.startAt` / `Task.endAt`

**Files:**
- Modify: `frontend/lib/models/task.dart`
- Modify: `frontend/lib/services/calendar_service.dart`
- Create: `frontend/test/support/task_fixtures.dart`
- Create: `frontend/test/task_start_time_test.dart`
- Create: `frontend/test/calendar_service_test.dart`

**Interfaces:**
- Produces: `DateTime? Task.startAt`、`DateTime? Task.endAt`（设备本地时间；缺时间或日期无法解析时为 `null`）；测试辅助 `Task makeTask({String id, int level, String title, String periodStart, String? startTime, String? endTime, int status, int source})`

- [ ] **Step 1: 写测试辅助和失败的测试**

`frontend/test/support/task_fixtures.dart`：

```dart
import 'package:mysecretary/models/task.dart';

Task makeTask({
  String id = 't1',
  int level = 4,
  String title = '开会',
  String periodStart = '2026-12-16',
  String? startTime = '15:00',
  String? endTime = '16:00',
  int status = 1,
  int source = 1,
}) =>
    Task(
      id: id,
      userId: 'u1',
      level: level,
      title: title,
      periodStart: periodStart,
      periodEnd: periodStart,
      startTime: startTime,
      endTime: endTime,
      status: status,
      source: source,
      syncedToSystemCalendar: false,
      createdAt: DateTime(2026, 12, 1),
      updatedAt: DateTime(2026, 12, 1),
    );
```

`frontend/test/task_start_time_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'support/task_fixtures.dart';

void main() {
  test('startAt 由 periodStart 日期加 startTime 得出，按设备本地时间', () {
    expect(makeTask().startAt, DateTime(2026, 12, 16, 15, 0));
    expect(makeTask().endAt, DateTime(2026, 12, 16, 16, 0));
  });

  test('startTime 带秒时也能解析', () {
    expect(makeTask(startTime: '15:30:00').startAt, DateTime(2026, 12, 16, 15, 30));
  });

  test('00:00 开始的任务是当天零点', () {
    expect(makeTask(startTime: '00:00').startAt, DateTime(2026, 12, 16));
  });

  test('缺时间、时间或日期无法解析时为 null', () {
    expect(makeTask(startTime: null).startAt, isNull);
    expect(makeTask(endTime: null).endAt, isNull);
    expect(makeTask(startTime: 'abc').startAt, isNull);
    expect(makeTask(periodStart: '不是日期').startAt, isNull);
  });
}
```

`frontend/test/calendar_service_test.dart`：

```dart
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/calendar_service.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('com.example.mysecretary/calendar');
  final calls = <MethodCall>[];

  setUp(() {
    calls.clear();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call);
      return 1;
    });
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null);
  });

  String two(int n) => n.toString().padLeft(2, '0');

  test('日历事件的起止毫秒与 Task.startAt / endAt 一致', () async {
    final now = DateTime.now();
    final today = '${now.year}-${two(now.month)}-${two(now.day)}';
    final task = makeTask(periodStart: today, startTime: '23:30', endTime: '23:59');

    await CalendarService().syncTasks([task]);

    final events = (calls.single.arguments as Map)['events'] as List;
    expect(events, hasLength(1));
    expect(events.single['startMs'], task.startAt!.millisecondsSinceEpoch);
    expect(events.single['endMs'], task.endAt!.millisecondsSinceEpoch);
  });

  test('没有开始或结束时间的任务不写入日历', () async {
    final now = DateTime.now();
    final today = '${now.year}-${two(now.month)}-${two(now.day)}';

    await CalendarService().syncTasks([makeTask(periodStart: today, startTime: null)]);

    expect((calls.single.arguments as Map)['events'], isEmpty);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd frontend && flutter test test/task_start_time_test.dart test/calendar_service_test.dart
```

Expected: FAIL，报 `The getter 'startAt' isn't defined for the type 'Task'`。

- [ ] **Step 3: 在 `task.dart` 的 `Task` 类里加两个 getter 和一个私有辅助**

放在 `bool get isCompleted => status == 2;` 的上面：

```dart
  DateTime? get startAt => _localMoment(periodStart, startTime);
  DateTime? get endAt => _localMoment(periodStart, endTime);

  static DateTime? _localMoment(String periodStart, String? time) {
    if (time == null) return null;
    final date = DateTime.tryParse(periodStart);
    final parts = time.split(':');
    if (date == null || parts.length < 2) return null;
    final hour = int.tryParse(parts[0]);
    final minute = int.tryParse(parts[1]);
    if (hour == null || minute == null) return null;
    return DateTime(date.year, date.month, date.day, hour, minute);
  }
```

- [ ] **Step 4: 让 `calendar_service.dart` 改用它**

把 `syncTasks` 里 `for (final task in tasks) { ... events.add({...}); }` 整个循环替换为：

```dart
    for (final task in tasks) {
      final startAt = task.startAt;
      final endAt = task.endAt;
      if (startAt == null || endAt == null) continue;
      final d = DateTime(startAt.year, startAt.month, startAt.day);
      if (d.isBefore(today) || d.isAfter(rangeEnd)) continue;

      events.add({
        'title': task.title,
        'startMs': startAt.millisecondsSinceEpoch,
        'endMs': endAt.millisecondsSinceEpoch,
        'description': task.description ?? '',
        'taskId': task.id,
      });
    }
```

- [ ] **Step 5: 运行新测试和全部既有测试，确认通过**

```bash
cd frontend && flutter test test/task_start_time_test.dart test/calendar_service_test.dart && flutter test
```

Expected: 全部 PASS，用例数 = 基线 + 6。

- [ ] **Step 6: 提交**

```bash
git add frontend/lib/models/task.dart frontend/lib/services/calendar_service.dart frontend/test/support/task_fixtures.dart frontend/test/task_start_time_test.dart frontend/test/calendar_service_test.dart
git commit -m "提醒：开始时刻抽成共用的 Task.startAt，日历同步改用它"
```

---

### Task 2.2: 「哪些任务要通知」和通知编号（纯函数）

**Files:**
- Create: `frontend/lib/services/task_reminder/reminder_rules.dart`
- Create: `frontend/test/reminder_rules_test.dart`

**Interfaces:**
- Produces: `const Duration reminderWindow`（7 天）、`List<Task> remindableTasks(List<Task> tasks, DateTime now)`、`int reminderIdOf(String taskId)`

- [ ] **Step 1: 写失败的测试**

`frontend/test/reminder_rules_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/task_reminder/reminder_rules.dart';
import 'support/task_fixtures.dart';

void main() {
  final now = DateTime(2026, 12, 16, 14, 0);

  test('有开始和结束时间、未完成、开始时刻在将来的日级任务要通知', () {
    expect(remindableTasks([makeTask()], now), hasLength(1));
  });

  test('没有开始时间或结束时间的任务不通知', () {
    expect(remindableTasks([makeTask(startTime: null)], now), isEmpty);
    expect(remindableTasks([makeTask(endTime: null)], now), isEmpty);
  });

  test('已完成和已取消的任务不通知，同一天的其他任务照常', () {
    final tasks = [
      makeTask(id: 'done', status: 2),
      makeTask(id: 'gone', status: 3),
      makeTask(id: 'todo', startTime: '17:00'),
    ];
    expect(remindableTasks(tasks, now).map((t) => t.id), ['todo']);
  });

  test('不是日级的任务不通知', () {
    expect(remindableTasks([makeTask(level: 3)], now), isEmpty);
  });

  test('开始时刻已过或恰好等于现在的任务不通知', () {
    expect(remindableTasks([makeTask(startTime: '09:00')], now), isEmpty);
    expect(remindableTasks([makeTask(startTime: '14:00')], now), isEmpty);
  });

  test('恰好 7 × 24 小时包含，多 1 分钟不含', () {
    final edge = makeTask(id: 'edge', periodStart: '2026-12-23', startTime: '14:00');
    final over = makeTask(id: 'over', periodStart: '2026-12-23', startTime: '14:01');
    expect(remindableTasks([edge, over], now).map((t) => t.id), ['edge']);
  });

  test('通知编号稳定、为正、落在 31 位以内，不同任务通常不同', () {
    final a = reminderIdOf('0b9a7f4e-1111-4c1d-8a55-3f7d2c9a0001');
    expect(reminderIdOf('0b9a7f4e-1111-4c1d-8a55-3f7d2c9a0001'), a);
    expect(a, greaterThan(0));
    expect(a, lessThanOrEqualTo(0x7FFFFFFF));
    expect(reminderIdOf('0b9a7f4e-1111-4c1d-8a55-3f7d2c9a0002'), isNot(a));
  });
}
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd frontend && flutter test test/reminder_rules_test.dart
```

Expected: FAIL，报找不到 `reminder_rules.dart`。

- [ ] **Step 3: 写实现**

`frontend/lib/services/task_reminder/reminder_rules.dart`：

```dart
import '../../models/task.dart';

const reminderWindow = Duration(days: 7);

List<Task> remindableTasks(List<Task> tasks, DateTime now) {
  final latest = now.add(reminderWindow);
  return tasks.where((task) {
    if (task.level != 4 || task.isCompleted || task.isCancelled) return false;
    final start = task.startAt;
    if (start == null || task.endAt == null) return false;
    return start.isAfter(now) && !start.isAfter(latest);
  }).toList();
}

int reminderIdOf(String taskId) {
  var hash = 0x811c9dc5;
  for (final unit in taskId.codeUnits) {
    hash ^= unit;
    hash = (hash * 0x01000193) & 0xFFFFFFFF;
  }
  return hash & 0x7FFFFFFF;
}
```

- [ ] **Step 4: 运行，确认通过**

```bash
cd frontend && flutter test test/reminder_rules_test.dart
```

Expected: 7 个用例 PASS。

- [ ] **Step 5: 提交**

```bash
git add frontend/lib/services/task_reminder/reminder_rules.dart frontend/test/reminder_rules_test.dart
git commit -m "提醒：新增通知筛选规则和通知编号"
```

### Task 2.3: 调度器核心（串行、只取消待发、按任务编号重排）

**Files:**
- Create: `frontend/lib/services/task_reminder/reminder_platform.dart`
- Create: `frontend/lib/services/task_reminder/reminder_permissions.dart`
- Create: `frontend/lib/services/task_reminder/reminder_preference.dart`
- Create: `frontend/lib/services/task_reminder/task_reminder_scheduler.dart`
- Create: `frontend/test/support/reminder_fakes.dart`
- Create: `frontend/test/task_reminder_scheduler_test.dart`

**Interfaces:**
- Consumes: `remindableTasks`、`reminderIdOf`（Task 2.2）、`Task.startAt`（Task 2.1）
- Produces:
  - `abstract class ReminderPlatform { Future<void> init({required void Function(String taskId) onTap}); Future<String?> launchTaskId(); Future<bool> canScheduleExact(); Future<List<int>> pendingIds(); Future<void> schedule({required int id, required String title, required DateTime at, required String taskId, required bool exact}); Future<void> cancel(int id); Future<void> cancelAllIncludingShown(); }`
  - `enum NotificationAccess { granted, denied, permanentlyDenied }`；`abstract class ReminderPermissions { Future<NotificationAccess> notificationAccess(); Future<NotificationAccess> requestNotification(); Future<void> openNotificationSettings(); Future<void> openExactAlarmSettings(); }`；`class DevicePermissions implements ReminderPermissions`（用 `permission_handler`）
  - `class ReminderPreference { const ReminderPreference(); static const key = 'task_reminder_enabled'; Future<bool> isEnabled(); Future<void> setEnabled(bool value); }`
  - `class TaskReminderScheduler { TaskReminderScheduler({required ReminderPlatform platform, required ReminderPermissions permissions, ReminderPreference preference, DateTime Function()? now}); Future<void> reschedule(List<Task> tasks); Future<void> clearAll(); }`
  - 测试辅助：`FakeReminderPlatform`、`FakeReminderPermissions`、`ScheduledReminder`、`makeScheduler(platform, {permissions, now})`

- [ ] **Step 1: 写三个接口/小类（它们没有逻辑可测，先落地，供测试引用）**

`reminder_platform.dart`：

```dart
abstract class ReminderPlatform {
  Future<void> init({required void Function(String taskId) onTap});
  Future<String?> launchTaskId();
  Future<bool> canScheduleExact();
  Future<List<int>> pendingIds();
  Future<void> schedule({
    required int id,
    required String title,
    required DateTime at,
    required String taskId,
    required bool exact,
  });
  Future<void> cancel(int id);
  Future<void> cancelAllIncludingShown();
}
```

`reminder_permissions.dart`：

```dart
import 'package:permission_handler/permission_handler.dart';

enum NotificationAccess { granted, denied, permanentlyDenied }

abstract class ReminderPermissions {
  Future<NotificationAccess> notificationAccess();
  Future<NotificationAccess> requestNotification();
  Future<void> openNotificationSettings();
  Future<void> openExactAlarmSettings();
}

class DevicePermissions implements ReminderPermissions {
  const DevicePermissions();

  NotificationAccess _map(PermissionStatus status) {
    if (status.isGranted) return NotificationAccess.granted;
    if (status.isPermanentlyDenied) return NotificationAccess.permanentlyDenied;
    return NotificationAccess.denied;
  }

  @override
  Future<NotificationAccess> notificationAccess() async => _map(await Permission.notification.status);

  @override
  Future<NotificationAccess> requestNotification() async => _map(await Permission.notification.request());

  @override
  Future<void> openNotificationSettings() async {
    await openAppSettings();
  }

  @override
  Future<void> openExactAlarmSettings() async {
    await Permission.scheduleExactAlarm.request();
  }
}
```

`reminder_preference.dart`：

```dart
import 'package:shared_preferences/shared_preferences.dart';

class ReminderPreference {
  const ReminderPreference();

  static const key = 'task_reminder_enabled';

  Future<bool> isEnabled() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(key) ?? false;
  }

  Future<void> setEnabled(bool value) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(key, value);
  }
}
```

- [ ] **Step 2: 写假实现和测试辅助**

`frontend/test/support/reminder_fakes.dart`：

```dart
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_platform.dart';
import 'package:mysecretary/services/task_reminder/task_reminder_scheduler.dart';

class ScheduledReminder {
  const ScheduledReminder({
    required this.id,
    required this.title,
    required this.at,
    required this.taskId,
    required this.exact,
  });
  final int id;
  final String title;
  final DateTime at;
  final String taskId;
  final bool exact;
}

class FakeReminderPlatform implements ReminderPlatform {
  bool exactAvailable = true;
  Object? failScheduleWith;
  String? launchId;
  void Function(String taskId)? onTap;
  final pending = <int, ScheduledReminder>{};
  final shown = <int>{};
  final scheduleLog = <int>[];
  final cancelCalls = <int>[];
  var cancelAllCalls = 0;
  var calls = 0;

  @override
  Future<void> init({required void Function(String taskId) onTap}) async {
    calls++;
    this.onTap = onTap;
  }

  @override
  Future<String?> launchTaskId() async {
    calls++;
    return launchId;
  }

  @override
  Future<bool> canScheduleExact() async {
    calls++;
    return exactAvailable;
  }

  @override
  Future<List<int>> pendingIds() async {
    calls++;
    return pending.keys.toList();
  }

  @override
  Future<void> schedule({
    required int id,
    required String title,
    required DateTime at,
    required String taskId,
    required bool exact,
  }) async {
    calls++;
    if (failScheduleWith != null) throw failScheduleWith!;
    scheduleLog.add(id);
    pending[id] = ScheduledReminder(id: id, title: title, at: at, taskId: taskId, exact: exact);
  }

  @override
  Future<void> cancel(int id) async {
    calls++;
    cancelCalls.add(id);
    pending.remove(id);
  }

  @override
  Future<void> cancelAllIncludingShown() async {
    calls++;
    cancelAllCalls++;
    pending.clear();
    shown.clear();
  }

  void fire(int id) {
    if (pending.remove(id) != null) shown.add(id);
  }
}

class FakeReminderPermissions implements ReminderPermissions {
  NotificationAccess access = NotificationAccess.granted;
  NotificationAccess requestResult = NotificationAccess.granted;
  var requestCalls = 0;
  var openNotificationSettingsCalls = 0;
  var openExactAlarmSettingsCalls = 0;

  @override
  Future<NotificationAccess> notificationAccess() async => access;

  @override
  Future<NotificationAccess> requestNotification() async {
    requestCalls++;
    access = requestResult;
    return access;
  }

  @override
  Future<void> openNotificationSettings() async {
    openNotificationSettingsCalls++;
  }

  @override
  Future<void> openExactAlarmSettings() async {
    openExactAlarmSettingsCalls++;
  }
}

TaskReminderScheduler makeScheduler(
  FakeReminderPlatform platform, {
  FakeReminderPermissions? permissions,
  DateTime? now,
}) =>
    TaskReminderScheduler(
      platform: platform,
      permissions: permissions ?? FakeReminderPermissions(),
      now: () => now ?? DateTime(2026, 12, 16, 14),
    );
```

- [ ] **Step 3: 写失败的测试**

`frontend/test/task_reminder_scheduler_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/services/task_reminder/reminder_rules.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

Task task(String id, {String start = '15:00', int status = 1}) =>
    makeTask(id: id, title: '任务$id', startTime: start, endTime: '23:30', status: status);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeReminderPlatform platform;

  setUp(() {
    SharedPreferences.setMockInitialValues({ReminderPreference.key: true});
    platform = FakeReminderPlatform();
  });

  test('给符合条件的任务在开始时刻安排一条通知，只带标题和任务编号', () async {
    await makeScheduler(platform).reschedule([task('a')]);

    final r = platform.pending[reminderIdOf('a')]!;
    expect(r.title, '任务a');
    expect(r.at, DateTime(2026, 12, 16, 15));
    expect(r.taskId, 'a');
    expect(r.exact, isTrue);
  });

  test('连续同步两次，同一任务只有一条待发通知', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    await s.reschedule([task('a')]);

    expect(platform.pending, hasLength(1));
    expect(platform.cancelCalls, [reminderIdOf('a')]);
  });

  test('任务改了时间后，只剩新时间', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a', start: '15:00')]);
    await s.reschedule([task('a', start: '16:00')]);

    expect(platform.pending, hasLength(1));
    expect(platform.pending.values.single.at, DateTime(2026, 12, 16, 16));
  });

  test('任务变成已完成后，待发通知被取消', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    await s.reschedule([task('a', status: 2)]);

    expect(platform.pending, isEmpty);
  });

  test('两次调度几乎同时发起，只执行最新一次，不重复', () async {
    final s = makeScheduler(platform);
    await Future.wait([
      s.reschedule([task('a')]),
      s.reschedule([task('a'), task('b')]),
    ]);

    expect(platform.pending.keys.toSet(), {reminderIdOf('a'), reminderIdOf('b')});
    expect(platform.scheduleLog, hasLength(2));
  });

  test('已经弹出、留在通知栏里的通知不会被后续调度取消', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    platform.fire(reminderIdOf('a'));

    await s.reschedule([]);

    expect(platform.shown, {reminderIdOf('a')});
    expect(platform.cancelCalls, isNot(contains(reminderIdOf('a'))));
  });

  test('开关关闭时清掉待发通知，不再安排', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    SharedPreferences.setMockInitialValues({ReminderPreference.key: false});

    await s.reschedule([task('a')]);

    expect(platform.pending, isEmpty);
  });

  test('通知权限被关闭时不安排', () async {
    final permissions = FakeReminderPermissions()..access = NotificationAccess.denied;

    await makeScheduler(platform, permissions: permissions).reschedule([task('a')]);

    expect(platform.pending, isEmpty);
  });

  test('平台抛错不会让调度链卡死，下一次照常执行', () async {
    final s = makeScheduler(platform);
    platform.failScheduleWith = StateError('boom');
    await s.reschedule([task('a')]);
    expect(platform.pending, isEmpty);

    platform.failScheduleWith = null;
    await s.reschedule([task('a')]);
    expect(platform.pending, hasLength(1));
  });

  test('clearAll 连已弹出的一起清，并丢弃排队中的调度', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    platform.fire(reminderIdOf('a'));

    final queued = s.reschedule([task('b')]);
    final cleared = s.clearAll();
    await Future.wait([queued, cleared]);

    expect(platform.pending, isEmpty);
    expect(platform.shown, isEmpty);
    expect(platform.cancelAllCalls, 1);
  });
}
```

- [ ] **Step 4: 运行，确认失败**

```bash
cd frontend && flutter test test/task_reminder_scheduler_test.dart
```

Expected: FAIL，报找不到 `task_reminder_scheduler.dart`（`reminder_fakes.dart` 里的 import 也会报错）。

- [ ] **Step 5: 写调度器**

`frontend/lib/services/task_reminder/task_reminder_scheduler.dart`：

```dart
import 'package:flutter/foundation.dart';
import '../../models/task.dart';
import 'reminder_permissions.dart';
import 'reminder_platform.dart';
import 'reminder_preference.dart';
import 'reminder_rules.dart';

class TaskReminderScheduler {
  TaskReminderScheduler({
    required ReminderPlatform platform,
    required ReminderPermissions permissions,
    ReminderPreference preference = const ReminderPreference(),
    DateTime Function()? now,
  })  : _platform = platform,
        _permissions = permissions,
        _preference = preference,
        _now = now ?? DateTime.now;

  final ReminderPlatform _platform;
  final ReminderPermissions _permissions;
  final ReminderPreference _preference;
  final DateTime Function() _now;

  Future<void> _tail = Future.value();
  List<Task>? _queued;

  Future<void> reschedule(List<Task> tasks) {
    _queued = tasks;
    return _serial(() async {
      final next = _queued;
      if (next == null) return;
      _queued = null;
      await _apply(next);
    });
  }

  Future<void> clearAll() {
    _queued = null;
    return _serial(_platform.cancelAllIncludingShown);
  }

  Future<void> _serial(Future<void> Function() job) {
    return _tail = _tail.then((_) async {
      try {
        await job();
      } catch (e, s) {
        debugPrint('任务通知调度失败: $e\n$s');
      }
    });
  }

  Future<void> _cancelPending() async {
    for (final id in await _platform.pendingIds()) {
      await _platform.cancel(id);
    }
  }

  Future<void> _apply(List<Task> tasks) async {
    final enabled = await _preference.isEnabled();
    final access = await _permissions.notificationAccess();
    await _cancelPending();
    if (!enabled || access != NotificationAccess.granted) return;
    final exact = await _platform.canScheduleExact();
    for (final task in remindableTasks(tasks, _now())) {
      await _platform.schedule(
        id: reminderIdOf(task.id),
        title: task.title,
        at: task.startAt!,
        taskId: task.id,
        exact: exact,
      );
    }
  }
}
```

- [ ] **Step 6: 运行，确认通过**

```bash
cd frontend && flutter test test/task_reminder_scheduler_test.dart && flutter analyze --no-fatal-infos --no-fatal-warnings
```

Expected: 10 个用例 PASS；`flutter analyze` 无 error。

- [ ] **Step 7: 提交**

```bash
git add frontend/lib/services/task_reminder frontend/test/support/reminder_fakes.dart frontend/test/task_reminder_scheduler_test.dart
git commit -m "提醒：新增通知调度器，串行重排、只取消待发的"
```

---

### Task 2.4: 成功但列表为空要清掉旧通知

**Files:**
- Modify: `frontend/test/task_reminder_scheduler_test.dart`

（行为随 Task 2.3 的全量重排落地，本任务只补测试；「取列表失败时不清除」那一半在 Task 3.1。）

- [ ] **Step 1: 在 `main()` 末尾加用例**

```dart
  test('成功取回但列表为空时，旧的待发通知被全部取消', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a'), task('b')]);
    expect(platform.pending, hasLength(2));

    await s.reschedule([]);

    expect(platform.pending, isEmpty);
    expect(platform.cancelCalls, hasLength(2));
  });
```

- [ ] **Step 2: 运行，确认通过**

```bash
cd frontend && flutter test test/task_reminder_scheduler_test.dart
```

Expected: 11 个用例 PASS。

- [ ] **Step 3: 提交**

```bash
git add frontend/test/task_reminder_scheduler_test.dart
git commit -m "提醒：补测试，空列表会清掉旧通知"
```

---

### Task 2.5: 精确闹钟降级，以及对外查询能力和跳转

**Files:**
- Modify: `frontend/lib/services/task_reminder/task_reminder_scheduler.dart`
- Modify: `frontend/test/task_reminder_scheduler_test.dart`

**Interfaces:**
- Produces: `Future<bool> TaskReminderScheduler.exactAvailable()`、`Future<void> TaskReminderScheduler.openExactAlarmSettings()`

- [ ] **Step 1: 在测试文件的 `main()` 末尾加用例**

```dart
  test('精确闹钟不可用时仍安排通知，但用非精确方式', () async {
    platform.exactAvailable = false;

    await makeScheduler(platform).reschedule([task('a')]);

    expect(platform.pending.values.single.exact, isFalse);
  });

  test('授予精确闹钟后，下一次调度恢复精确方式', () async {
    final s = makeScheduler(platform);
    platform.exactAvailable = false;
    await s.reschedule([task('a')]);
    expect(platform.pending.values.single.exact, isFalse);

    platform.exactAvailable = true;
    await s.reschedule([task('a')]);

    expect(platform.pending.values.single.exact, isTrue);
  });

  test('exactAvailable() 反映平台能力', () async {
    final s = makeScheduler(platform);
    platform.exactAvailable = false;
    expect(await s.exactAvailable(), isFalse);
    platform.exactAvailable = true;
    expect(await s.exactAvailable(), isTrue);
  });

  test('openExactAlarmSettings() 转给权限层', () async {
    final permissions = FakeReminderPermissions();
    await makeScheduler(platform, permissions: permissions).openExactAlarmSettings();
    expect(permissions.openExactAlarmSettingsCalls, 1);
  });
```

- [ ] **Step 2: 运行，确认后两个失败、前两个已通过**

```bash
cd frontend && flutter test test/task_reminder_scheduler_test.dart
```

Expected: 前两个新用例 PASS（行为已随 2.3 落地）；后两个 FAIL，报 `The method 'exactAvailable' isn't defined`。

- [ ] **Step 3: 在 `TaskReminderScheduler` 里加两个方法**

放在 `clearAll()` 后面：

```dart
  Future<bool> exactAvailable() => _platform.canScheduleExact();

  Future<void> openExactAlarmSettings() => _permissions.openExactAlarmSettings();
```

- [ ] **Step 4: 运行，确认全部通过，提交**

```bash
cd frontend && flutter test test/task_reminder_scheduler_test.dart
git add frontend/lib/services/task_reminder/task_reminder_scheduler.dart frontend/test/task_reminder_scheduler_test.dart
git commit -m "提醒：精确闹钟降级的测试，并暴露能力查询和跳转"
```

Expected: 15 个用例 PASS。

---

### Task 2.6: 真实适配器、渠道和 `TaskReminderScheduler.shared`

**Files:**
- Create: `frontend/lib/services/task_reminder/local_notifications_platform.dart`
- Modify: `frontend/lib/services/task_reminder/task_reminder_scheduler.dart`

**Interfaces:**
- Produces: `class LocalNotificationsPlatform implements ReminderPlatform`；`static final TaskReminderScheduler TaskReminderScheduler.shared`

- [ ] **Step 1: 写适配器（唯一碰插件的文件）**

```dart
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/timezone.dart' as tz;
import 'reminder_platform.dart';

class LocalNotificationsPlatform implements ReminderPlatform {
  static const channelId = 'task_reminder';
  static const channelName = '任务提醒';
  static const _smallIcon = 'ic_stat_task';

  late final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();

  AndroidFlutterLocalNotificationsPlugin? get _android =>
      _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();

  @override
  Future<void> init({required void Function(String taskId) onTap}) async {
    await _plugin.initialize(
      const InitializationSettings(android: AndroidInitializationSettings(_smallIcon)),
      onDidReceiveNotificationResponse: (response) {
        final taskId = response.payload;
        if (taskId != null && taskId.isNotEmpty) onTap(taskId);
      },
    );
    await _android?.createNotificationChannel(
      const AndroidNotificationChannel(channelId, channelName, importance: Importance.high),
    );
  }

  @override
  Future<String?> launchTaskId() async {
    final details = await _plugin.getNotificationAppLaunchDetails();
    if (details == null || !details.didNotificationLaunchApp) return null;
    return details.notificationResponse?.payload;
  }

  @override
  Future<bool> canScheduleExact() async => await _android?.canScheduleExactNotifications() ?? false;

  @override
  Future<List<int>> pendingIds() async =>
      (await _plugin.pendingNotificationRequests()).map((request) => request.id).toList();

  @override
  Future<void> schedule({
    required int id,
    required String title,
    required DateTime at,
    required String taskId,
    required bool exact,
  }) {
    return _plugin.zonedSchedule(
      id,
      title,
      null,
      tz.TZDateTime.fromMillisecondsSinceEpoch(tz.UTC, at.millisecondsSinceEpoch),
      const NotificationDetails(
        android: AndroidNotificationDetails(
          channelId,
          channelName,
          importance: Importance.high,
          priority: Priority.high,
          icon: _smallIcon,
        ),
      ),
      androidScheduleMode: exact ? AndroidScheduleMode.exactAllowWhileIdle : AndroidScheduleMode.inexactAllowWhileIdle,
      payload: taskId,
    );
  }

  @override
  Future<void> cancel(int id) => _plugin.cancel(id);

  @override
  Future<void> cancelAllIncludingShown() => _plugin.cancelAll();
}
```

- [ ] **Step 2: 在调度器里加共享实例**

`task_reminder_scheduler.dart` 顶部加 `import 'local_notifications_platform.dart';`，在构造函数前加：

```dart
  static final TaskReminderScheduler shared = TaskReminderScheduler(
    platform: LocalNotificationsPlatform(),
    permissions: const DevicePermissions(),
  );
```

- [ ] **Step 3: 编译检查**

```bash
cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test test/task_reminder_scheduler_test.dart && flutter build apk --debug
```

Expected: analyze 无 error；既有测试 PASS；构建成功。**如果 analyze 报适配器里的方法签名错误**（插件版本不同），按报错和该版本 README 改 `local_notifications_platform.dart` 里的调用写法（例如改成命名参数），不改调度器和接口。

- [ ] **Step 4: 提交**

```bash
git add frontend/lib/services/task_reminder
git commit -m "提醒：新增本地通知适配器和「任务提醒」渠道"
```

（tasks.md 2.6 要求的「真机上看到渠道、有横幅和提示音」在 Task 4.4 之后与 Task 5.1 一起验证。）

---

### Task 2.7: 点通知打开任务详情页（含冷启动）

**Files:**
- Modify: `frontend/lib/services/task_reminder/task_reminder_scheduler.dart`
- Create: `frontend/lib/providers/task_reminder_provider.dart`
- Create: `frontend/lib/widgets/pending_task_opener.dart`
- Modify: `frontend/lib/main.dart`
- Modify: `frontend/test/task_reminder_scheduler_test.dart`
- Create: `frontend/test/pending_task_opener_test.dart`

**Interfaces:**
- Produces: `Future<void> TaskReminderScheduler.init({required void Function(String taskId) onTap})`、`Future<String?> TaskReminderScheduler.launchTaskId()`、`final pendingTaskOpenProvider = StateProvider<String?>`、`class PendingTaskOpener extends ConsumerStatefulWidget { PendingTaskOpener({required GoRouter router, required Widget child}) }`

- [ ] **Step 1: 调度器测试（红灯）**

在 `task_reminder_scheduler_test.dart` 的 `main()` 末尾加：

```dart
  test('init 把点击回调交给平台，launchTaskId 返回冷启动的任务编号', () async {
    final s = makeScheduler(platform);
    String? tapped;
    await s.init(onTap: (id) => tapped = id);
    platform.onTap!('abc');
    expect(tapped, 'abc');

    platform.launchId = 'xyz';
    expect(await s.launchTaskId(), 'xyz');
  });
```

运行 `cd frontend && flutter test test/task_reminder_scheduler_test.dart`，Expected: FAIL（`init` 未定义）。

- [ ] **Step 2: 给调度器加两个方法**

放在 `exactAvailable()` 前面：

```dart
  Future<void> init({required void Function(String taskId) onTap}) => _platform.init(onTap: onTap);

  Future<String?> launchTaskId() => _platform.launchTaskId();
```

- [ ] **Step 3: 写「待打开任务」提供者和组件**

`frontend/lib/providers/task_reminder_provider.dart`：

```dart
import 'package:flutter_riverpod/flutter_riverpod.dart';

final pendingTaskOpenProvider = StateProvider<String?>((ref) => null);
```

`frontend/lib/widgets/pending_task_opener.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../providers/task_reminder_provider.dart';

class PendingTaskOpener extends ConsumerStatefulWidget {
  const PendingTaskOpener({super.key, required this.router, required this.child});

  final GoRouter router;
  final Widget child;

  @override
  ConsumerState<PendingTaskOpener> createState() => _PendingTaskOpenerState();
}

class _PendingTaskOpenerState extends ConsumerState<PendingTaskOpener> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _open());
  }

  void _open() {
    if (!mounted) return;
    final taskId = ref.read(pendingTaskOpenProvider);
    if (taskId == null) return;
    ref.read(pendingTaskOpenProvider.notifier).state = null;
    widget.router.push('/task/$taskId');
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<String?>(pendingTaskOpenProvider, (_, __) => _open());
    return widget.child;
  }
}
```

- [ ] **Step 4: 写组件测试**

`frontend/test/pending_task_opener_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/widgets/pending_task_opener.dart';

Future<void> pumpApp(WidgetTester tester, ProviderContainer container) async {
  final router = GoRouter(routes: [
    GoRoute(path: '/', builder: (_, __) => const Text('首页')),
    GoRoute(path: '/task/:id', builder: (_, state) => Text('详情 ${state.pathParameters['id']}')),
  ]);
  await tester.pumpWidget(UncontrolledProviderScope(
    container: container,
    child: MaterialApp.router(
      routerConfig: router,
      builder: (context, child) => PendingTaskOpener(router: router, child: child ?? const SizedBox.shrink()),
    ),
  ));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('App 运行时点击通知，打开对应任务的详情页并清掉待打开标记', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    await pumpApp(tester, container);
    expect(find.text('首页'), findsOneWidget);

    container.read(pendingTaskOpenProvider.notifier).state = 'abc';
    await tester.pumpAndSettle();

    expect(find.text('详情 abc'), findsOneWidget);
    expect(container.read(pendingTaskOpenProvider), isNull);
  });

  testWidgets('冷启动：启动前就记下的任务编号，第一帧之后打开详情页', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    container.read(pendingTaskOpenProvider.notifier).state = 'cold';

    await pumpApp(tester, container);

    expect(find.text('详情 cold'), findsOneWidget);
  });
}
```

- [ ] **Step 5: 接进 `main.dart`**

顶部加 import：

```dart
import 'providers/task_reminder_provider.dart';
import 'services/task_reminder/task_reminder_scheduler.dart';
import 'widgets/pending_task_opener.dart';
```

在 `runApp(...)` 前面加：

```dart
  try {
    final reminders = TaskReminderScheduler.shared;
    await reminders.init(onTap: (id) => container.read(pendingTaskOpenProvider.notifier).state = id);
    container.read(pendingTaskOpenProvider.notifier).state = await reminders.launchTaskId();
  } catch (e) {
    debugPrint('任务通知初始化失败: $e');
  }
```

把 `MaterialApp.router(...)` 里的 `routerConfig: router,` 改成：

```dart
      routerConfig: router,
      builder: (context, child) => PendingTaskOpener(router: router, child: child ?? const SizedBox.shrink()),
```

- [ ] **Step 6: 运行，确认通过**

```bash
cd frontend && flutter test test/task_reminder_scheduler_test.dart test/pending_task_opener_test.dart && flutter analyze --no-fatal-infos --no-fatal-warnings
```

Expected: 全部 PASS；analyze 无 error。

- [ ] **Step 7: 提交**

```bash
git add frontend/lib frontend/test
git commit -m "提醒：点通知打开任务详情页，支持冷启动"
```

（tasks.md 2.7 里「前台、后台、划掉 App 三种状态下真机点击」和「记录未登录时点击的落点」放在 Task 5.3 的真机会话里。）

---

### Task 2.8: 只在 Android 启用

**Files:**
- Modify: `frontend/lib/services/task_reminder/task_reminder_scheduler.dart`
- Modify: `frontend/test/support/reminder_fakes.dart`
- Modify: `frontend/test/task_reminder_scheduler_test.dart`

**Interfaces:**
- Produces: `TaskReminderScheduler({... bool? supported})`，默认 `Platform.isAndroid`；不支持时 `reschedule`、`clearAll`、`init`、`launchTaskId`、`exactAvailable` 都不碰平台和权限层

- [ ] **Step 1: 写失败的测试，并让辅助函数默认 `supported: true`**

`reminder_fakes.dart` 里把 `makeScheduler` 改成：

```dart
TaskReminderScheduler makeScheduler(
  FakeReminderPlatform platform, {
  FakeReminderPermissions? permissions,
  DateTime? now,
  bool supported = true,
}) =>
    TaskReminderScheduler(
      platform: platform,
      permissions: permissions ?? FakeReminderPermissions(),
      supported: supported,
      now: () => now ?? DateTime(2026, 12, 16, 14),
    );
```

测试文件 `main()` 末尾加：

```dart
  test('不支持的平台（iOS）上不碰平台层，也不申请权限', () async {
    final permissions = FakeReminderPermissions();
    final s = makeScheduler(platform, permissions: permissions, supported: false);

    await s.reschedule([task('a')]);
    await s.clearAll();
    await s.init(onTap: (_) {});
    expect(await s.launchTaskId(), isNull);
    expect(await s.exactAvailable(), isFalse);

    expect(platform.calls, 0);
    expect(permissions.requestCalls, 0);
  });
```

运行 `cd frontend && flutter test test/task_reminder_scheduler_test.dart`，Expected: FAIL（`supported` 参数不存在）。

- [ ] **Step 2: 实现**

`task_reminder_scheduler.dart` 顶部加 `import 'dart:io' show Platform;`，构造函数加参数和字段：

```dart
    bool? supported,
    DateTime Function()? now,
  })  : _platform = platform,
        _permissions = permissions,
        _preference = preference,
        _supported = supported ?? Platform.isAndroid,
        _now = now ?? DateTime.now;
```

```dart
  final bool _supported;
```

把 `reschedule`、`clearAll`、`init`、`launchTaskId`、`exactAvailable` 改成：

```dart
  Future<void> reschedule(List<Task> tasks) {
    if (!_supported) return Future.value();
    _queued = tasks;
    return _serial(() async {
      final next = _queued;
      if (next == null) return;
      _queued = null;
      await _apply(next);
    });
  }

  Future<void> clearAll() {
    if (!_supported) return Future.value();
    _queued = null;
    return _serial(_platform.cancelAllIncludingShown);
  }

  Future<void> init({required void Function(String taskId) onTap}) async {
    if (_supported) await _platform.init(onTap: onTap);
  }

  Future<String?> launchTaskId() async => _supported ? _platform.launchTaskId() : null;

  Future<bool> exactAvailable() async => _supported && await _platform.canScheduleExact();
```

- [ ] **Step 3: 运行，确认通过，提交**

```bash
cd frontend && flutter test test/task_reminder_scheduler_test.dart && flutter test
git add frontend/lib/services/task_reminder/task_reminder_scheduler.dart frontend/test
git commit -m "提醒：通知只在 Android 上启用"
```

Expected: 全部 PASS（调度器测试 17 个）。

### Task 3.1: 通知调度与日历同步并列接入 `syncToday()`

**Files:**
- Modify: `frontend/lib/providers/calendar_provider.dart`
- Create: `frontend/test/support/fake_http.dart`
- Create: `frontend/test/calendar_sync_reminders_test.dart`

**Interfaces:**
- Consumes: `TaskReminderScheduler.shared.reschedule`（Task 2.6）
- Produces: `CalendarNotifier({Future<List<Task>> Function()? fetchUpcoming, Future<bool> Function(List<Task>)? syncCalendar, Future<void> Function(List<Task>)? scheduleReminders, Future<void> Function(String date, int taskCount, int status)? reportAck})`，四个参数缺省时用真实依赖，`CalendarNotifier()` 的现有调用不用改；测试辅助 `FakeHttp`（可注入的假 HTTP 适配器，记录请求，`statusOf` 决定状态码，`body` 决定返回体）

- [ ] **Step 1: 写假 HTTP 适配器（后面几个任务都会用）**

`frontend/test/support/fake_http.dart`：

```dart
import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';

class FakeHttp implements HttpClientAdapter {
  final requests = <RequestOptions>[];
  int Function(RequestOptions options) statusOf = (_) => 200;
  Object body = const {'tasks': [], 'marks': {}, 'success': true};

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    requests.add(options);
    return ResponseBody.fromString(
      jsonEncode(body),
      statusOf(options),
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}
```

- [ ] **Step 2: 写失败的测试**

`frontend/test/calendar_sync_reminders_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final tasks = [makeTask(id: 'a'), makeTask(id: 'b', startTime: null)];
  late List<List<Task>> scheduled;
  late List<String> acks;

  setUp(() {
    scheduled = [];
    acks = [];
  });

  CalendarNotifier build({
    Future<List<Task>> Function()? fetch,
    Future<bool> Function(List<Task>)? calendar,
    Future<void> Function(List<Task>)? reminders,
  }) =>
      CalendarNotifier(
        fetchUpcoming: fetch ?? () async => tasks,
        syncCalendar: calendar ?? (_) async => true,
        scheduleReminders: reminders ?? (list) async => scheduled.add(list),
        reportAck: (date, count, status) async => acks.add('$count:$status'),
      );

  test('日历和通知都成功：返回有时间的任务数，上报 ack，通知调度被调用一次', () async {
    final count = await build().syncToday();

    expect(count, 1);
    expect(acks, ['1:1']);
    expect(scheduled, [tasks]);
  });

  test('用户拒绝日历权限（同步返回 false）：通知照常调度，不上报 ack', () async {
    final count = await build(calendar: (_) async => false).syncToday();

    expect(count, -1);
    expect(acks, isEmpty);
    expect(scheduled, [tasks]);
  });

  test('日历同步抛异常：通知仍然被调度', () async {
    final notifier = build(calendar: (_) async => throw StateError('日历炸了'));

    await expectLater(notifier.syncToday(), throwsStateError);

    expect(scheduled, [tasks]);
  });

  test('通知调度抛异常：不影响日历同步的结果和 ack 上报', () async {
    final count = await build(reminders: (_) async => throw StateError('通知炸了')).syncToday();

    expect(count, 1);
    expect(acks, ['1:1']);
  });

  test('取任务列表失败：日历和通知都不动，已排的通知原样保留', () async {
    SharedPreferences.setMockInitialValues({ReminderPreference.key: true});
    final platform = FakeReminderPlatform();
    final scheduler = makeScheduler(platform);
    await scheduler.reschedule([makeTask(id: 'a')]);
    expect(platform.pending, hasLength(1));

    var calendarCalls = 0;
    final notifier = build(
      fetch: () async => throw Exception('没有网络'),
      calendar: (_) async {
        calendarCalls++;
        return true;
      },
      reminders: scheduler.reschedule,
    );
    await expectLater(notifier.syncToday(), throwsException);

    expect(calendarCalls, 0);
    expect(platform.pending, hasLength(1));
    expect(platform.cancelCalls, isEmpty);
  });
}
```

- [ ] **Step 3: 运行，确认失败**

```bash
cd frontend && flutter test test/calendar_sync_reminders_test.dart
```

Expected: FAIL，报 `The named parameter 'fetchUpcoming' isn't defined`。

- [ ] **Step 4: 改 `calendar_provider.dart`**

顶部 import 增加：

```dart
import 'package:flutter/foundation.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';
```

把构造函数和字段（原来是 `CalendarNotifier() : super(...)`、`final _api = ApiService();`、`final _calSvc = CalendarService();`）替换为：

```dart
  CalendarNotifier({
    Future<List<Task>> Function()? fetchUpcoming,
    Future<bool> Function(List<Task>)? syncCalendar,
    Future<void> Function(List<Task>)? scheduleReminders,
    Future<void> Function(String date, int taskCount, int status)? reportAck,
  })  : _fetchUpcoming = fetchUpcoming ?? ApiService().getUpcomingTasks,
        _syncCalendar = syncCalendar ?? CalendarService().syncTasks,
        _scheduleReminders = scheduleReminders ?? TaskReminderScheduler.shared.reschedule,
        _reportAck = reportAck ?? ApiService().reportCalendarSyncAck,
        super(CalendarState(selectedDate: DateTime.now()));

  final _api = ApiService();
  final Future<List<Task>> Function() _fetchUpcoming;
  final Future<bool> Function(List<Task>) _syncCalendar;
  final Future<void> Function(List<Task>) _scheduleReminders;
  final Future<void> Function(String date, int taskCount, int status) _reportAck;
```

把 `syncToday()` 开头：

```dart
    final tasks = await _api.getUpcomingTasks();
    final success = await _calSvc.syncTasks(tasks);
```

替换为：

```dart
    final tasks = await _fetchUpcoming();
    final reminders = _runReminders(tasks);
    var success = false;
    try {
      success = await _syncCalendar(tasks);
    } finally {
      await reminders;
    }
```

把 `await _api.reportCalendarSyncAck(today, withTime, 1);` 改成 `await _reportAck(today, withTime, 1);`，并在 `syncToday()` 后面加一个私有方法：

```dart
  Future<void> _runReminders(List<Task> tasks) async {
    try {
      await _scheduleReminders(tasks);
    } catch (e) {
      debugPrint('任务通知调度失败: $e');
    }
  }
```

- [ ] **Step 5: 运行，确认通过**

```bash
cd frontend && flutter test test/calendar_sync_reminders_test.dart && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test
```

Expected: 5 个用例 PASS；analyze 无 error；全部既有测试 PASS。这同时证明了 tasks.md 2.4 的另一半：取列表失败时 `cancelCalls` 为空、`pending` 仍有 1 条。

- [ ] **Step 6: 提交**

```bash
git add frontend/lib/providers/calendar_provider.dart frontend/test/support/fake_http.dart frontend/test/calendar_sync_reminders_test.dart
git commit -m "提醒：通知调度与日历同步并列接入，互不影响"
```

---

### Task 3.2: 三个触发时机都会走到调度

**Files:**
- Create: `frontend/test/reminder_triggers_test.dart`

三个触发时机在代码里分别是：聊天页打开 → `syncTodayIfNeeded()`（`chat_page.dart:115`）；每条 AI 回复结束 → `chatProvider` 的 `onMessageDone`（`chat_provider.dart:157`）；日历页初始化 → `CalendarNotifier.init()`。它们最终都调 `syncToday()`，Task 3.1 已经让 `syncToday()` 调度通知；这里把三条入口各锁一个测试。

- [ ] **Step 1: 写测试**

```dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  var scheduled = 0;

  CalendarNotifier build() => CalendarNotifier(
        fetchUpcoming: () async => [makeTask()],
        syncCalendar: (_) async => true,
        scheduleReminders: (_) async {
          scheduled++;
        },
        reportAck: (_, __, ___) async {},
      );

  setUp(() => scheduled = 0);

  test('聊天页打开：syncTodayIfNeeded 触发一次调度', () async {
    await build().syncTodayIfNeeded();
    expect(scheduled, 1);
  });

  test('每条 AI 回复结束：onMessageDone 触发一次调度', () async {
    final container = ProviderContainer(overrides: [calendarProvider.overrideWith((ref) => build())]);
    addTearDown(container.dispose);

    await container.read(chatProvider.notifier).onMessageDone!();

    expect(scheduled, 1);
  });

  test('日历页初始化：init 触发一次调度', () async {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    final notifier = CalendarNotifier(
      syncCalendar: (_) async => true,
      scheduleReminders: (_) async {
        scheduled++;
      },
      reportAck: (_, __, ___) async {},
    );

    await notifier.init();

    expect(scheduled, 1);
  });
}
```

- [ ] **Step 2: 运行，确认通过**

```bash
cd frontend && flutter test test/reminder_triggers_test.dart
```

Expected: 3 个 PASS（实现随 3.1 落地，本任务是特性化测试）。如果第三个失败并报 JSON 解析错，检查 `FakeHttp.body` 是否同时含 `tasks` 和 `marks`。

- [ ] **Step 3: 提交**

```bash
git add frontend/test/reminder_triggers_test.dart
git commit -m "提醒：锁定三个触发时机都会调度通知"
```

---

### Task 3.3: 退出登录和注销账号成功后清除全部任务通知

**Files:**
- Modify: `frontend/lib/providers/auth_provider.dart`
- Create: `frontend/test/support/auth_fakes.dart`
- Create: `frontend/test/auth_logout_reminders_test.dart`

**Interfaces:**
- Produces: `AuthNotifier({Future<void> Function()? onSignedOut})`（缺省用 `TaskReminderScheduler.shared.clearAll`）；测试辅助 `LoggedInAuth({super.onSignedOut})`（已登录、`updateSettings` 为空操作）和 `testUser`

- [ ] **Step 1: 写测试辅助**

`frontend/test/support/auth_fakes.dart`：

```dart
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/providers/auth_provider.dart';

const testUser = AppUser(
  id: '1',
  nickname: '小明',
  timezone: 'Asia/Shanghai',
  voiceReplyEnabled: true,
  nightSummaryTime: '21:00:00',
  morningGreetingTime: '07:00:00',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
);

class LoggedInAuth extends AuthNotifier {
  LoggedInAuth({super.onSignedOut}) {
    state = const AuthState(user: testUser);
  }

  @override
  Future<void> updateSettings(Map<String, dynamic> settings) async {}
}
```

- [ ] **Step 2: 写失败的测试**

`frontend/test/auth_logout_reminders_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({ReminderPreference.key: true});
    FlutterSecureStorage.setMockInitialValues({});
  });

  test('退出登录后清除全部任务通知，登录态置空', () async {
    var cleared = 0;
    final auth = AuthNotifier(onSignedOut: () async {
      cleared++;
    });

    await auth.logout();

    expect(cleared, 1);
    expect(auth.state.isLoggedIn, isFalse);
  });

  test('令牌被动失效（sessionExpired）不清除通知', () {
    var cleared = 0;
    final auth = AuthNotifier(onSignedOut: () async {
      cleared++;
    });

    auth.sessionExpired();

    expect(cleared, 0);
  });

  test('接上真实调度器：退出登录后待发和已弹出的通知都被清掉', () async {
    final platform = FakeReminderPlatform();
    final scheduler = makeScheduler(platform);
    await scheduler.reschedule([makeTask(id: 'a'), makeTask(id: 'b', startTime: '16:00')]);
    platform.fire(platform.pending.keys.first);
    expect(platform.pending, hasLength(1));
    expect(platform.shown, hasLength(1));

    await AuthNotifier(onSignedOut: scheduler.clearAll).logout();

    expect(platform.pending, isEmpty);
    expect(platform.shown, isEmpty);
  });

  Future<void> pumpSettings(WidgetTester tester, List<int> cleared, int deleteStatus) async {
    final http = FakeHttp()..statusOf = (options) => options.method == 'DELETE' ? deleteStatus : 200;
    ApiService().init(httpClientAdapter: http);
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(initialLocation: '/settings', routes: [
      GoRoute(path: '/settings', builder: (_, __) => const SettingsPage()),
      GoRoute(path: '/login', builder: (_, __) => const Scaffold(body: Text('登录页占位'))),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => LoggedInAuth(onSignedOut: () async => cleared.add(1))),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
      ],
      child: MaterialApp.router(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();
    await tester.tap(find.text('注销账户'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('确认注销'));
    await tester.pumpAndSettle();
  }

  testWidgets('注销账号成功：清除通知并回到登录页', (tester) async {
    final cleared = <int>[];
    await pumpSettings(tester, cleared, 200);

    expect(cleared, [1]);
    expect(find.text('登录页占位'), findsOneWidget);
  });

  testWidgets('注销账号失败：账号还在，不清除通知', (tester) async {
    final cleared = <int>[];
    await pumpSettings(tester, cleared, 500);

    expect(cleared, isEmpty);
    expect(find.text('注销失败，请稍后重试'), findsOneWidget);
  });
}
```

- [ ] **Step 3: 运行，确认失败**

```bash
cd frontend && flutter test test/auth_logout_reminders_test.dart
```

Expected: FAIL，报 `The named parameter 'onSignedOut' isn't defined`。

- [ ] **Step 4: 改 `auth_provider.dart`**

顶部加 `import '../services/task_reminder/task_reminder_scheduler.dart';`。把 `AuthNotifier() : super(const AuthState());` 改成：

```dart
  AuthNotifier({Future<void> Function()? onSignedOut})
      : _onSignedOut = onSignedOut ?? TaskReminderScheduler.shared.clearAll,
        super(const AuthState());

  final Future<void> Function() _onSignedOut;
```

把 `logout()` 改成：

```dart
  Future<void> logout() async {
    await _api.logout();
    state = const AuthState();
    await _onSignedOut();
  }
```

- [ ] **Step 5: 运行，确认通过**

```bash
cd frontend && flutter test test/auth_logout_reminders_test.dart && flutter test
```

Expected: 5 个用例 PASS；全部既有测试 PASS（既有测试里的 `_LoggedInAuth` 子类不传参数，默认走 `shared.clearAll`，在 macOS 上被 Task 2.8 的 `supported` 判断拦成空操作）。

- [ ] **Step 6: 提交**

```bash
git add frontend/lib/providers/auth_provider.dart frontend/test/support/auth_fakes.dart frontend/test/auth_logout_reminders_test.dart
git commit -m "提醒：退出登录和注销账号成功后清除全部任务通知"
```

---

### Task 3.4: 换账号后待发通知只属于新账号

**Files:**
- Modify: `frontend/test/task_reminder_scheduler_test.dart`

（全量重排随 Task 2.3 落地，本任务是特性化测试，把「用户 A 令牌失效、用户 B 登录」的场景锁住。）

- [ ] **Step 1: 在 `main()` 末尾加用例**

```dart
  test('换账号：用户 A 的待发通知在用户 B 第一次调度后全部消失', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a1'), task('a2')]);

    await s.reschedule([task('b1')]);

    expect(platform.pending.keys.toSet(), {reminderIdOf('b1')});
  });
```

- [ ] **Step 2: 运行，确认通过，提交**

```bash
cd frontend && flutter test test/task_reminder_scheduler_test.dart
git add frontend/test/task_reminder_scheduler_test.dart
git commit -m "提醒：补测试，换账号后只剩新账号的通知"
```

Expected: 全部 PASS。

---

### Task 4.1: 「任务提醒」开关只存本设备，默认关闭，不上传

**Files:**
- Create: `frontend/test/reminder_preference_test.dart`

（`ReminderPreference` 随 Task 2.3 落地，本任务补行为测试。）

- [ ] **Step 1: 写测试**

```dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });

  test('默认关闭', () async {
    expect(await const ReminderPreference().isEnabled(), isFalse);
  });

  test('设置后能读回，并写在固定的键下', () async {
    await const ReminderPreference().setEnabled(true);

    expect(await const ReminderPreference().isEnabled(), isTrue);
    expect((await SharedPreferences.getInstance()).getBool('task_reminder_enabled'), isTrue);
  });

  test('读写开关不触发任何服务端请求', () async {
    final http = FakeHttp();
    ApiService().init(httpClientAdapter: http);

    await const ReminderPreference().setEnabled(true);
    await const ReminderPreference().isEnabled();
    await const ReminderPreference().setEnabled(false);

    expect(http.requests, isEmpty);
  });
}
```

- [ ] **Step 2: 运行，确认通过，提交**

```bash
cd frontend && flutter test test/reminder_preference_test.dart
git add frontend/test/reminder_preference_test.dart
git commit -m "提醒：补开关存储的行为测试"
```

Expected: 3 个 PASS。

---

### Task 4.2: 状态、开启、关闭（`status()` / `enable()` / `disable()`）和状态提供者

**Files:**
- Modify: `frontend/lib/services/task_reminder/task_reminder_scheduler.dart`
- Modify: `frontend/lib/providers/task_reminder_provider.dart`
- Create: `frontend/test/reminder_status_test.dart`

**Interfaces:**
- Produces:
  - `class ReminderStatus { const ReminderStatus({required bool supported, required bool enabled, required NotificationAccess access, required bool exactAvailable}); static const ReminderStatus unsupported; bool get active; }`（`active` = 支持 && 已开启 && 通知权限已授予）
  - `Future<ReminderStatus> TaskReminderScheduler.status()` / `enable()` / `disable()`、`Future<void> openNotificationSettings()`
  - `final taskReminderSchedulerProvider = Provider<TaskReminderScheduler>`；`class ReminderStatusNotifier extends StateNotifier<ReminderStatus> { ReminderStatusNotifier(TaskReminderScheduler, {Future<List<Task>> Function()? fetchUpcoming}); Future<void> refresh(); Future<ReminderStatus> enable(); Future<void> disable(); }`；`final reminderStatusProvider = StateNotifierProvider<ReminderStatusNotifier, ReminderStatus>`

- [ ] **Step 1: 写失败的测试**

`frontend/test/reminder_status_test.dart`：

```dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeReminderPlatform platform;
  late FakeReminderPermissions permissions;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    platform = FakeReminderPlatform();
    permissions = FakeReminderPermissions();
  });

  ReminderStatusNotifier build({bool supported = true}) => ReminderStatusNotifier(
        makeScheduler(platform, permissions: permissions, supported: supported),
        fetchUpcoming: () async => [makeTask()],
      );

  test('默认关闭：刷新后 supported、权限已授予、未开启', () async {
    final n = build();
    await n.refresh();

    expect(n.state.supported, isTrue);
    expect(n.state.enabled, isFalse);
    expect(n.state.access, NotificationAccess.granted);
    expect(n.state.active, isFalse);
  });

  test('开启：未授权时申请权限，授予后开关打开，并立刻为现有任务安排通知', () async {
    permissions
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.granted;
    final n = build();

    final status = await n.enable();

    expect(permissions.requestCalls, 1);
    expect(status.active, isTrue);
    expect(await const ReminderPreference().isEnabled(), isTrue);
    expect(platform.pending, hasLength(1));
  });

  test('开启：用户在系统弹窗里拒绝，开关保持关闭，不安排通知', () async {
    permissions
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.denied;
    final n = build();

    final status = await n.enable();

    expect(status.enabled, isFalse);
    expect(status.access, NotificationAccess.denied);
    expect(platform.pending, isEmpty);
  });

  test('开启：已选「不再询问」时不再申请，状态里带上 permanentlyDenied', () async {
    permissions.access = NotificationAccess.permanentlyDenied;
    final n = build();

    final status = await n.enable();

    expect(permissions.requestCalls, 0);
    expect(status.enabled, isFalse);
    expect(status.access, NotificationAccess.permanentlyDenied);
  });

  test('关闭：开关置为关闭，待发通知被清掉', () async {
    final n = build();
    await n.enable();
    expect(platform.pending, hasLength(1));

    await n.disable();

    expect(n.state.enabled, isFalse);
    expect(platform.pending, isEmpty);
  });

  test('不支持的平台：状态为 unsupported，也不申请权限', () async {
    final n = build(supported: false);

    final status = await n.enable();

    expect(status.supported, isFalse);
    expect(permissions.requestCalls, 0);
  });

  test('精确闹钟授予后回到前台刷新：待发通知改回精确方式', () async {
    platform.exactAvailable = false;
    final n = build();
    await n.enable();
    expect(platform.pending.values.single.exact, isFalse);

    platform.exactAvailable = true;
    await n.refresh();

    expect(platform.pending.values.single.exact, isTrue);
  });

  test('开启提醒只会拉任务列表，不会写服务端的用户设置', () async {
    final http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
    permissions.access = NotificationAccess.denied;

    await ReminderStatusNotifier(makeScheduler(platform, permissions: permissions)).enable();

    expect(http.requests, isNotEmpty);
    expect(http.requests.every((r) => r.path.endsWith('/tasks/upcoming')), isTrue);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd frontend && flutter test test/reminder_status_test.dart
```

Expected: FAIL，报 `ReminderStatusNotifier` 未定义。

- [ ] **Step 3: 调度器加状态和开关方法**

`task_reminder_scheduler.dart` 里，在 `class TaskReminderScheduler` 前面加：

```dart
class ReminderStatus {
  const ReminderStatus({
    required this.supported,
    required this.enabled,
    required this.access,
    required this.exactAvailable,
  });

  final bool supported;
  final bool enabled;
  final NotificationAccess access;
  final bool exactAvailable;

  static const unsupported = ReminderStatus(
    supported: false,
    enabled: false,
    access: NotificationAccess.denied,
    exactAvailable: false,
  );

  bool get active => supported && enabled && access == NotificationAccess.granted;
}
```

在 `exactAvailable()` 后面加：

```dart
  Future<ReminderStatus> status() async {
    if (!_supported) return ReminderStatus.unsupported;
    return ReminderStatus(
      supported: true,
      enabled: await _preference.isEnabled(),
      access: await _permissions.notificationAccess(),
      exactAvailable: await _platform.canScheduleExact(),
    );
  }

  Future<ReminderStatus> enable() async {
    if (!_supported) return ReminderStatus.unsupported;
    var access = await _permissions.notificationAccess();
    if (access == NotificationAccess.denied) access = await _permissions.requestNotification();
    if (access == NotificationAccess.granted) await _preference.setEnabled(true);
    return status();
  }

  Future<ReminderStatus> disable() async {
    if (!_supported) return ReminderStatus.unsupported;
    await _preference.setEnabled(false);
    await _serial(_cancelPending);
    return status();
  }

  Future<void> openNotificationSettings() => _permissions.openNotificationSettings();
```

- [ ] **Step 4: 状态提供者**

`frontend/lib/providers/task_reminder_provider.dart` 整个改成：

```dart
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/task.dart';
import '../services/api_service.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';

final pendingTaskOpenProvider = StateProvider<String?>((ref) => null);

final taskReminderSchedulerProvider = Provider<TaskReminderScheduler>((ref) => TaskReminderScheduler.shared);

class ReminderStatusNotifier extends StateNotifier<ReminderStatus> {
  ReminderStatusNotifier(this._scheduler, {Future<List<Task>> Function()? fetchUpcoming})
      : _fetchUpcoming = fetchUpcoming ?? ApiService().getUpcomingTasks,
        super(ReminderStatus.unsupported);

  final TaskReminderScheduler _scheduler;
  final Future<List<Task>> Function() _fetchUpcoming;

  Future<void> refresh() async {
    final before = state;
    final next = await _scheduler.status();
    if (!mounted) return;
    state = next;
    if (before.active && !before.exactAvailable && next.active && next.exactAvailable) {
      await _reschedule();
    }
  }

  Future<ReminderStatus> enable() async {
    final next = await _scheduler.enable();
    if (!mounted) return next;
    state = next;
    if (next.active) await _reschedule();
    return next;
  }

  Future<void> disable() async {
    final next = await _scheduler.disable();
    if (mounted) state = next;
  }

  Future<void> _reschedule() async {
    try {
      await _scheduler.reschedule(await _fetchUpcoming());
    } catch (e) {
      debugPrint('任务通知重排失败: $e');
    }
  }
}

final reminderStatusProvider = StateNotifierProvider<ReminderStatusNotifier, ReminderStatus>(
  (ref) => ReminderStatusNotifier(ref.watch(taskReminderSchedulerProvider)),
);
```

- [ ] **Step 5: 运行，确认通过**

```bash
cd frontend && flutter test test/reminder_status_test.dart && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test
```

Expected: 8 个用例 PASS；analyze 无 error；全部既有测试 PASS。

- [ ] **Step 6: 提交**

```bash
git add frontend/lib frontend/test/reminder_status_test.dart
git commit -m "提醒：新增提醒状态、开启关闭和状态提供者"
```

---

### Task 4.3: 引导页的「任务提醒」授权卡片

**Files:**
- Modify: `frontend/lib/pages/onboarding/onboarding_page.dart`
- Create: `frontend/test/onboarding_reminder_test.dart`

- [ ] **Step 1: 写失败的测试**

`frontend/test/onboarding_reminder_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/onboarding/onboarding_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/fake_http.dart';
import 'support/reminder_fakes.dart';

void main() {
  late FakeReminderPlatform platform;
  late FakeReminderPermissions permissions;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    platform = FakeReminderPlatform();
    permissions = FakeReminderPermissions()
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.granted;
  });

  Future<void> pumpToPermissionStep(WidgetTester tester, {bool supported = true}) async {
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(initialLocation: '/onboarding', routes: [
      GoRoute(path: '/onboarding', builder: (_, __) => const OnboardingPage()),
      GoRoute(path: '/chat', builder: (_, __) => const Scaffold(body: Text('聊天页占位'))),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => LoggedInAuth()),
        taskReminderSchedulerProvider
            .overrideWithValue(makeScheduler(platform, permissions: permissions, supported: supported)),
      ],
      child: MaterialApp.router(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();
    for (var i = 0; i < 3; i++) {
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
    }
  }

  testWidgets('点「开启任务提醒」并在系统弹窗里允许：按钮变为已开启，开关自动打开', (tester) async {
    await pumpToPermissionStep(tester);
    expect(find.text('开启任务提醒'), findsOneWidget);

    await tester.tap(find.byKey(const Key('enable-reminder')));
    await tester.pumpAndSettle();

    expect(find.text('已开启 ✓'), findsOneWidget);
    expect(await const ReminderPreference().isEnabled(), isTrue);
  });

  testWidgets('在系统弹窗里拒绝：提示未授予，开关保持关闭', (tester) async {
    permissions.requestResult = NotificationAccess.denied;
    await pumpToPermissionStep(tester);

    await tester.tap(find.byKey(const Key('enable-reminder')));
    await tester.pumpAndSettle();

    expect(find.text('未授予通知权限，任务提醒未开启'), findsOneWidget);
    expect(find.text('开启任务提醒'), findsOneWidget);
    expect(await const ReminderPreference().isEnabled(), isFalse);
  });

  testWidgets('跳过授权也能完成引导，开关保持关闭', (tester) async {
    await pumpToPermissionStep(tester);

    await tester.tap(find.text('完成设置'));
    await tester.pumpAndSettle();

    expect(find.text('聊天页占位'), findsOneWidget);
    expect(await const ReminderPreference().isEnabled(), isFalse);
    expect(permissions.requestCalls, 0);
  });

  testWidgets('精确闹钟不可用：卡片上多一句说明和跳转按钮', (tester) async {
    platform.exactAvailable = false;
    await pumpToPermissionStep(tester);

    await tester.tap(find.byKey(const Key('enable-reminder')));
    await tester.pumpAndSettle();

    expect(find.text('精确提醒未开启，通知可能晚几分钟'), findsOneWidget);
    await tester.tap(find.text('去开启精确提醒'));
    await tester.pumpAndSettle();
    expect(permissions.openExactAlarmSettingsCalls, 1);
  });

  testWidgets('不支持的平台（iOS）：不渲染任务提醒卡片', (tester) async {
    await pumpToPermissionStep(tester, supported: false);

    expect(find.text('任务提醒'), findsNothing);
    expect(find.byKey(const Key('enable-reminder')), findsNothing);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd frontend && flutter test test/onboarding_reminder_test.dart
```

Expected: FAIL（找不到 `开启任务提醒`）。

- [ ] **Step 3: 改 `onboarding_page.dart`**

顶部加 import：

```dart
import '../../providers/task_reminder_provider.dart';
import '../../services/task_reminder/reminder_permissions.dart';
```

在 `_OnboardingPageState` 里 `bool _calendarPermissionGranted = false;` 后面加：

```dart
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(reminderStatusProvider.notifier).refresh();
    });
  }
```

在 `_buildCalendarPermStep()` 里，把这两行：

```dart
          const SizedBox(height: 16),
          Text('你可以稍后在"我的"页面重新开启此权限', style: AppText.caption.copyWith(color: c.textWeak)),
```

替换为：

```dart
          const SizedBox(height: 16),
          _buildReminderCard(),
          const SizedBox(height: 16),
          Text('你可以稍后在"我的"页面重新开启此权限', style: AppText.caption.copyWith(color: c.textWeak)),
```

在 `_requestCalendarPermission()` 后面加：

```dart
  Widget _buildReminderCard() {
    final status = ref.watch(reminderStatusProvider);
    if (!status.supported) return const SizedBox.shrink();
    final c = context.colors;
    final on = status.active;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(color: c.primarySoft, borderRadius: AppRadius.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.notifications_active_outlined, color: c.primary, size: 32),
          const SizedBox(height: 12),
          Text('任务提醒', style: AppText.heading.copyWith(color: c.textPrimary)),
          const SizedBox(height: 4),
          Text('任务开始时发一条通知，只显示任务标题', style: AppText.body.copyWith(color: c.textSecondary)),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              key: const Key('enable-reminder'),
              onPressed: on ? null : _enableReminder,
              child: Text(on ? '已开启 ✓' : '开启任务提醒'),
            ),
          ),
          if (on && !status.exactAvailable) ...[
            const SizedBox(height: 12),
            Text('精确提醒未开启，通知可能晚几分钟', style: AppText.caption.copyWith(color: c.textWeak)),
            TextButton(
              onPressed: () => ref.read(taskReminderSchedulerProvider).openExactAlarmSettings(),
              child: const Text('去开启精确提醒'),
            ),
          ],
        ],
      ),
    );
  }

  Future<void> _enableReminder() async {
    final status = await ref.read(reminderStatusProvider.notifier).enable();
    if (!mounted || status.active) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('未授予通知权限，任务提醒未开启')),
    );
  }
```

- [ ] **Step 4: 运行，确认通过**

```bash
cd frontend && flutter test test/onboarding_reminder_test.dart && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test
```

Expected: 5 个用例 PASS；全部既有测试 PASS（`auth_pages_test.dart` 等不进引导页的测试不受影响）。

- [ ] **Step 5: 提交**

```bash
git add frontend/lib/pages/onboarding/onboarding_page.dart frontend/test/onboarding_reminder_test.dart
git commit -m "提醒：引导页增加任务提醒授权卡片"
```

---

### Task 4.4: 「我的」页的「任务提醒」开关和状态提示

**Files:**
- Modify: `frontend/lib/pages/settings/settings_page.dart`
- Create: `frontend/test/settings_reminder_test.dart`

- [ ] **Step 1: 写失败的测试**

`frontend/test/settings_reminder_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';
import 'support/reminder_fakes.dart';

void main() {
  late FakeReminderPlatform platform;
  late FakeReminderPermissions permissions;

  setUp(() {
    platform = FakeReminderPlatform();
    permissions = FakeReminderPermissions();
  });

  Future<void> pumpSettings(
    WidgetTester tester, {
    Map<String, Object> prefs = const {},
    bool supported = true,
  }) async {
    SharedPreferences.setMockInitialValues(prefs);
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(
      initialLocation: '/settings',
      routes: [GoRoute(path: '/settings', builder: (_, __) => const SettingsPage())],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => LoggedInAuth()),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
        taskReminderSchedulerProvider
            .overrideWithValue(makeScheduler(platform, permissions: permissions, supported: supported)),
      ],
      child: MaterialApp.router(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();
  }

  Finder reminderTile() => find.widgetWithText(SwitchListTile, '任务提醒');
  bool reminderOn(WidgetTester tester) => tester.widget<SwitchListTile>(reminderTile()).value;

  testWidgets('打开开关并在系统弹窗里允许：开关打开，设置写进本设备', (tester) async {
    permissions
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.granted;
    await pumpSettings(tester);

    await tester.tap(reminderTile());
    await tester.pumpAndSettle();

    expect(reminderOn(tester), isTrue);
    expect(await const ReminderPreference().isEnabled(), isTrue);
  });

  testWidgets('用户在系统弹窗里拒绝：开关保持关闭并提示', (tester) async {
    permissions
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.denied;
    await pumpSettings(tester);

    await tester.tap(reminderTile());
    await tester.pumpAndSettle();

    expect(reminderOn(tester), isFalse);
    expect(find.text('未授予通知权限，任务提醒未开启'), findsOneWidget);
  });

  testWidgets('已选「不再询问」：不再弹系统窗口，给出说明并能跳转系统设置', (tester) async {
    permissions.access = NotificationAccess.permanentlyDenied;
    await pumpSettings(tester);

    await tester.tap(reminderTile());
    await tester.pumpAndSettle();

    expect(permissions.requestCalls, 0);
    expect(find.text('需要通知权限才能在任务开始时提醒你，请到系统设置里开启'), findsOneWidget);
    expect(reminderOn(tester), isFalse);
    await tester.tap(find.text('去设置'));
    await tester.pumpAndSettle();
    expect(permissions.openNotificationSettingsCalls, 1);
  });

  testWidgets('开关已开但通知权限后来被关：显示「通知权限已关闭」并能跳转', (tester) async {
    permissions.access = NotificationAccess.denied;
    await pumpSettings(tester, prefs: {ReminderPreference.key: true});

    expect(find.text('通知权限已关闭'), findsOneWidget);
    await tester.tap(find.text('去系统设置'));
    await tester.pumpAndSettle();
    expect(permissions.openNotificationSettingsCalls, 1);
  });

  testWidgets('精确闹钟不可用：显示提示和跳转，授予后回到前台提示消失', (tester) async {
    platform.exactAvailable = false;
    await pumpSettings(tester, prefs: {ReminderPreference.key: true});

    expect(find.text('精确提醒未开启，通知可能晚几分钟'), findsOneWidget);
    await tester.tap(find.text('去开启精确提醒'));
    await tester.pumpAndSettle();
    expect(permissions.openExactAlarmSettingsCalls, 1);

    platform.exactAvailable = true;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();

    expect(find.text('精确提醒未开启，通知可能晚几分钟'), findsNothing);
  });

  testWidgets('关闭开关：待发通知全部清除', (tester) async {
    await pumpSettings(tester, prefs: {ReminderPreference.key: true});
    platform.pending[99] = ScheduledReminder(id: 99, title: '开会', at: DateTime(2030), taskId: 'x', exact: true);

    await tester.tap(reminderTile());
    await tester.pumpAndSettle();

    expect(reminderOn(tester), isFalse);
    expect(platform.pending, isEmpty);
  });

  testWidgets('不支持的平台（iOS）：没有任务提醒这一行', (tester) async {
    await pumpSettings(tester, supported: false);

    expect(find.text('任务提醒'), findsNothing);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd frontend && flutter test test/settings_reminder_test.dart
```

Expected: FAIL（找不到「任务提醒」开关）。

- [ ] **Step 3: 改 `settings_page.dart`**

顶部加 import：

```dart
import '../../providers/task_reminder_provider.dart';
import '../../services/task_reminder/reminder_permissions.dart';
```

把 `class _SettingsPageState extends ConsumerState<SettingsPage> {` 改成 `... with WidgetsBindingObserver {`，并把原来的 `initState()` 替换为：

```dart
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Always refresh in background; cached value shows instantly if available.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(billingProvider.notifier).refresh();
      ref.read(reminderStatusProvider.notifier).refresh();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) ref.read(reminderStatusProvider.notifier).refresh();
  }
```

「系统」块里，在「系统日历权限」那个 `_buildNavTile(...)` 后面加一项：

```dart
                  _buildSection(context, '系统', [
                    _buildNavTile(icon: Icons.calendar_month_rounded,
                        title: '系统日历权限', subtitle: '允许写入任务到系统日历',
                        onTap: () => openAppSettings()),
                    _buildReminderTile(context),
                  ]),
```

在 `_buildSwitchTile` 前面加三个方法：

```dart
  Widget _buildReminderTile(BuildContext context) {
    final status = ref.watch(reminderStatusProvider);
    if (!status.supported) return const SizedBox.shrink();
    final c = context.colors;
    final permissionOff = status.enabled && status.access != NotificationAccess.granted;
    final inexact = status.active && !status.exactAvailable;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _buildSwitchTile(
          icon: Icons.notifications_active_outlined,
          title: '任务提醒',
          subtitle: permissionOff ? '通知权限已关闭' : '任务开始时发一条通知',
          value: status.enabled,
          onChanged: _toggleReminder,
        ),
        if (permissionOff)
          Padding(
            padding: const EdgeInsets.only(left: 16, bottom: 8),
            child: TextButton(
              onPressed: () => ref.read(taskReminderSchedulerProvider).openNotificationSettings(),
              child: const Text('去系统设置'),
            ),
          ),
        if (inexact) ...[
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Text('精确提醒未开启，通知可能晚几分钟', style: AppText.caption.copyWith(color: c.textWeak)),
          ),
          Padding(
            padding: const EdgeInsets.only(left: 16, bottom: 8),
            child: TextButton(
              onPressed: () => ref.read(taskReminderSchedulerProvider).openExactAlarmSettings(),
              child: const Text('去开启精确提醒'),
            ),
          ),
        ],
      ],
    );
  }

  Future<void> _toggleReminder(bool on) async {
    final notifier = ref.read(reminderStatusProvider.notifier);
    if (!on) {
      await notifier.disable();
      return;
    }
    final status = await notifier.enable();
    if (!mounted || status.active) return;
    if (status.access == NotificationAccess.permanentlyDenied) {
      await _askOpenNotificationSettings();
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('未授予通知权限，任务提醒未开启')),
      );
    }
  }

  Future<void> _askOpenNotificationSettings() async {
    final open = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('任务提醒'),
        content: const Text('需要通知权限才能在任务开始时提醒你，请到系统设置里开启'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('去设置')),
        ],
      ),
    );
    if (open == true) await ref.read(taskReminderSchedulerProvider).openNotificationSettings();
  }
```

- [ ] **Step 4: 运行，确认通过**

```bash
cd frontend && flutter test test/settings_reminder_test.dart && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test
```

Expected: 7 个用例 PASS；全部既有测试 PASS（`settings_feedback_entry_test.dart`、`habit_dialog_test.dart` 等不覆盖提醒提供者，默认走 `shared`，在 macOS 上是 unsupported，该行不渲染）。

- [ ] **Step 5: 提交**

```bash
git add frontend/lib/pages/settings/settings_page.dart frontend/test/settings_reminder_test.dart
git commit -m "提醒：「我的」页增加任务提醒开关和权限状态提示"
```

---

### Task 4.5: 老用户升级后不弹窗、开关默认关闭

**Files:**
- Modify: `frontend/test/settings_reminder_test.dart`
- Modify: `frontend/test/task_reminder_scheduler_test.dart`

（行为随 4.1 和 4.4 落地，本任务是特性化测试。聊天页不单独起：权限申请只可能来自 `enable()`，而 `enable()` 只被引导页按钮和「我的」页开关调用。）

- [ ] **Step 1: 「我的」页用例，加在 `settings_reminder_test.dart` 的 `main()` 末尾**

```dart
  testWidgets('老用户（从未设置过开关）打开「我的」页：开关为关，不申请任何权限', (tester) async {
    permissions.access = NotificationAccess.denied;
    await pumpSettings(tester);

    expect(reminderOn(tester), isFalse);
    expect(permissions.requestCalls, 0);
  });
```

- [ ] **Step 2: 调度器用例，加在 `task_reminder_scheduler_test.dart` 的 `main()` 末尾**

```dart
  test('老用户（从未设置过开关）：同步只清空待发，不申请权限，也不安排通知', () async {
    SharedPreferences.setMockInitialValues({});
    final permissions = FakeReminderPermissions()..access = NotificationAccess.denied;

    await makeScheduler(platform, permissions: permissions).reschedule([task('a')]);

    expect(permissions.requestCalls, 0);
    expect(platform.pending, isEmpty);
  });
```

- [ ] **Step 3: 运行，确认通过，提交**

```bash
cd frontend && flutter test test/settings_reminder_test.dart test/task_reminder_scheduler_test.dart && flutter test
git add frontend/test
git commit -m "提醒：补测试，老用户升级后默认关闭且不弹窗"
```

Expected: 全部 PASS。

### Task 5.1: Android 14 真机或模拟器：准点性、渠道、图标、精确闹钟（手工）

**Files:** 无代码改动；结果记录在 PR 描述里。若核实出 `USE_EXACT_ALARM` 不会自动授予，改 `AndroidManifest.xml`（见 Task 1.1 Step 6）。

这一步同时完成 tasks.md 1.2（图标不是白色方块）和 2.6（渠道、横幅、提示音）里推迟到真机的验证。

- [ ] **Step 1: 装调试包，连本机后端**

```bash
cd frontend && flutter build apk --debug && adb install -r build/app/outputs/flutter-apk/app-debug.apk
adb reverse tcp:3000 tcp:3000
```

按 `docs/local-development.md` 起本机后端，并让 App 连它（地址的 `--dart-define` 名称见 `frontend/lib/config/app_config.dart`）。本机后端的验证码打在日志里，不会发真实邮件，也不会污染线上数据。

- [ ] **Step 2: 全新安装，走引导页**

卸载旧包重装，注册新账号，走到引导页第 4 步，点「开启任务提醒」，在系统弹窗里点允许。记录两件事：

1. 卡片是否出现「精确提醒未开启，通知可能晚几分钟」。**没有出现** = `USE_EXACT_ALARM` 在 Android 14 上确实安装即授予（理想情况）；**出现了** = 不成立，进入 Step 6。
2. 点完成设置进入聊天页。

- [ ] **Step 3: 造一条 3 分钟后开始的任务**

```bash
adb shell date +%H:%M
```

在聊天里说「今天 <现在+3 分钟的时间> 提醒我测试通知」，等秘书回复结束。然后确认闹钟已排：

```bash
adb shell dumpsys alarm | grep -B1 -A4 com.curryxu.mysecretary | head -30
```

Expected: 能看到一条该包名的 `RTC_WAKEUP` 闹钟，触发时间等于任务开始时刻（精确闹钟下 `flags` 里带 `ALLOW_WHILE_IDLE`，且没有 `windowLength` 的大窗口）。

- [ ] **Step 4: 锁屏等待，记录到点时间**

```bash
adb shell input keyevent KEYCODE_POWER
```

到点后记录通知实际弹出的时刻和任务开始时刻的差。Expected: 精确闹钟可用时差在一分钟以内。同时记录：状态栏小图标是白色铃铛而不是白色方块（完成 1.2）；通知只有任务标题，没有正文（对应规格「通知内容」）。

- [ ] **Step 5: 渠道**

系统设置 → 应用 → 我的秘书 → 通知。Expected: 能看到「任务提醒」类别，开着，重要程度是「紧急」或「高」（有横幅有提示音）。用刚才的通知确认横幅和提示音（完成 2.6）。

- [ ] **Step 6: 如果 Step 2 里出现了精确提醒的提示**

1. 点「去开启精确提醒」，Expected: 跳到系统「闹钟和提醒」页；授予后回到 App，提示消失。
2. 按 Task 1.1 Step 6 的备选改清单：删 `USE_EXACT_ALARM` 行、去掉 `SCHEDULE_EXACT_ALARM` 的 `android:maxSdkVersion`，并把 `design.md` 决策 6 改成「Android 14 起需要用户在系统设置里开启」。重新跑 Step 1 到 Step 4 一遍。

- [ ] **Step 7: 记录**

把下面表格填好贴进 PR 描述：

```
| 项目 | 结果 |
|---|---|
| 设备 / 系统版本 | |
| 引导页是否出现精确提醒提示（USE_EXACT_ALARM 是否生效） | |
| 任务开始时刻 → 通知弹出时刻（锁屏、App 在后台） | |
| 小图标正常（不是白方块） | |
| 渠道「任务提醒」存在，有横幅和提示音 | |
```

---

### Task 5.2: 重启手机后仍然到点弹出（手工）

**Files:** 无代码改动。

- [ ] **Step 1: 造一条 10 分钟后开始的任务**

沿用 Task 5.1 的环境，在聊天里说「今天 <现在+10 分钟的时间> 提醒我测试重启」，等回复结束，用 `dumpsys alarm` 确认闹钟已排。

- [ ] **Step 2: 重启，不打开 App**

```bash
adb reboot
```

重启完成后**不要点开 App**，等到任务开始时刻。Expected: 通知照常弹出。

- [ ] **Step 3: 记录**

结果（弹出 / 没弹出 / 晚了多久）填进 PR 描述。**没弹出**时先检查：`adb shell dumpsys package com.curryxu.mysecretary | grep -i BOOT` 能看到开机接收器；仍不行就回 Task 1.1 对照插件 README 的开机恢复要求。Android 12 及以上若仍没弹出，再试把 `AndroidManifest.xml` 里 `ScheduledNotificationBootReceiver` 的 `android:exported` 改成 `true` 重测（最终评审怀疑过这一点；实现时没改，因为插件 README 要求 `false`，而系统广播本来就能送达非导出的接收器，以真机结果为准）。

---

### Task 5.3: 划掉 App、点通知的三种状态、国产 ROM（手工）

**Files:** 无代码改动；国产 ROM 的限制写进文档（Task 6.2）。

不要用 `adb shell am force-stop` 代替「在最近任务里划掉」：强制停止会按系统规则取消该应用的全部闹钟，这是系统行为，不代表用户划掉的结果。

- [ ] **Step 1: 划掉 App 后到点仍弹出**

造一条 3 分钟后开始的任务，回桌面，在最近任务里把 App 划掉，等到点。Expected: 通知弹出。

- [ ] **Step 2: 点通知的三种状态（对应 tasks.md 2.7）**

对同一批 3 条任务（间隔 2 分钟），分别在 App 在前台、在后台（按 Home）、已被划掉时点通知。Expected: 三种状态都直接进入该任务的详情页（标题是对应任务），返回键回到聊天页。

- [ ] **Step 3: 未登录时点通知（记录落点）**

让会话失效（例如把本机后端的 JWT 密钥改掉并重启后端，再在 App 里随便做一次需要网络的操作，直到被带回登录页），**保持通知待发**，到点点击通知。Expected: 先到登录页，不显示任务内容；登录后记录实际落在哪一页，写进 `frontend/SETUP.md`（Task 6.2）。

- [ ] **Step 4: 国产 ROM**

在至少一台小米、华为、OPPO、vivo 手机上重复 Task 5.1 的 Step 2 到 Step 4 和 Task 5.2。每台记录：机型和系统版本；默认设置下到点是否弹出；划掉之后是否弹出；需要用户手动做哪些系统设置才能弹出（自启动、电池优化设为「无限制」、锁屏通知）。

- [ ] **Step 5: 记录**

```
| 机型 / 系统 | 默认设置下到点弹出 | 划掉后到点弹出 | 重启后到点弹出 | 需要手动设置 |
|---|---|---|---|---|
```

---

### Task 5.4: Android 12 和 13 各过一遍（手工）

**Files:** 无代码改动。

- [ ] **Step 1: 建虚拟机**

Android Studio 的 Device Manager 里新建 API 32（Android 12L）和 API 33（Android 13）的虚拟机，装调试包。

- [ ] **Step 2: Android 13 上**

全新安装，走引导页点「开启任务提醒」。Expected: 弹出系统的通知权限窗口。再造一条 2 分钟后开始的任务，到点弹出。

- [ ] **Step 3: Android 12L 上**

同样操作。Expected: **没有**权限窗口（低于 13 默认可通知），点「开启任务提醒」直接变成「已开启 ✓」；精确闹钟默认可用，卡片上没有「精确提醒未开启」。到点弹出。

- [ ] **Step 4: 记录**

两个系统版本各一行：是否弹权限窗口、是否有精确提醒提示、到点是否准时，填进 PR 描述。

---

### Task 5.5: 200 条以上任务的压力（手工）

**Files:**
- Create（只在本机用，**不提交**）: `frontend/lib/scratch_stress_main.dart`

目的是看系统对单个应用闹钟数量的真实上限（我记得 Android 12 起约 500 个，没有核实）。

- [ ] **Step 1: 写一次性的压测入口**

```dart
import 'package:flutter/material.dart';
import 'package:mysecretary/services/task_reminder/local_notifications_platform.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final platform = LocalNotificationsPlatform();
  await platform.init(onTap: (_) {});
  final base = DateTime.now().add(const Duration(days: 1));
  var ok = 0;
  String? error;
  for (var i = 0; i < 700; i++) {
    try {
      await platform.schedule(
        id: 1000 + i,
        title: '压力测试 $i',
        at: base.add(Duration(minutes: i)),
        taskId: 'stress-$i',
        exact: true,
      );
      ok++;
    } catch (e) {
      error = '$e';
      break;
    }
  }
  final pending = (await platform.pendingIds()).length;
  runApp(MaterialApp(home: Scaffold(body: Center(child: Text('已排 $ok 条，待发 $pending 条，错误：${error ?? '无'}')))));
}
```

- [ ] **Step 2: 在 Android 14 设备上跑**

```bash
cd frontend && flutter run -t lib/scratch_stress_main.dart -d <设备编号>
adb shell dumpsys alarm | grep -c com.curryxu.mysecretary
```

Expected: 屏幕上显示「已排 700 条，待发 700 条，错误：无」，或者在某个数量处报闹钟数量上限的错误。记下**实际能排的最大数量**。

- [ ] **Step 3: 清理现场**

```bash
adb shell pm clear com.curryxu.mysecretary
rm frontend/lib/scratch_stress_main.dart
git status --short
```

Expected: `git status` 里没有 `scratch_stress_main.dart`。

- [ ] **Step 4: 判断**

- 实际上限 ≥ 300：7 天窗口足够（按用户每天最多约 40 条带时间任务估），在 PR 描述里记下数字，把 `design.md` 风险一栏里「约 500 个，未核实」改成实测数字。
- 实际上限 < 300：把 `reminderWindow` 缩短到 `Duration(days: 3)`，同步改 `reminder_rules_test.dart` 里「恰好 7 × 24 小时」那条测试的日期和说明、`specs/notification/task-reminder/spec.md` 里所有 `7 × 24 小时` 和 `7 天`、`proposal.md`、`design.md`，并重新跑 `openspec validate add-task-notifications --strict`。

---

### Task 5.6: 聊天里改任务后，通知跟着变（手工）

**Files:** 无代码改动。

- [ ] **Step 1: 造两条任务**

在聊天里造任务 A（现在+4 分钟）和任务 B（现在+6 分钟），等回复结束。

```bash
adb shell dumpsys alarm | grep -c com.curryxu.mysecretary
```

Expected: 2 条。

- [ ] **Step 2: 说「A 做完了」**

等回复结束后再数一次闹钟。Expected: 1 条，且 A 的时刻到了不弹通知。

- [ ] **Step 3: 说「把 B 推到明天同一时间」**

等回复结束，再看闹钟的触发时间。Expected: B 的触发时间变成明天；今天 B 原来的时刻不弹通知。

- [ ] **Step 4: 记录**

三次的闹钟数量和实际弹出情况填进 PR 描述。

---

### Task 6.1: 更新 `openspec/config.yaml` 的背景描述

**Files:**
- Modify: `openspec/config.yaml`

- [ ] **Step 1: 改那一行**

把

```yaml
    - 服务端每晚（02:00 上海时区）批量排期，用户打开 App 时才把当天日程同步到系统日历；不做任何推送。
```

改成

```yaml
    - 服务端每晚（02:00 上海时区）批量排期；客户端在打开聊天页、每条 AI 回复结束、日历页初始化时，把今天起 30 天内有具体时间的日程同步到系统日历，并在 Android 上为这些任务安排到点的本地通知（不经过服务端）；不做服务端推送。
```

- [ ] **Step 2: 验证并提交**

```bash
git diff openspec/config.yaml
openspec validate add-task-notifications --strict
git add openspec/config.yaml
git commit -m "提醒：更新项目背景里关于同步和推送的描述"
```

Expected: `git diff` 只有这一行的改动；校验通过。

---

### Task 6.2: 更新 README、架构文档和前端配置说明

**Files:**
- Modify: `README.md`
- Modify: `docs/architecture.md`
- Modify: `frontend/SETUP.md`

下面所有「按 Task 5.x 的实测」的内容，用你记录的真实结果替换；没有实测过的不要写。

- [ ] **Step 1: `README.md` 功能列表**

在「日历与系统集成」里这一条后面：

```
- 打开 App 或每次对话结束后，把今天起 30 天内有具体时间的日程写进手机系统日历（先删旧再写新，不会重复）。
```

加一条：

```
- 任务到点通知（仅 Android）：任务开始的那一刻，App 自己给系统发一条通知，只显示任务标题，点开直接看这条任务。需要通知权限；精确闹钟没有开启时通知可能晚几分钟（「我的」页会提示去哪里开）。新用户在引导页开启，老用户升级后默认关闭，在「我的」页打开「任务提醒」。部分国产手机需要在系统里允许 App 自启动、关闭电池优化，否则定时通知可能被系统拦住。
```

把「暂未接入」里这一条：

```
- iOS：工程在仓库里，但支付宝入口提示「暂未开放」，苹果内购只保留了代码，官方只提供 Android 安装包。
```

改成：

```
- iOS：工程在仓库里，但支付宝入口提示「暂未开放」，苹果内购只保留了代码，任务到点通知也只做了 Android，官方只提供 Android 安装包。
```

- [ ] **Step 2: `docs/architecture.md` 第 6 节「前端结构」**

目录树里把 services 那两行：

```
├── services/             api_service（dio、SSE、令牌与 401 刷新）、billing_api、
│                         calendar_service（写系统日历）、alipay_payment、legal_service
```

改成：

```
├── services/             api_service（dio、SSE、令牌与 401 刷新）、billing_api、
│                         calendar_service（写系统日历）、alipay_payment、legal_service、
│                         task_reminder/（到点通知的调度器和插件适配器）
```

在「聊天页是主界面……」那一段后面加一段：

```
任务到点通知完全在客户端完成：每次同步拿到今天起 30 天的任务后，在写系统日历的同时，把最近 7 天里有具体时间、未完成的任务排成本地定时通知（只在 Android，需要用户在「我的」页或引导页开启），后端不参与。每次同步都会先取消待发的旧通知再重排，所以聊天里改了任务通知会跟着变；夜间 02:00 重排之后，要用户下次打开 App 才会刷新。点通知打开该任务的详情页。
```

- [ ] **Step 3: `frontend/SETUP.md` 第 5 节「权限」**

把 Android 那一行的权限列表补上：

```
`INTERNET`、`RECORD_AUDIO`、`READ_CALENDAR`、`WRITE_CALENDAR`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`VIBRATE`、`SCHEDULE_EXACT_ALARM`（只在 Android 12 / 12L 生效）、`USE_EXACT_ALARM`（Android 13 起）。
```

（以 Task 1.1 和 Task 5.1 最终定下的清单为准。）在「### iOS」小节前面加一个小节：

```
### 任务通知（Android）

- 构建：用到本地通知插件，需要打开核心库脱糖（`android/app/build.gradle.kts`）；发布包要保留插件的混淆规则（`android/app/proguard-rules.pro`，如有）。
- 授权：Android 13 起要用户允许通知权限；精确闹钟：<按 Task 5.1 的实测写：Android 14 上是否需要用户去「闹钟和提醒」里手动开>。没有精确闹钟时通知可能晚几分钟，「我的」页会提示。
- 点通知：App 在前台、后台、被划掉时都会打开该任务的详情页；会话已失效时先去登录页，登录后落在 <按 Task 5.3 Step 3 的实测写>。
- 国产手机：<按 Task 5.3 Step 5 的表格写，每个机型一行：默认设置下是否弹出、需要用户手动做的系统设置>。
- 真机验证清单：见 `openspec/changes/archive/` 里本变更的 `tasks.md` 第 5 组。
```

- [ ] **Step 4: 验证并提交**

```bash
grep -n "任务提醒\|到点通知" README.md docs/architecture.md frontend/SETUP.md
git add README.md docs/architecture.md frontend/SETUP.md
git commit -m "提醒：补 README、架构文档和前端配置说明"
```

Expected: 三份文档里都能搜到；且文字与 Task 5 的真机记录一致（尤其是国产手机一栏和 Android 14 精确闹钟那一条）。

---

### Task 6.3: 全量检查，并把 tasks.md 的勾选补上

**Files:**
- Modify: `openspec/changes/add-task-notifications/tasks.md`

- [ ] **Step 1: 全量检查**

```bash
cd frontend && flutter pub get --enforce-lockfile && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test
cd .. && openspec validate add-task-notifications --strict
```

Expected: 四条全部通过；`flutter test` 的用例数 = Task 0 记下的基线 + 本计划新增的（`task_start_time_test` 4、`calendar_service_test` 2、`reminder_rules_test` 7、`task_reminder_scheduler_test` 19、`calendar_sync_reminders_test` 5、`reminder_triggers_test` 3、`auth_logout_reminders_test` 5、`reminder_preference_test` 3、`reminder_status_test` 8、`onboarding_reminder_test` 5、`pending_task_opener_test` 2、`settings_reminder_test` 8）。

- [ ] **Step 2: 把 tasks.md 的勾选补上**

按本计划开头的对照表，把已经完成并验证过的项在 `tasks.md` 里从 `- [ ]` 改成 `- [x]`。有真机验证的项（1.2、2.6、2.7、5.x）只有在 PR 描述里有对应记录时才勾。

- [ ] **Step 3: 提交**

```bash
git add openspec/changes/add-task-notifications/tasks.md
git commit -m "提醒：勾选已完成并验证的任务"
```

---

### Task 6.4: 发布新的 Android 包

**Files:** 无代码改动。

发布走现有流水线：合并到 main 且改了前端路径时，`release-android` 自动构建、签名、发布 release；release 说明由 `deploy/ci/android-release.sh` 从**提交标题**生成。所以「老用户升级后默认关闭」这句话要写在合并后的提交标题里。

- [ ] **Step 1: 推分支、开 PR（需要用户确认后再做）**

PR 的合并提交标题用：

```
提醒：任务到点通知上线（仅 Android；老用户升级后「任务提醒」默认关闭，请在「我的」页打开）
```

PR 描述贴上 Task 5.1 到 5.6 的记录表格。

- [ ] **Step 2: 合并后确认 release 说明里有这句话**

```bash
gh release view --repo CurryXuXiaoGang/mysecretary --json body -q .body | grep '默认关闭'
```

Expected: 输出里能看到这一句。

- [ ] **Step 3: 装发布包，复核一次**

从 release 下载 `mysecretary.apk` 装到一台 Android 14 手机上，按 Task 5.1 的 Step 2 到 Step 4 做一遍：开启、造一条 3 分钟后开始的任务、锁屏等待。

Expected: 准点弹出。**如果调试包能弹、发布包不弹或崩溃**，原因基本就是 R8 混淆去掉了插件需要的类：回 Task 1.1 补 keep 规则，重新发布。

- [ ] **Step 4: 归档**

发布验证通过后，用 `/opsx:archive` 归档本变更（归档会把 `specs/notification/task-reminder/spec.md` 合进主规格）。

---

## Self-Review（计划写完后逐项核对）

**1. 规格覆盖**（`specs/notification/task-reminder/spec.md` 的 12 条要求 → 任务）：

| 规格要求 | 实现 / 验证它的任务 |
|---|---|
| 任务开始时间到点发出系统通知 | 2.1（开始时刻）、2.2（筛选）、2.3（安排）、5.1 |
| 通知只放任务标题，点击打开详情页 | 2.3（只传标题）、2.6（正文为空）、2.7、5.3 |
| 通知调度与日历同步并列，互不依赖 | 3.1、3.2 |
| 每次调度以最新任务列表为准，不重复、不遗留 | 2.3、2.4、3.1（取列表失败）、3.4、5.6 |
| 独立的「任务提醒」渠道 | 2.6、5.1 |
| 设备重启后仍然有效 | 1.1（开机接收器）、5.2 |
| 「任务提醒」开关只管本设备，默认关闭 | 4.1、4.2、4.5 |
| 引导页提供授权入口 | 4.3 |
| 「我的」页开关和权限状态提示 | 4.4 |
| 精确闹钟未授予时降级并提示 | 2.5、4.3、4.4、5.1 |
| 退出登录和注销时清除全部任务通知 | 3.3、3.4 |
| 只在 Android 上提供 | 2.8、4.2、4.3、4.4 |

没有缺口。

**2. 占位符扫描**：全文没有 TBD、TODO、「稍后补」。唯一需要执行时填入的是 Task 6.2 Step 3 里用尖括号标出的三处，它们的数据来自 Task 5 的真机记录，计划写作时不可能已知，任务里已写明数据来源和填写格式。

**3. 类型和命名一致性**：

- `TaskReminderScheduler` 的方法：`reschedule(List<Task>)`、`clearAll()`、`init({onTap})`、`launchTaskId()`、`exactAvailable()`、`openExactAlarmSettings()`、`openNotificationSettings()`、`status()`、`enable()`、`disable()`，在 2.3、2.5、2.7、2.8、4.2 里定义，3.1、3.3、4.2 到 4.5 的调用名称一致。
- `ReminderPlatform` 的七个方法在 2.3 的接口、`FakeReminderPlatform`、2.6 的 `LocalNotificationsPlatform` 里签名一致。
- `ReminderStatus` 的字段 `supported / enabled / access / exactAvailable` 和 `active`，在 4.2 定义，4.3、4.4 的界面用法一致。
- 开关的键 `task_reminder_enabled` 只在 `ReminderPreference.key` 里写一次，测试都引用 `ReminderPreference.key`（4.1 里为了锁定磁盘上的键名，直接写了字符串，是有意的）。
- 界面文案和 Global Constraints 里逐字一致：`任务提醒`、`通知权限已关闭`、`去系统设置`、`去开启精确提醒`、`开启任务提醒`、`已开启 ✓`、`未授予通知权限，任务提醒未开启`。

## 执行方式

计划覆盖 tasks.md 的 29 项加一个开分支的 Task 0，其中 Task 1 到 4 是代码（可以逐个交给子代理），Task 5 是必须有人拿着手机做的真机验证，Task 6 是文档和发布。
