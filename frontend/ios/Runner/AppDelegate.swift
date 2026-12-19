import UIKit
import Flutter
import EventKit

@main
@objc class AppDelegate: FlutterAppDelegate {

    override func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        let controller = window?.rootViewController as! FlutterViewController
        setupSpeechChannel(controller)
        setupCalendarChannel(controller)
        GeneratedPluginRegistrant.register(with: self)
        return super.application(application, didFinishLaunchingWithOptions: launchOptions)
    }

    // MARK: - Speech Channel

    // 通道名沿用 speech，现在只剩 getTimezone（登录流程取系统时区）；语音识别已改为经后端转写
    private func setupSpeechChannel(_ controller: FlutterViewController) {
        let channel = FlutterMethodChannel(
            name: "com.example.mysecretary/speech",
            binaryMessenger: controller.binaryMessenger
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

    private func setupCalendarChannel(_ controller: FlutterViewController) {
        let channel = FlutterMethodChannel(
            name: "com.example.mysecretary/calendar",
            binaryMessenger: controller.binaryMessenger
        )
        channel.setMethodCallHandler { call, result in
            switch call.method {
            case "syncEvents":
                let events = call.arguments as? [String: Any]
                let eventList = events?["events"] as? [[String: Any]] ?? []
                let rangeStart = (events?["rangeStart"] as? Int64) ?? 0
                let rangeEnd = (events?["rangeEnd"] as? Int64) ?? 0
                self.syncCalendarEvents(eventList, rangeStart: rangeStart, rangeEnd: rangeEnd, result: result)
            default:
                result(FlutterMethodNotImplemented)
            }
        }
    }

    private func syncCalendarEvents(
        _ events: [[String: Any]],
        rangeStart: Int64,
        rangeEnd: Int64,
        result: @escaping FlutterResult
    ) {
        let store = EKEventStore()
        store.requestAccess(to: .event) { granted, error in
            guard granted else {
                result(FlutterError(code: "PERMISSION_DENIED", message: "日历权限被拒绝", details: nil))
                return
            }
            DispatchQueue.main.async {
                let count = self.doSyncEvents(store: store, events: events, rangeStart: rangeStart, rangeEnd: rangeEnd)
                result(count)
            }
        }
    }

    private func doSyncEvents(store: EKEventStore, events: [[String: Any]], rangeStart: Int64, rangeEnd: Int64) -> Int {
        // 找或创建"我的秘书"日历
        var calendar = store.calendars(for: .event).first(where: { $0.title == "我的秘书" })
        if calendar == nil {
            let newCal = EKCalendar(for: .event, eventStore: store)
            newCal.title = "我的秘书"
            newCal.source = store.defaultCalendarForNewEvents?.source
            try? store.saveCalendar(newCal, commit: true)
            calendar = newCal
        }
        guard let cal = calendar else { return -1 }

        // 删除时间段内旧事件
        let startDate = Date(timeIntervalSince1970: Double(rangeStart) / 1000)
        let endDate = Date(timeIntervalSince1970: Double(rangeEnd) / 1000)
        let predicate = store.predicateForEvents(withStart: startDate, end: endDate, calendars: [cal])
        let existing = store.events(matching: predicate)
        for ev in existing {
            if ev.notes?.contains("[mysecretary:") == true {
                try? store.remove(ev, span: .thisEvent)
            }
        }

        // 写入新事件
        var count = 0
        for event in events {
            guard let title = event["title"] as? String,
                  let startMs = event["startMs"] as? Int64,
                  let endMs = event["endMs"] as? Int64 else { continue }
            let taskId = event["taskId"] as? String ?? ""
            let description = event["description"] as? String ?? ""

            let ev = EKEvent(eventStore: store)
            ev.title = title
            ev.startDate = Date(timeIntervalSince1970: Double(startMs) / 1000)
            ev.endDate = Date(timeIntervalSince1970: Double(endMs) / 1000)
            ev.notes = "\(description)\n[mysecretary:\(taskId)]"
            ev.calendar = cal
            try? store.save(ev, span: .thisEvent)
            count += 1
        }
        try? store.commit()
        return count
    }
}
