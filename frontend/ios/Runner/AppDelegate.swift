import UIKit
import Flutter
import EventKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {

    override func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        CrashDiagnostics.shared.start()
        // 前台时也要显示任务通知、点击通知要回到插件，都靠这个代理
        UNUserNotificationCenter.current().delegate = self as? UNUserNotificationCenterDelegate
        return super.application(application, didFinishLaunchingWithOptions: launchOptions)
    }

    // UIScene 生命周期下启动时取不到 rootViewController，插件和通道都在引擎初始化完成后注册
    func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
        GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
        let messenger = engineBridge.applicationRegistrar.messenger()
        setupSpeechChannel(messenger)
        setupCalendarChannel(messenger)
        CrashDiagnostics.shared.register(messenger)
    }

    // MARK: - Speech Channel

    // 通道名沿用 speech，现在只剩 getTimezone（登录流程取系统时区）；语音识别已改为经后端转写
    private func setupSpeechChannel(_ messenger: FlutterBinaryMessenger) {
        let channel = FlutterMethodChannel(
            name: "com.example.mysecretary/speech",
            binaryMessenger: messenger
        )
        channel.setMethodCallHandler { call, result in
            switch call.method {
            case "getTimezone":
                result(TimeZone.current.identifier)
            default:
                result(FlutterMethodNotImplemented)
            }
        }
    }

    // MARK: - Calendar Channel

    private func setupCalendarChannel(_ messenger: FlutterBinaryMessenger) {
        let channel = FlutterMethodChannel(
            name: "com.example.mysecretary/calendar",
            binaryMessenger: messenger
        )
        channel.setMethodCallHandler { call, result in
            switch call.method {
            case "syncEvents":
                let events = call.arguments as? [String: Any]
                let eventList = events?["events"] as? [[String: Any]] ?? []
                let rangeStart = (events?["rangeStart"] as? Int64) ?? 0
                let rangeEnd = (events?["rangeEnd"] as? Int64) ?? 0
                let ask = (events?["ask"] as? Bool) ?? true
                self.syncCalendarEvents(eventList, rangeStart: rangeStart, rangeEnd: rangeEnd, ask: ask, result: result)
            default:
                result(FlutterMethodNotImplemented)
            }
        }
    }

    private static let calendarTitle = "我的秘书"
    private static let eventMarker = "[mysecretary:"
    // 读写系统日历放到后台：在主线程上做，写完之前页面滑不动。串行，两次同步一个做完再做下一个
    private let calendarQueue = DispatchQueue(label: "com.curryxu.mysecretary.calendar", qos: .utility)

    private func syncCalendarEvents(
        _ events: [[String: Any]],
        rangeStart: Int64,
        rangeEnd: Int64,
        ask: Bool,
        result: @escaping FlutterResult
    ) {
        // 每次同步新建事件存储：授权前读过数据的存储，授权后要 reset 才能读到数据
        let store = EKEventStore()
        ensureFullAccess(store, ask: ask) { granted in
            guard granted else {
                result(FlutterError(code: "PERMISSION_DENIED", message: "日历权限被拒绝", details: nil))
                return
            }
            self.calendarQueue.async {
                let count = self.doSyncEvents(store: store, events: events, rangeStart: rangeStart, rangeEnd: rangeEnd)
                DispatchQueue.main.async { result(count) }
            }
        }
    }

    // 同步要读取并删除本 App 写过的旧事件，所以必须是完整访问；只有「仅添加」时再申请一次。
    // ask 为假（从后台切回来的同步）：不弹，没给就算没给
    private func ensureFullAccess(_ store: EKEventStore, ask: Bool, completion: @escaping (Bool) -> Void) {
        let status = EKEventStore.authorizationStatus(for: .event)
        if #available(iOS 17.0, *) {
            switch status {
            case .fullAccess:
                completion(true)
            case .denied, .restricted:
                completion(false)
            default:
                guard ask else { return completion(false) }
                store.requestFullAccessToEvents { granted, _ in completion(granted) }
            }
        } else {
            switch status {
            case .authorized:
                completion(true)
            case .denied, .restricted:
                completion(false)
            default:
                guard ask else { return completion(false) }
                store.requestAccess(to: .event) { granted, _ in completion(granted) }
            }
        }
    }

    // 先找已有的专属日历；没有就依次在默认日历所在账户、本地账户下创建，都失败返回 nil
    private func findOrCreateCalendar(_ store: EKEventStore) -> EKCalendar? {
        if let existing = store.calendars(for: .event).first(where: { $0.title == AppDelegate.calendarTitle }) {
            return existing
        }
        var sources: [EKSource] = []
        if let defaultSource = store.defaultCalendarForNewEvents?.source {
            sources.append(defaultSource)
        }
        if let local = store.sources.first(where: { $0.sourceType == .local }),
           !sources.contains(where: { $0.sourceIdentifier == local.sourceIdentifier }) {
            sources.append(local)
        }
        for source in sources {
            let calendar = EKCalendar(for: .event, eventStore: store)
            calendar.title = AppDelegate.calendarTitle
            calendar.source = source
            do {
                try store.saveCalendar(calendar, commit: true)
                return calendar
            } catch {
                continue
            }
        }
        return nil
    }

    // 比对和写入用的同一组字段；时间按整秒
    private func fingerprint(_ title: String, _ start: Date, _ end: Date, _ notes: String, _ timezone: String) -> String {
        [title, String(Int(start.timeIntervalSince1970)), String(Int(end.timeIntervalSince1970)), notes, timezone].joined(separator: "\u{1F}")
    }

    // 返回日历里现在应有的事件数（写入失败的不计）；专属日历建不出来或提交失败返回 -1（Dart 侧把负数当失败）
    private func doSyncEvents(store: EKEventStore, events: [[String: Any]], rangeStart: Int64, rangeEnd: Int64) -> Int {
        guard let cal = findOrCreateCalendar(store) else { return -1 }
        let timezone = TimeZone.current

        let wanted: [(title: String, start: Date, end: Date, notes: String)] = events.compactMap { event in
            guard let title = event["title"] as? String,
                  let startMs = event["startMs"] as? Int64,
                  let endMs = event["endMs"] as? Int64 else { return nil }
            let taskId = event["taskId"] as? String ?? ""
            let description = event["description"] as? String ?? ""
            return (title, Date(timeIntervalSince1970: Double(startMs) / 1000), Date(timeIntervalSince1970: Double(endMs) / 1000),
                    "\(description)\n\(AppDelegate.eventMarker)\(taskId)]")
        }

        // 时间段内本 App 写过的：只看专属日历里带标记的事件
        let startDate = Date(timeIntervalSince1970: Double(rangeStart) / 1000)
        let endDate = Date(timeIntervalSince1970: Double(rangeEnd) / 1000)
        let predicate = store.predicateForEvents(withStart: startDate, end: endDate, calendars: [cal])
        let old = store.events(matching: predicate).filter { $0.notes?.contains(AppDelegate.eventMarker) == true }
        // 和要写的一样就不动
        let existing = old.map { fingerprint($0.title, $0.startDate, $0.endDate, $0.notes ?? "", $0.timeZone?.identifier ?? "") }.sorted()
        let next = wanted.map { fingerprint($0.title, $0.start, $0.end, $0.notes, timezone.identifier) }.sorted()
        if existing == next { return wanted.count }

        for ev in old {
            try? store.remove(ev, span: .thisEvent, commit: false)
        }
        var count = 0
        for event in wanted {
            let ev = EKEvent(eventStore: store)
            ev.title = event.title
            ev.timeZone = timezone
            ev.startDate = event.start
            ev.endDate = event.end
            ev.notes = event.notes
            ev.calendar = cal
            do {
                try store.save(ev, span: .thisEvent, commit: false)
                count += 1
            } catch {
                continue
            }
        }
        do {
            try store.commit()
        } catch {
            store.reset()
            return -1
        }
        return count
    }
}
