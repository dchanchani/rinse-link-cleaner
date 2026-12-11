import AppKit

/// "Rinse.app/Contents/MacOS/Rinse --self-test" checks the finished app can load everything packed inside it.
/// GitHub runs it on every build of the download.
enum SelfTest {
    static func run() -> Int32 {
        var failures = 0
        func check(_ name: String, _ ok: Bool) {
            print((ok ? "ok    " : "FAIL  ") + name)
            if !ok { failures += 1 }
        }

        do {
            let scrubber = try Scrubber()
            check("cleaning rules load (\(scrubber.siteCount) sites)", scrubber.siteCount > 200)
            check("every rule works in macOS's JavaScript engine", scrubber.brokenRules.isEmpty)
            let spotify = scrubber.scrub("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=a1b2c3d4e5f64a7b")
            check("cleans a Spotify link", spotify?.text == "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT")
            let reddit = scrubber.scrub("https://www.reddit.com/r/mac/s/AbCdEf123")
            check("spots a short share link", reddit?.links.first?.needsExpansion == true)
        } catch {
            check("cleaning rules load: \(error)", false)
        }
        check("menu bar icon", Bundle.main.image(forResource: "MenuBarIcon") != nil)
        check("app icon", Bundle.main.url(forResource: "AppIcon", withExtension: "icns") != nil)
        check("open at login file", LoginItem.contents(for: "/Applications/Rinse.app/Contents/MacOS/Rinse") != nil)

        print(failures == 0 ? "All good." : "\(failures) failed.")
        return failures == 0 ? 0 : 1
    }
}
