import Foundation

// Runs every case in tests/cases.json through the Mac app's own engine bridge (Scrubber.swift,
// macOS's built-in JavaScript engine), so the Mac app is checked exactly as it runs.
// Usage: engine-check <path to the repository>

struct Case: Decodable {
    let name: String
    let input: String
    let out: String?
    let expandsTo: String?

    enum CodingKeys: String, CodingKey {
        case name, out, expandsTo
        case input = "in"
    }
}

struct Cases: Decodable {
    let cleans: [Case]
    let unchanged: [Case]
    let shortLinks: [Case]
}

let root = URL(fileURLWithPath: CommandLine.arguments.count > 1
    ? CommandLine.arguments[1]
    : FileManager.default.currentDirectoryPath)

let scrubber: Scrubber
do {
    scrubber = try Scrubber(resources: root.appendingPathComponent("core"))
} catch {
    print("FAIL  the engine didn't load: \(error)")
    exit(1)
}

let data = try! Data(contentsOf: root.appendingPathComponent("tests/cases.json"))
let cases = try! JSONDecoder().decode(Cases.self, from: data)

var passes = 0
var failures = 0
func check(_ name: String, _ actual: String?, _ expected: String) {
    if actual == expected {
        passes += 1
    } else {
        failures += 1
        print("FAIL  \(name)\n  expected: \(expected)\n  actual:   \(actual ?? "nothing")")
    }
}

check("every rule loads in macOS's JavaScript engine", scrubber.brokenRules.joined(separator: ", "), "")

for c in cases.cleans {
    check(c.name, scrubber.scrub(c.input)?.text, c.out ?? "")
}
for c in cases.unchanged {
    check(c.name, scrubber.scrub(c.input)?.text, c.input)
}
for c in cases.shortLinks {
    let flagged = scrubber.scrub(c.input)?.links.filter { $0.needsExpansion }.map { $0.after } ?? []
    check(c.name + " (flagged for opening)", String(flagged.count), "1")
    var found: [String: String] = [:]
    if let destination = c.expandsTo, let short = flagged.first { found[short] = destination }
    check(c.name, scrubber.scrub(c.input, expanded: found)?.text, c.out ?? "")
}

print("\(passes) passed, \(failures) failed")
exit(failures == 0 ? 0 : 1)
