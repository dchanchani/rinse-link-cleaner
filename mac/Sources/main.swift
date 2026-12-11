import AppKit

// "--self-test" checks the finished app and quits (see SelfTest.swift).
if CommandLine.arguments.contains("--self-test") {
    exit(SelfTest.run())
}

// A menu bar app: no Dock icon, no windows.
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
