import 'dart:async';
import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../config/app_config.dart';
import '../l10n/app_language.dart';
import '../models/task.dart';
import '../models/chat_context.dart';
import '../models/chat_message.dart';
import '../models/plugin.dart';
import '../models/plugin_page.dart';
import '../models/user.dart';
import '../models/credit_balance.dart';
import '../models/credit_package.dart';
import '../models/alipay_order.dart';
import '../models/monthly_review.dart';
import '../models/review_advice.dart';
import '../models/review_categories.dart';
import '../models/order_record.dart';
import 'analytics/usage.dart';
import 'api_error.dart';
import 'billing_api.dart';
import '../models/recipe_draft.dart';
import '../models/recipe_plan_draft.dart';
import '../models/plugin_market.dart';

class RecipeInvalidException implements Exception {
  const RecipeInvalidException(this.issues);
  final List<RecipeIssueInfo> issues;

  @override
  String toString() =>
      'RecipeInvalidException(${issues.map((i) => i.reason).join(', ')})';
}

class ApiService implements BillingApi {
  static final ApiService _instance = ApiService._internal();
  factory ApiService() => _instance;
  ApiService._internal();

  final _storage = const FlutterSecureStorage();
  // 每次换账户令牌（登录、退出、切测试账户、切回）加一；刷新同一账户的令牌不算
  int _accountEpoch = 0;
  int get accountEpoch => _accountEpoch;
  late Dio _dio;
  // 账号和协议接口在登录服务：带 X-Client: app，令牌只走请求体和 JSON
  late Dio _login;
  void Function()? _on402;
  void Function()? _onSessionExpired;
  void Function()? _onTestSessionLost;

  // onSessionExpired：刷新 token 被后端明确拒绝（过期、改密、账号失效）时调用，用来把界面带回登录页
  // onTestSessionLost：已经不在测试账户名单里，记号已经去掉了，用来让界面回到我的账户
  // httpClientAdapter 只给测试用：让测试假装服务端
  void init({
    void Function()? on402,
    void Function()? onSessionExpired,
    void Function()? onTestSessionLost,
    HttpClientAdapter? httpClientAdapter,
  }) {
    _on402 = on402;
    _onSessionExpired = onSessionExpired;
    _onTestSessionLost = onTestSessionLost;
    _dio = Dio(BaseOptions(
      baseUrl: AppConfig.apiBaseUrl,
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 30),
      headers: {'Content-Type': 'application/json', 'ngrok-skip-browser-warning': '1'},
    ));

    _login = Dio(BaseOptions(
      baseUrl: '${AppConfig.loginUrl}/api',
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 30),
      headers: {'Content-Type': 'application/json', 'X-Client': 'app'},
    ));
    _login.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) {
      options.headers['Accept-Language'] = AppLanguage.current;
      return handler.next(options);
    }));

    if (httpClientAdapter != null) {
      _dio.httpClientAdapter = httpClientAdapter;
      _login.httpClientAdapter = httpClientAdapter;
    }

    _dio.interceptors.add(InterceptorsWrapper(
      onRequest: (options, handler) async {
        options.headers['Accept-Language'] = AppLanguage.current;
        options.headers.addAll(Usage.headers);
        final token = options.extra['token'] as String? ?? await _storage.read(key: 'access_token');
        if (token != null) {
          options.headers['Authorization'] = 'Bearer $token';
        }
        if (await isTestMode()) options.headers['X-Test-Account'] = '1';
        // 指定了账户的请求：取令牌的时候账户已经换了就不发
        final epoch = options.extra['accountEpoch'];
        if (epoch != null && epoch != _accountEpoch) {
          return handler.reject(DioException(requestOptions: options, type: DioExceptionType.cancel));
        }
        return handler.next(options);
      },
      onError: (e, handler) async {
        await _readStreamedError(e.response);
        // 重发过的请求仍然 401 就原样抛出，不能一直续期重试
        if (e.response?.statusCode == 401 && e.requestOptions.extra['retried'] != true) {
          final refreshed = await _refreshToken(e.requestOptions);
          if (refreshed) {
            e.requestOptions.extra['retried'] = true;
            try {
              return handler.resolve(await _dio.fetch(e.requestOptions));
            } on DioException catch (again) {
              return handler.next(again);
            }
          }
        }
        // 已经不在测试账户名单里：回到自己的账户
        if (isTestAccountForbidden(e) && await leaveTestMode()) _onTestSessionLost?.call();
        if (e.response?.statusCode == 402) {
          _on402?.call();
        }
        return handler.next(e);
      },
    ));
  }

  // 发聊天消息按流接收，出错时响应体还没读出来；读成 JSON，后面的判断才和普通请求一样。
  // 聊天请求关掉了接收时限，所以这里自己限时：响应体一直不完的话，最多等 10 秒，不会一直卡在正在回复
  Future<void> _readStreamedError(Response<dynamic>? response) async {
    final body = response?.data;
    if (body is! ResponseBody) return;
    try {
      response!.data = jsonDecode(await utf8.decodeStream(body.stream).timeout(const Duration(seconds: 10)));
    } catch (_) {
      response!.data = null;
    }
  }

  /// 续期。cause：因为哪个请求来续的，没续成时在它上面记下是不是登录服务自己出错，好说清楚不是没网
  Future<bool> _refreshToken([RequestOptions? cause]) async {
    final refreshToken = await _storage.read(key: 'refresh_token');
    if (refreshToken == null) return false;
    try {
      final resp = await _login.post('/auth/refresh', data: {'refreshToken': refreshToken});
      await _storage.write(key: 'access_token', value: resp.data['accessToken']);
      // 每次都存返回的刷新令牌，不假定它不变。只在非空时写：写入 null 会把本地旧令牌删掉
      final newRefreshToken = resp.data['refreshToken'];
      if (newRefreshToken is String && newRefreshToken.isNotEmpty) {
        await _storage.write(key: 'refresh_token', value: newRefreshToken);
      }
      return true;
    } on DioException catch (e) {
      // 只有登录服务明确拒绝（401）才算会话失效；断网、超时、5xx 不清 token、也不踢下线
      if (e.response?.statusCode == 401) {
        await clearSession();
        _onSessionExpired?.call();
      }
      cause?.extra['renewalAnswered'] = e.response != null;
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<void> saveTokens(String accessToken, String refreshToken) async {
    _accountEpoch++;
    await _storage.delete(key: _testModeKey); // 换账号登录一定回到本人账户
    await _storage.write(key: 'access_token', value: accessToken);
    await _storage.write(key: 'refresh_token', value: refreshToken);
  }

  // 只清本机
  Future<void> clearSession() async {
    _accountEpoch++;
    await _storage.deleteAll();
  }

  // 让登录服务作废刷新令牌，再清本机；请求失败也照样清
  Future<void> logout() async {
    final refreshToken = await _storage.read(key: 'refresh_token');
    await clearSession();
    if (refreshToken == null) return;
    try {
      await _login.post('/auth/logout', data: {'refreshToken': refreshToken});
    } catch (_) {}
  }

  static const _testModeKey = 'test_mode';

  Future<bool> isTestMode() async => (await _storage.read(key: _testModeKey)) != null;

  // 测试账户用的还是我的令牌，只是记个号让请求带上 X-Test-Account
  Future<void> enterTestMode() async {
    _accountEpoch++;
    await _storage.write(key: _testModeKey, value: '1');
  }

  // 本来就不在测试模式时返回 false
  Future<bool> leaveTestMode() async {
    if (!await isTestMode()) return false;
    _accountEpoch++; // 在改记号之前
    await _storage.delete(key: _testModeKey);
    return true;
  }

  // 语音转写走 WebSocket，不经过 dio 的拦截器，需要自己取令牌、自己刷新
  Future<String?> readAccessToken() => _storage.read(key: 'access_token');

  Future<bool> refreshAccessToken() => _refreshToken();

  Future<bool> hasValidToken() async {
    // 以前版本另存过「我的」令牌：那时候当前令牌可能是测试账户的，整套丢掉重新登录
    if (await _storage.read(key: 'owner_refresh_token') != null) await clearSession();
    final token = await _storage.read(key: 'access_token');
    return token != null;
  }

  /// 取资料失败以后，本机的登录还算数吗。登录服务说失效的，续期时已经清掉了；续上了服务端还是不认的，要重新登录
  Future<bool> stillSignedIn(Object error) async {
    final refused = error is DioException &&
        error.response?.statusCode == 401 &&
        error.requestOptions.extra['retried'] == true;
    if (refused) return false;
    try {
      return await _storage.read(key: 'refresh_token') != null;
    } catch (_) {
      return false; // 手机里存的读不出来，只能重新登录
    }
  }

  // ---- Auth ----

  // purpose: 'register' | 'reset_password'；返回多少秒后才能再次发送
  Future<int> sendEmailCode(String email, String purpose) async {
    final resp = await _login.post('/auth/email/send-code', data: {'email': email, 'purpose': purpose});
    return (resp.data as Map<String, dynamic>)['resendAfterSeconds'] as int? ?? 60;
  }

  Future<Map<String, dynamic>> register(
      String email, String code, String password, String nickname, String termsVersion) async {
    final resp = await _login.post('/auth/register', data: {
      'email': email,
      'code': code,
      'password': password,
      'nickname': nickname,
      'termsVersion': termsVersion,
    });
    return resp.data as Map<String, dynamic>;
  }

  // code 是两步验证码，只在服务端要过之后带
  Future<Map<String, dynamic>> login(String email, String password, {String? code}) async {
    final resp = await _login.post('/auth/login', data: {'email': email, 'password': password, if (code != null) 'code': code});
    return resp.data as Map<String, dynamic>;
  }

  Future<void> resetPassword(String email, String code, String newPassword) async {
    await _login.post('/auth/password/reset', data: {'email': email, 'code': code, 'newPassword': newPassword});
  }

  // ---- Users ----

  Future<AppUser> getMe() async {
    final resp = await _dio.get('/users/me');
    return AppUser.fromJson(resp.data as Map<String, dynamic>);
  }

  // 返回服务端保存后的资料；accountEpoch 给定时，账户换过就不发
  Future<Map<String, dynamic>?> updateSettings(Map<String, dynamic> settings, {int? accountEpoch}) async {
    final resp = await _dio.patch('/users/me/settings',
        data: settings, options: Options(extra: {if (accountEpoch != null) 'accountEpoch': accountEpoch}));
    final data = resp.data;
    return data is Map ? data['user'] as Map<String, dynamic>? : null;
  }

  // 助手记住的习惯文字（没有就是空字符串）
  Future<String> getHabit() async {
    final resp = await _dio.get('/users/me/habit');
    return (resp.data as Map<String, dynamic>)['habit'] as String? ?? '';
  }

  Future<void> clearHabit() async {
    await _dio.delete('/users/me/habit');
  }

  // 账号在登录服务里，用刷新令牌认证。返回 false 表示登录已经失效、账号还在，要重新登录后再试
  Future<bool> deleteAccount() async {
    try {
      await _login.post('/auth/account/delete',
          data: {'refreshToken': await _storage.read(key: 'refresh_token')});
      return true;
    } on DioException catch (e) {
      if (e.response?.statusCode == 401) return false;
      rethrow;
    }
  }

  // 名单内的用户：让服务端准备好测试账户，返回它的资料
  Future<Map<String, dynamic>> switchToTestAccount() async {
    final resp = await _dio.post('/test-account/switch');
    return resp.data as Map<String, dynamic>;
  }

  Future<void> resetTestAccount() async {
    await _dio.post('/test-account/reset');
  }

  // 意见反馈：服务端先存库，再由后台任务同步成 GitHub Issue，所以这里成功只代表「已收到」
  Future<void> submitFeedback({
    required String content,
    required String category,
    String? platform,
    String? appVersion,
  }) async {
    await _dio.post('/feedback', data: {
      'content': content,
      'category': category,
      if (platform != null) 'platform': platform,
      if (appVersion != null) 'appVersion': appVersion,
    });
  }

  // ---- Tasks ----

  Future<List<Task>> getTodayTasks() async {
    final resp = await _dio.get('/tasks/today');
    final data = resp.data as Map<String, dynamic>;
    final tasks = data['tasks'] as List<dynamic>;
    return tasks.map((t) => Task.fromJson(t as Map<String, dynamic>)).toList();
  }

  Future<List<Task>> getUpcomingTasks() async {
    final resp = await _dio.get('/tasks/upcoming');
    final data = resp.data as Map<String, dynamic>;
    final tasks = data['tasks'] as List<dynamic>;
    return tasks.map((t) => Task.fromJson(t as Map<String, dynamic>)).toList();
  }

  Future<List<Task>> getTasksByDate(String date) async {
    final resp = await _dio.get('/tasks', queryParameters: {'date': date});
    final data = resp.data as Map<String, dynamic>;
    final tasks = data['tasks'] as List<dynamic>;
    return tasks.map((t) => Task.fromJson(t as Map<String, dynamic>)).toList();
  }

  Future<Map<String, int>> getCalendarMarks(String month) async {
    final resp = await _dio.get('/tasks/calendar-marks', queryParameters: {'month': month});
    final data = resp.data as Map<String, dynamic>;
    final marks = data['marks'] as Map<String, dynamic>;
    return marks.map((k, v) => MapEntry(k, v as int));
  }

  /// 一期的复盘。都不给是当月，只给 [view] 是那种视图的当前这一期，按服务端记的用户时区算
  /// [focus] 是点进来的那个目标：排在 20 个以外也要列出来
  Future<PeriodReview> getReview({ReviewView? view, String? period, String? focus}) async {
    final resp = await _dio.get('/tasks/review', queryParameters: {
      if (view != null) 'view': view.name,
      if (period != null) 'period': period,
      if (focus != null) 'focus': focus,
    });
    return PeriodReview.fromJson(resp.data as Map<String, dynamic>);
  }

  /// 存着的那份建议；这一期还没写过返回空
  Future<ReviewAdvice?> getReviewAdvice(String period) async {
    final resp = await _dio.get('/review-advice', queryParameters: {'period': period});
    final advice = (resp.data as Map<String, dynamic>)['advice'] as Map<String, dynamic>?;
    return advice == null ? null : ReviewAdvice.fromJson(advice);
  }

  /// 让秘书写（或重写）这一期的建议，写成了才扣点。[seen] 是页面上现在显示的那份什么时候写的，没有就不给：
  /// 服务端存着更晚写的，说明写好了用户还没看到（没等写完就离开、断了网），会直接给那一份，不再写、不再扣点
  Future<ReviewAdvice> writeReviewAdvice(String period, {DateTime? seen}) async {
    final resp = await _dio.post(
      '/review-advice',
      data: {'period': period, if (seen != null) 'seen': seen.toUtc().toIso8601String()},
      // 服务端调模型最多就要 25 秒，照平常的 30 秒等，可能报没网、其实已经写好扣了点
      options: Options(receiveTimeout: const Duration(seconds: 45)),
    );
    return ReviewAdvice.fromJson((resp.data as Map<String, dynamic>)['advice'] as Map<String, dynamic>);
  }

  /// 这一期打勾的事花在哪
  Future<CategoryView> getReviewCategories(String period) async {
    final resp = await _dio.get('/review-categories', queryParameters: {'period': period});
    return CategoryView.fromJson(resp.data as Map<String, dynamic>);
  }

  /// 让 AI 归一批，返回归完这批的样子；归成了才扣点
  Future<CategoryView> classifyReviewCategories(String period) async {
    final resp = await _dio.post(
      '/review-categories/classify',
      data: {'period': period},
      // 服务端调模型最多就要 45 秒，照平常的 30 秒等，可能报没网、其实已经归好扣了点
      options: Options(receiveTimeout: const Duration(seconds: 60)),
    );
    return CategoryView.fromJson(resp.data as Map<String, dynamic>);
  }

  /// 改一件事的大类和小类，同名的事一起改
  Future<void> setReviewLabel(String taskId, String major, String? sub) async {
    await _dio.put('/review-categories/label', data: {'taskId': taskId, 'major': major, 'sub': sub});
  }

  /// AI 猜的目标，认可或否掉
  Future<void> answerReviewGoal(List<String> taskIds, String goalId, bool accept) async {
    await _dio.post('/review-categories/goal', data: {'taskIds': taskIds, 'goalId': goalId, 'accept': accept});
  }

  /// 记目标的结果：1 未完成、2 达成、4 没做到。[note] 不给是保留原来的原因，给空的是清掉
  Future<void> setGoalOutcome(String taskId, int status, {String? note}) async {
    await _dio.patch('/tasks/$taskId/outcome', data: {'status': status, if (note != null) 'note': note});
  }

  /// 把日级任务归到一个目标，空是不归
  Future<void> setTaskGoals(String taskId, {required List<String> add, required List<String> remove}) async {
    await _dio.patch('/tasks/$taskId/goals', data: {'add': add, 'remove': remove});
  }

  Future<Map<String, dynamic>> getTaskDetail(String taskId) async {
    final resp = await _dio.get('/tasks/$taskId');
    return resp.data as Map<String, dynamic>;
  }

  // 勾选/取消勾选日级任务，只改完成状态；completed 是目标状态，不是切换
  Future<Task> setTaskCompletion(String taskId, bool completed) async {
    final resp = await _dio.patch('/tasks/$taskId/completion', data: {'completed': completed});
    return Task.fromJson(resp.data as Map<String, dynamic>);
  }

  // ---- Plugins ----

  /// 获取当前用户可见的插件目录（带已安装标记）
  Future<List<PluginSummary>> getPlugins() async {
    final resp = await _dio.get('/plugins');
    return (resp.data as List<dynamic>)
        .map((e) => PluginSummary.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// 获取插件详情
  Future<PluginDetail> getPlugin(String id) async {
    final resp = await _dio.get('/plugins/$id');
    return PluginDetail.fromJson(resp.data as Map<String, dynamic>);
  }

  /// 安装插件
  Future<void> installPlugin(String id) async {
    await _dio.post('/plugins/$id/installation');
  }

  /// 卸载插件
  Future<void> uninstallPlugin(String id) async {
    await _dio.delete('/plugins/$id/installation');
  }

  /// 获取插件页面说明书，name 缺省为首页
  Future<PluginPageSpec> getPluginPage(String id, {String name = 'home'}) async {
    final resp = await _dio.get('/plugins/$id/page', queryParameters: {'name': name});
    return PluginPageSpec.fromJson(resp.data as Map<String, dynamic>);
  }

  /// 执行插件动作，返回新页面和可选提示
  Future<PluginActionResult> runPluginAction(
    String id,
    String action, {
    Map<String, dynamic>? payload,
    String? text,
  }) async {
    final resp = await _dio.post('/plugins/$id/actions', data: {
      'action': action,
      if (payload != null) 'payload': payload,
      if (text != null) 'text': text,
    });
    return PluginActionResult.fromJson(resp.data as Map<String, dynamic>);
  }

  /// 获取当天已安装插件的每日卡片
  Future<List<PluginCardRecord>> getPluginDailyCards() async {
    final resp = await _dio.get('/plugins/daily-cards');
    return (resp.data as List<dynamic>)
        .map((e) => PluginCardRecord.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// 发起插件账号连接授权，返回飞书授权地址
  Future<String> startPluginConnection(String id) async {
    final resp = await _dio.post('/plugins/$id/connection/start');
    return (resp.data as Map<String, dynamic>)['authorizeUrl'] as String;
  }

  /// 用自己取来的密钥连接插件账号；密钥只放在请求体里。账户换过就不发，免得存进别人的账户
  Future<void> connectPluginKey(String id, String key, {required int accountEpoch}) async {
    await _dio.post('/plugins/$id/connection/key',
        data: {'key': key}, options: Options(extra: {'accountEpoch': accountEpoch}));
  }

  /// 在自己的飞书里建应用来连接：开始，或接着上次的
  Future<PluginAppFlow> startAppConnection(String id, {required int accountEpoch}) async {
    final resp = await _dio.post('/plugins/$id/connection/app', options: Options(extra: {'accountEpoch': accountEpoch}));
    return PluginAppFlow.fromJson((resp.data as Map<String, dynamic>)['flow'] as Map<String, dynamic>)!;
  }

  /// 查这次连接走到哪了；没有进行中的返回 null
  Future<PluginAppFlow?> checkAppConnection(String id, {required int accountEpoch}) async {
    final resp = await _dio.post('/plugins/$id/connection/app/check',
        options: Options(extra: {'accountEpoch': accountEpoch}));
    return PluginAppFlow.fromJson((resp.data as Map<String, dynamic>)['flow'] as Map<String, dynamic>?);
  }

  /// 断开插件账号连接（幂等）
  Future<void> disconnectPlugin(String id) async {
    await _dio.delete('/plugins/$id/connection');
  }

  /// 新建插件要的信息：能不能建、各类用途和例子、颜色、上限
  Future<BuilderInfo> getPluginBuilder() async {
    final resp = await _dio.get('/plugins/builder');
    return BuilderInfo.fromJson(resp.data as Map<String, dynamic>);
  }

  // ---- Plugin market ----

  /// 市场列表（含能否审核、待审核数、反映问题数）
  Future<MarketResponse> getMarket() async {
    final resp = await _dio.get('/plugins/market');
    return MarketResponse.fromJson(resp.data as Map<String, dynamic>);
  }

  /// 作者自己的插件在市场上的状态
  Future<MyMarketStatus> getMyMarketStatus(String pluginId) async {
    final resp = await _dio.get('/plugins/market/mine/$pluginId');
    return MyMarketStatus.fromJson(resp.data as Map<String, dynamic>);
  }

  /// 提交/更新市场上架申请
  Future<void> submitToMarket(String pluginId, {required String authorName}) async {
    await _dio.put('/plugins/market/mine/$pluginId/submission', data: {'authorName': authorName});
  }

  /// 撤回上架申请
  Future<void> withdrawFromMarket(String pluginId) async {
    await _dio.delete('/plugins/market/mine/$pluginId/submission');
  }

  /// 作者主动下架
  Future<void> unlistFromMarket(String pluginId) async {
    await _dio.delete('/plugins/market/mine/$pluginId/listing');
  }

  /// 反映市场插件问题（1–200 字）
  Future<void> reportMarketPlugin(String id, {required String text}) async {
    await _dio.post('/plugins/market/$id/report', data: {'text': text});
  }

  /// 插件包不合格的 400 换成逐条的原因，其他错误原样
  Object _recipeError(DioException e) {
    final data = e.response?.data;
    final issues = e.response?.statusCode == 400 && data is Map ? data['issues'] : null;
    if (issues is! List) return e;
    return RecipeInvalidException(
      issues.map((i) => RecipeIssueInfo.fromJson(i as Map<String, dynamic>)).toList(),
    );
  }

  /// 建好以后的样子，按用户会遇到的场合排（不调模型、不扣点、不写库）
  Future<List<RecipeScene>> previewScenes(Map<String, dynamic> draft) async {
    try {
      final resp = await _dio.post('/plugins/mine/preview', data: draft);
      return RecipeScene.listFromJson((resp.data as Map<String, dynamic>)['scenes'] as List<dynamic>);
    } on DioException catch (e) {
      throw _recipeError(e);
    }
  }

  /// 按要求试写一次，约扣 1 点；daily 是每天现写的（没有材料）
  Future<String> tryRecipe({required bool daily, required String prompt, String material = '', String? language}) async {
    final resp = await _dio.post('/plugins/mine/try', data: {
      'mode': daily ? 'daily' : 'write',
      'prompt': prompt,
      if (!daily) 'material': material,
      if (language != null) 'language': language,
    });
    return (resp.data as Map<String, dynamic>)['text'] as String;
  }

  /// 让 AI 按一段话起草练习计划，写好才扣点，约 1 点。[cancelToken] 断开以后服务端就停下，不扣点
  Future<({String name, PlanDraft plan})> draftPlan(String wish, String language, CancelToken cancelToken) async {
    final resp = await _dio.post(
      '/plugins/mine/plan-draft',
      data: {'wish': wish, 'language': language},
      cancelToken: cancelToken,
      // 服务端最多写 50 秒，照平常的 30 秒等，可能报没网、其实已经写好扣了点
      options: Options(receiveTimeout: const Duration(seconds: 60)),
    );
    final data = resp.data as Map<String, dynamic>;
    return (name: data['name'] as String, plan: PlanDraft.fromJson(data));
  }

  /// 外部服务插件：列出对方的功能
  Future<List<({String name, String description, bool readOnly, bool canMark})>> listRemoteTools(Map<String, dynamic> connect) async {
    final resp = await _dio.post('/plugins/remote/tools', data: connect, options: Options(receiveTimeout: const Duration(seconds: 45)));
    return [
      for (final t in (resp.data as Map<String, dynamic>)['tools'] as List<dynamic>)
        (name: (t as Map<String, dynamic>)['name'] as String, description: t['description'] as String, readOnly: t['readOnly'] == true, canMark: t['canMark'] == true),
    ];
  }

  /// 试一次，返回结果卡片
  Future<PluginChatCard> tryRemotePlugin(Map<String, dynamic> body) async {
    final resp = await _dio.post('/plugins/remote/try', data: body, options: Options(receiveTimeout: const Duration(seconds: 60)));
    return PluginChatCard.fromJson((resp.data as Map<String, dynamic>)['card'] as Map<String, dynamic>);
  }

  Future<String> createRemotePlugin(Map<String, dynamic> body) async {
    final resp = await _dio.post('/plugins/remote', data: body, options: Options(receiveTimeout: const Duration(seconds: 45)));
    return (resp.data as Map<String, dynamic>)['id'] as String;
  }

  /// 新建自建插件（同时自动装上）
  Future<String> createRecipe(Map<String, dynamic> draft) async {
    try {
      final resp = await _dio.post('/plugins/mine', data: draft);
      return (resp.data as Map<String, dynamic>)['id'] as String;
    } on DioException catch (e) {
      throw _recipeError(e);
    }
  }

  /// 获取自建插件包（编辑时用）
  Future<({Map<String, dynamic> package, bool needsFix, bool hasRecords})> getRecipe(
      String id) async {
    final resp = await _dio.get('/plugins/mine/$id');
    final data = resp.data as Map<String, dynamic>;
    return (
      package:    data['package']    as Map<String, dynamic>,
      needsFix:   data['needsFix']   as bool? ?? false,
      hasRecords: data['hasRecords'] as bool? ?? false,
    );
  }

  /// 更新自建插件包
  Future<void> updateRecipe(String id, Map<String, dynamic> draft) async {
    try {
      await _dio.put('/plugins/mine/$id', data: draft);
    } on DioException catch (e) {
      throw _recipeError(e);
    }
  }

  /// 删除自建插件（同时删除该插件的全部记录）
  Future<void> deleteRecipe(String id) async {
    await _dio.delete('/plugins/mine/$id');
  }

  // 直接删除一条日级任务。服务端说「任务已经不存在」也算成功（目标已经达到），其他错误原样抛出
  Future<void> deleteTask(String taskId) async {
    try {
      await _dio.delete('/tasks/$taskId');
    } on DioException catch (e) {
      if (isTaskNotFound(e)) return;
      rethrow;
    }
  }

  // ---- Chat ----

  Future<List<ChatMessage>> getChatHistory({String? beforeId, int limit = 20}) async {
    final params = <String, dynamic>{'limit': limit};
    if (beforeId != null) params['before_id'] = beforeId;
    final resp = await _dio.get('/chat/messages', queryParameters: params);
    final data = resp.data as List<dynamic>;
    return data.map((m) => ChatMessage.fromJson(m as Map<String, dynamic>)).toList();
  }

  // entry：在哪里说的，chat、calendar_inline、task_inline、review_inline、plugin_ask，只用于使用统计
  Stream<Map<String, dynamic>> sendMessage(String content,
      {int inputType = 1, ChatContext? context, String entry = 'chat'}) async* {
    // 服务端每 2 秒有一次心跳。一连 30 秒什么都没收到，是连接断了却没人说（切走太久、换了网络）：当成断了，不一直转圈。
    // 数的是自己醒着的次数，不看钟：切到后台时计时停着，回来不会一下子算超时
    final gone = CancelToken();
    var silent = 0;
    late Timer watch;
    void wait() => watch = Timer(const Duration(seconds: 5), () => ++silent < 6 ? wait() : gone.cancel());
    wait();
    try {
      final response = await _dio.post<ResponseBody>(
        '/chat/messages',
        cancelToken: gone,
        data: {
          'content': content,
          'inputType': inputType,
          'entry': entry,
          if (context != null) 'context': context.toJson(),
        },
        options: Options(
          headers: {'Accept': 'text/event-stream'},
          responseType: ResponseType.stream,
          // 不用它的限时：切到后台超过时限再回来，计时器会先到点，正在收的回复就断了。见上面的 silent
          receiveTimeout: Duration.zero,
          extra: {'accountEpoch': _accountEpoch},
        ),
      );

      String buffer = '';
      // 一个字可能被切在前后两段里，要连着解码
      await for (final text in utf8.decoder.bind(response.data!.stream)) {
        silent = 0;
        buffer += text;
        while (buffer.contains('\n\n')) {
          final idx = buffer.indexOf('\n\n');
          final line = buffer.substring(0, idx).trim();
          buffer = buffer.substring(idx + 2);
          if (line.startsWith('data: ')) {
            try {
              final data = jsonDecode(line.substring(6)) as Map<String, dynamic>;
              if (data['type'] == 'done' || data['type'] == 'error') watch.cancel(); // 有结果了，不用再数
              yield data;
            } catch (_) {}
          }
        }
      }
    } on DioException catch (e) {
      if (e.response?.statusCode == 402) {
        yield {'type': 'error', 'code': 'insufficient_credits'};
        return;
      }
      rethrow;
    } finally {
      watch.cancel();
    }
  }

  // ---- 使用统计 ----

  /// 发一批使用记录，返回状态码。用给定的令牌：不续期，也不会因为令牌失效把用户带回登录页
  Future<int?> sendUsage(String body, String token) async {
    final resp = await _dio.post<void>('/events', data: body,
        options: Options(validateStatus: (_) => true, extra: {'token': token}));
    return resp.statusCode;
  }

  // ---- Calendar Sync ----

  Future<void> reportCalendarSyncAck(String syncDate, int taskCount, int status) async {
    await _dio.post('/calendar-sync/ack', data: {
      'syncDate': syncDate,
      'taskCount': taskCount,
      'status': status,
    });
  }

  // ---- Billing ----

  @override
  Future<CreditBalance> getBalance() async {
    final resp = await _dio.get('/billing/quota');
    return CreditBalance.fromJson(resp.data as Map<String, dynamic>);
  }

  @override
  Future<List<CreditPackage>> getPackages() async {
    final resp = await _dio.get('/billing/packages');
    return (resp.data as List).map((e) => CreditPackage.fromJson(e as Map<String, dynamic>)).toList();
  }

  @override
  Future<AlipayOrder> createAlipayOrder({required String packageCode}) async {
    final resp = await _dio.post('/billing/alipay/orders', data: {'packageCode': packageCode});
    return AlipayOrder.fromJson(resp.data as Map<String, dynamic>);
  }

  @override
  Future<AlipayOrderStatus> getAlipayOrder(String orderId) async {
    final resp = await _dio.get('/billing/alipay/orders/$orderId');
    return AlipayOrderStatus.fromJson(resp.data as Map<String, dynamic>);
  }

  @override
  Future<List<OrderRecord>> getOrders() async {
    final resp = await _dio.get('/billing/orders');
    final orders = (resp.data as Map<String, dynamic>)['orders'] as List;
    return orders.map((e) => OrderRecord.fromJson(e as Map<String, dynamic>)).toList();
  }

  @override
  Future<RefundResult> refundOrder(String orderId) async {
    final resp = await _dio.post('/billing/orders/$orderId/refund');
    return RefundResult.fromJson(resp.data as Map<String, dynamic>);
  }

  Future<Map<String, dynamic>> verifyIap(String receiptData, String productId) async {
    final resp = await _dio.post('/billing/iap/verify', data: {
      'receiptData': receiptData,
      'productId': productId,
    });
    return resp.data as Map<String, dynamic>;
  }

  // ---- Legal ----

  Future<Map<String, dynamic>> legalGet(String path) async {
    final resp = await _login.get(path);
    return resp.data as Map<String, dynamic>;
  }

  Future<void> legalAgree(String version) async {
    // 这个接口认访问令牌；过期了先续期再试一次
    Future<void> send() async => _login.post('/legal/agree',
        data: {'version': version},
        options: Options(headers: {'Authorization': 'Bearer ${await readAccessToken()}'}));
    try {
      await send();
    } on DioException catch (e) {
      if (e.response?.statusCode != 401 || !await _refreshToken()) rethrow;
      await send();
    }
  }
}
