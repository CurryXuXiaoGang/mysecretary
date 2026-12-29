import Flutter
import MetricKit

/// 把系统给的崩溃、卡死诊断存成文件，等 Dart（services/crash/native_crash.dart）来取。
/// 这里不解析、不上报。
/// MXMetricManager 在新 SDK 里标了废弃，替代品只支持 iOS 27 起，本工程最低 iOS 15，先用旧接口。
final class CrashDiagnostics: NSObject, MXMetricManagerSubscriber {
    static let shared = CrashDiagnostics()

    private var directory: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("crash_diagnostics", isDirectory: true)
    }

    func start() {
        // 调试版的崩溃不留给发布版去报
        #if !DEBUG
        MXMetricManager.shared.add(self)
        #endif
    }

    func register(_ messenger: FlutterBinaryMessenger) {
        let channel = FlutterMethodChannel(name: "com.example.mysecretary/crash", binaryMessenger: messenger)
        channel.setMethodCallHandler { call, result in
            switch call.method {
            case "collect":
                DispatchQueue.global(qos: .utility).async {
                    let diagnostics = self.readAll()
                    DispatchQueue.main.async { result(["diagnostics": diagnostics]) }
                }
            case "clear":
                // Dart 存好之后才来删，只删它取到的那几个
                let arguments = call.arguments as? [String: Any]
                self.remove(arguments?["files"] as? [String] ?? [])
                result(nil)
            default:
                result(FlutterMethodNotImplemented)
            }
        }
    }

    // 系统在后台线程调用
    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        guard var directory = directory else { return }
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        // 原始诊断不离开设备，也不进系统备份
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? directory.setResourceValues(values)
        for payload in payloads {
            // 文件名开头是诊断时间（毫秒）
            let time = Int64(payload.timeStampEnd.timeIntervalSince1970 * 1000)
            let file = directory.appendingPathComponent("\(time)_\(UUID().uuidString).json")
            try? payload.jsonRepresentation().write(to: file, options: .atomic)
        }
    }

    private func readAll() -> [[String: Any]] {
        guard let directory = directory,
              let files = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
        else { return [] }
        // 只认写好的 .json，不动系统写文件时用的临时文件；读不出的也交出去，好让 Dart 一起删
        return files.filter { $0.pathExtension == "json" }.map { file in
            [
                "file": file.lastPathComponent,
                "timestamp": Int64(file.lastPathComponent.prefix { $0 != "_" }) ?? 0,
                "json": (try? String(contentsOf: file, encoding: .utf8)) ?? "",
            ]
        }
    }

    private func remove(_ files: [String]) {
        guard let directory = directory else { return }
        for file in files {
            try? FileManager.default.removeItem(at: directory.appendingPathComponent(file))
        }
    }
}
