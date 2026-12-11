import Foundation

/// Opening Rinse at login. Uses the same file install-mac.sh writes (~/Library/LaunchAgents/local.rinse.plist),
/// so both ways of installing share one setting. If Rinse ever crashes, macOS restarts it; if you quit it, it stays quit.
enum LoginItem {
    private static var label: String { Bundle.main.bundleIdentifier ?? "local.rinse" }

    private static var file: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents", isDirectory: true)
            .appendingPathComponent(label + ".plist")
    }

    static var isOn: Bool { FileManager.default.fileExists(atPath: file.path) }

    /// An app opened straight from Downloads runs from a temporary copy macOS makes, which can't open at login.
    static var isTemporaryCopy: Bool { Bundle.main.bundlePath.contains("/AppTranslocation/") }

    /// What goes in the file, to start the copy of Rinse at `executable`.
    static func contents(for executable: String) -> Data? {
        let agent: [String: Any] = [
            "Label": label,
            "ProgramArguments": [executable],
            "RunAtLoad": true,
            "KeepAlive": ["SuccessfulExit": false],
            "ProcessType": "Interactive",
            "LimitLoadToSessionType": "Aqua",
        ]
        return try? PropertyListSerialization.data(fromPropertyList: agent, format: .xml, options: 0)
    }

    /// Turns it on, for this copy of Rinse, or off.
    static func set(_ on: Bool) throws {
        guard on else {
            if isOn { try FileManager.default.removeItem(at: file) }
            return
        }
        guard let executable = Bundle.main.executablePath, let data = contents(for: executable) else { return }
        // Already set up for this copy: leave the file alone, so macOS doesn't announce it again.
        if let existing = try? Data(contentsOf: file),
           let agent = try? PropertyListSerialization.propertyList(from: existing, format: nil) as? [String: Any],
           (agent["ProgramArguments"] as? [String])?.first == executable {
            return
        }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: file, options: .atomic)
    }
}
