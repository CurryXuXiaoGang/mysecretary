import UIKit
import Flutter
import Speech
import AVFoundation
import EventKit

@main
@objc class AppDelegate: FlutterAppDelegate {

    private var speechRecognizer: SFSpeechRecognizer?
    private var audioEngine: AVAudioEngine?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var speechResult: FlutterResult?
    private var silenceTimer: Timer?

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

    private func setupSpeechChannel(_ controller: FlutterViewController) {
        let channel = FlutterMethodChannel(
            name: "com.example.mysecretary/speech",
            binaryMessenger: controller.binaryMessenger
        )
        channel.setMethodCallHandler { [weak self] call, result in
            switch call.method {
            case "startSpeech":
                let args = call.arguments as? [String: Any]
                let locale = (args?["locale"] as? String) ?? "zh-CN"
                self?.startSpeechRecognition(locale: locale, result: result)
            case "stopSpeech":
                // 只结束音频输入，让识别任务自然完成并返回结果
                self?.recognitionRequest?.endAudio()
                result(nil)
            case "getTimezone":
                result(TimeZone.current.identifier)
            default:
                result(FlutterMethodNotImplemented)
            }
        }
    }

    private func startSpeechRecognition(locale: String, result: @escaping FlutterResult) {
        // 已有任务先取消
        stopSpeechRecognition()
        speechResult = result

        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            DispatchQueue.main.async {
                guard status == .authorized else {
                    result(FlutterError(code: "PERMISSION_DENIED", message: "语音识别权限被拒绝", details: nil))
                    self?.speechResult = nil
                    return
                }
                self?.doStartRecognition(locale: locale)
            }
        }
    }

    private func doStartRecognition(locale: String) {
        speechRecognizer = SFSpeechRecognizer(locale: Locale(identifier: locale))
        guard let recognizer = speechRecognizer, recognizer.isAvailable else {
            speechResult?(FlutterError(code: "UNAVAILABLE", message: "语音识别不可用", details: nil))
            speechResult = nil
            return
        }

        let audioSession = AVAudioSession.sharedInstance()
        do {
            try audioSession.setCategory(.record, mode: .measurement, options: .duckOthers)
            try audioSession.setActive(true, options: .notifyOthersOnDeactivation)
        } catch {
            speechResult?(FlutterError(code: "AUDIO_ERROR", message: error.localizedDescription, details: nil))
            speechResult = nil
            return
        }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = false  // 只返回最终结果
        request.taskHint = .dictation
        recognitionRequest = request

        let engine = AVAudioEngine()
        audioEngine = engine
        let inputNode = engine.inputNode
        let format = inputNode.outputFormat(forBus: 0)

        inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            request.append(buffer)
        }

        recognitionTask = recognizer.recognitionTask(with: request) { [weak self] res, error in
            guard let self = self else { return }
            if let res = res, res.isFinal {
                let text = res.bestTranscription.formattedString
                self.deliverResult(text)
            } else if let error = error {
                // 1110 = no speech detected，正常超时
                let nsError = error as NSError
                if nsError.code == 1110 {
                    self.deliverResult("")
                } else {
                    self.deliverResult("")
                }
            }
        }

        engine.prepare()
        do {
            try engine.start()
        } catch {
            speechResult?(FlutterError(code: "ENGINE_ERROR", message: error.localizedDescription, details: nil))
            speechResult = nil
            stopSpeechRecognition()
            return
        }

        // 静音超时：8 秒没说完自动结束
        silenceTimer = Timer.scheduledTimer(withTimeInterval: 8.0, repeats: false) { [weak self] _ in
            self?.recognitionRequest?.endAudio()
        }
    }

    private func deliverResult(_ text: String) {
        silenceTimer?.invalidate()
        silenceTimer = nil
        stopSpeechRecognition()
        let result = speechResult
        speechResult = nil
        result?(text)
    }

    private func stopSpeechRecognition() {
        silenceTimer?.invalidate()
        silenceTimer = nil
        audioEngine?.stop()
        audioEngine?.inputNode.removeTap(onBus: 0)
        audioEngine = nil
        recognitionRequest?.endAudio()
        recognitionRequest = nil
        recognitionTask?.cancel()
        recognitionTask = nil
        // 识别结束后切回播放模式，让 TTS 能正常发声
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
        try? session.setActive(true, options: .notifyOthersOnDeactivation)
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
