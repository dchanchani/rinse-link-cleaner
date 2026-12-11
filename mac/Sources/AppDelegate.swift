import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let pasteboard = NSPasteboard.general
    private let defaults = UserDefaults.standard
    private let expander = LinkExpander()
    private var scrubber: Scrubber?
    private var statusItem: NSStatusItem!
    private var timer: Timer?
    private var lastSeenChangeCount = 0

    // The last clean, for the menu and for Undo.
    private var lastOriginal: String?

    private let onItem = NSMenuItem(title: "Clean copied links", action: #selector(AppDelegate.toggleOn), keyEquivalent: "")
    private let expandItem = NSMenuItem(title: "Expand short share links", action: #selector(AppDelegate.toggleExpand), keyEquivalent: "")
    private let lastHeaderItem = NSMenuItem(title: "Nothing cleaned yet", action: nil, keyEquivalent: "")
    private let lastBeforeItem = NSMenuItem(title: "", action: nil, keyEquivalent: "")
    private let lastAfterItem = NSMenuItem(title: "", action: nil, keyEquivalent: "")
    private let undoItem = NSMenuItem(title: "Undo last clean", action: #selector(AppDelegate.undoLastClean), keyEquivalent: "")
    private let updatesItem = NSMenuItem(title: "Check for updates…", action: #selector(AppDelegate.openReleases), keyEquivalent: "")
    private let loginItem = NSMenuItem(title: "Open at login", action: #selector(AppDelegate.toggleLogin), keyEquivalent: "")

    /// Where new versions are posted. The app only opens it in your browser; it never checks by itself.
    private static let releasesPage = URL(string: "https://github.com/dchanchani/rinse-link-cleaner/releases")!

    private var isOn: Bool {
        get { defaults.bool(forKey: "cleanLinks") }
        set { defaults.set(newValue, forKey: "cleanLinks") }
    }

    private var expandsShortLinks: Bool {
        get { defaults.bool(forKey: "expandShortLinks") }
        set { defaults.set(newValue, forKey: "expandShortLinks") }
    }

    // MARK: - Start up

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Only one copy at a time (e.g. opened from Applications while already running at login).
        if let id = Bundle.main.bundleIdentifier,
           NSRunningApplication.runningApplications(withBundleIdentifier: id).count > 1 {
            NSApp.terminate(nil)
            return
        }

        defaults.register(defaults: ["cleanLinks": true, "expandShortLinks": true])
        setUpMenu()

        do {
            scrubber = try Scrubber()
        } catch {
            NSLog("Rinse couldn't load its cleaning rules: \(error)")
            lastHeaderItem.title = "Couldn't load the cleaning rules. Reinstall to fix."
        }

        // Leave whatever was copied before the app started alone.
        lastSeenChangeCount = pasteboard.changeCount
        timer = Timer.scheduledTimer(timeInterval: 0.3, target: self, selector: #selector(AppDelegate.checkClipboard),
                                     userInfo: nil, repeats: true)

        setUpLogin()
    }

    /// Opens at login from the first run on, like install-mac.sh sets up. Later runs keep it pointing
    /// at the right place if Rinse was moved.
    private func setUpLogin() {
        if LoginItem.isTemporaryCopy {
            loginItem.action = nil // greyed out
            refreshMenu()
            askToMoveToApplications()
            return
        }
        let firstRun = !defaults.bool(forKey: "loginSetUp")
        defaults.set(true, forKey: "loginSetUp")
        if firstRun || LoginItem.isOn {
            do { try LoginItem.set(true) } catch { NSLog("Rinse couldn't set itself to open at login: \(error)") }
        }
        refreshMenu()
    }

    private func askToMoveToApplications() {
        let alert = NSAlert()
        alert.messageText = "Move Rinse to your Applications folder"
        alert.informativeText = "macOS is running Rinse from a temporary copy, so it can't open when you log in. "
            + "Quit Rinse, drag it into Applications, then open it from there."
        alert.addButton(withTitle: "Quit Rinse")
        alert.addButton(withTitle: "Not Now")
        NSApp.activate(ignoringOtherApps: true)
        if alert.runModal() == .alertFirstButtonReturn { NSApp.terminate(nil) }
    }

    private func setUpMenu() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let menu = NSMenu()
        for item in [onItem, expandItem, undoItem, updatesItem, loginItem] { item.target = self }
        menu.addItem(onItem)
        menu.addItem(expandItem)
        menu.addItem(.separator())
        menu.addItem(lastHeaderItem)
        menu.addItem(lastBeforeItem)
        menu.addItem(lastAfterItem)
        menu.addItem(undoItem)
        menu.addItem(.separator())
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        menu.addItem(NSMenuItem(title: "Rinse \(version)", action: nil, keyEquivalent: ""))
        menu.addItem(loginItem)
        menu.addItem(updatesItem)
        menu.addItem(NSMenuItem(title: "Quit Rinse", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        statusItem.menu = menu
        refreshMenu()
        showIcon()
    }

    // MARK: - Watching the clipboard

    @objc private func checkClipboard() {
        let count = pasteboard.changeCount
        guard count != lastSeenChangeCount else { return }
        lastSeenChangeCount = count
        guard isOn, let scrubber = scrubber, let text = readCopiedText(),
              let result = scrubber.scrub(text) else { return }

        if result.changed {
            write(result.text, original: text, links: result.links)
        }

        let shortLinks = Array(Set(result.links.filter { $0.needsExpansion }.map { $0.after }))
        if expandsShortLinks && !shortLinks.isEmpty {
            let expected = pasteboard.changeCount
            expander.expand(shortLinks) { [weak self] found in
                guard let self = self, let scrubber = self.scrubber else { return }
                // Something else was copied while we were waiting: leave it alone.
                guard self.pasteboard.changeCount == expected, !found.isEmpty,
                      let expandedResult = scrubber.scrub(text, expanded: found),
                      expandedResult.text != self.pasteboard.string(forType: .string) else { return }
                self.write(expandedResult.text, original: text, links: expandedResult.links)
            }
        }
    }

    /// The copied text, or nil when the clipboard holds something this app shouldn't touch.
    private func readCopiedText() -> String? {
        guard let types = pasteboard.types else { return nil }
        let ids = Set(types.map { $0.rawValue })

        // Apps mark passwords and other private or temporary copies this way (nspasteboard.org).
        let privateMarkers = ["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType",
                              "org.nspasteboard.AutoGeneratedType"]
        if privateMarkers.contains(where: { ids.contains($0) }) { return nil }

        // Files and images are left alone.
        let otherContent = ["public.file-url", "public.png", "public.tiff", "public.jpeg", "public.heic",
                            "com.compuserve.gif", "com.adobe.pdf"]
        if otherContent.contains(where: { ids.contains($0) }) { return nil }

        let text = pasteboard.string(forType: .string) ?? pasteboard.string(forType: .URL)
        guard let copied = text, copied.utf16.count <= 100_000 else { return nil }

        // Formatted text is only touched when it's a single link, so no formatting is ever lost.
        let richText = ["public.rtf", "public.html", "public.rtfd", "com.apple.flat-rtfd", "com.apple.webarchive"]
        if richText.contains(where: { ids.contains($0) }) {
            let trimmed = copied.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty || trimmed.contains(where: { $0.isWhitespace }) { return nil }
        }
        return copied
    }

    private func write(_ text: String, original: String, links: [Scrubber.Link]) {
        pasteboard.clearContents()
        pasteboard.setString(text, forType: .string)
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.lowercased().hasPrefix("http") && !trimmed.contains(where: { $0.isWhitespace }) {
            pasteboard.setString(trimmed, forType: .URL)
        }
        lastSeenChangeCount = pasteboard.changeCount

        lastOriginal = original
        let changed = links.filter { $0.before != $0.after }
        let first = changed.first
        lastHeaderItem.title = changed.count > 1 ? "Last cleaned (\(changed.count) links):" : "Last cleaned:"
        lastBeforeItem.title = "Before: " + shorten(first?.before ?? original)
        lastAfterItem.title = "After:  " + shorten(first?.after ?? text)
        refreshMenu()
        flashIcon()
    }

    // MARK: - Menu actions

    @objc private func toggleOn() {
        isOn.toggle()
        lastSeenChangeCount = pasteboard.changeCount // don't clean what's already copied when switching on
        refreshMenu()
        showIcon()
    }

    @objc private func toggleExpand() {
        expandsShortLinks.toggle()
        refreshMenu()
    }

    @objc private func undoLastClean() {
        guard let original = lastOriginal else { return }
        pasteboard.clearContents()
        pasteboard.setString(original, forType: .string)
        lastSeenChangeCount = pasteboard.changeCount // put back as-is, don't clean it again
        lastOriginal = nil
        lastHeaderItem.title = "Put the original link back"
        lastBeforeItem.title = ""
        lastAfterItem.title = ""
        refreshMenu()
    }

    @objc private func toggleLogin() {
        do { try LoginItem.set(!LoginItem.isOn) } catch { NSLog("Rinse couldn't change open at login: \(error)") }
        refreshMenu()
    }

    @objc private func openReleases() {
        NSWorkspace.shared.open(AppDelegate.releasesPage)
    }

    private func refreshMenu() {
        onItem.state = isOn ? .on : .off
        expandItem.state = expandsShortLinks ? .on : .off
        loginItem.state = LoginItem.isOn ? .on : .off
        undoItem.isHidden = lastOriginal == nil
        lastBeforeItem.isHidden = lastBeforeItem.title.isEmpty
        lastAfterItem.isHidden = lastAfterItem.title.isEmpty
    }

    // MARK: - Icon

    /// Rinse's own menu bar icon (a link with a water drop), drawn by icons/build-icons.js.
    /// If it's missing, Apple's plain link symbol stands in.
    private static let menuBarIcon: NSImage? = {
        guard let image = Bundle.main.image(forResource: "MenuBarIcon") else {
            return NSImage(systemSymbolName: "link", accessibilityDescription: "Rinse")
        }
        image.size = NSSize(width: 18, height: 18)
        image.accessibilityDescription = "Rinse"
        return image
    }()

    private func showIcon(cleaned: Bool = false) {
        let image = cleaned ? NSImage(systemSymbolName: "checkmark.circle", accessibilityDescription: "Rinse: link cleaned") : AppDelegate.menuBarIcon
        image?.isTemplate = true // black or white to match the menu bar
        statusItem.button?.image = image
        statusItem.button?.appearsDisabled = !isOn
    }

    /// A brief checkmark in the menu bar so you know a link was cleaned.
    private func flashIcon() {
        showIcon(cleaned: true)
        NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(AppDelegate.resetIcon), object: nil)
        perform(#selector(AppDelegate.resetIcon), with: nil, afterDelay: 1.2)
    }

    @objc private func resetIcon() {
        showIcon()
    }

    private func shorten(_ link: String) -> String {
        var text = link.replacingOccurrences(of: "https://", with: "").replacingOccurrences(of: "http://", with: "")
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let limit = 60
        guard text.count > limit else { return text }
        return String(text.prefix(limit / 2 - 1)) + "…" + String(text.suffix(limit / 2))
    }
}
