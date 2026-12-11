import Foundation
import JavaScriptCore

/// Runs the shared cleaning engine (core/scrub.js) inside macOS's built-in JavaScript engine.
final class Scrubber {
    struct Link: Decodable {
        let before: String
        let after: String
        let needsExpansion: Bool
    }

    struct Result: Decodable {
        let text: String
        let changed: Bool
        let links: [Link]
    }

    enum LoadError: Error {
        case missingFile(String)
        case engineFailed(String)
    }

    private let context: JSContext
    private let engine: JSValue

    /// `resources` is the folder holding scrub.js and rules/ (the app's own Resources folder by default).
    init(resources: URL? = Bundle.main.resourceURL) throws {
        guard let resources = resources else { throw LoadError.missingFile("Resources") }
        func read(_ name: String) throws -> String {
            guard let text = try? String(contentsOf: resources.appendingPathComponent(name), encoding: .utf8) else {
                throw LoadError.missingFile(name)
            }
            return text
        }
        let code = try read("scrub.js")
        let clearUrls = try read("rules/clearurls.json")
        let extra = try read("rules/extra.json")
        let shortLinks = try read("rules/short-links.json")

        guard let context = JSContext() else { throw LoadError.engineFailed("no JavaScript engine") }
        var lastError: String?
        context.exceptionHandler = { _, exception in
            lastError = exception?.toString()
        }
        context.evaluateScript(code)
        let create = context.objectForKeyedSubscript("Rinse")?.objectForKeyedSubscript("create")
        guard let engine = create?.call(withArguments: [clearUrls, extra, shortLinks]),
              lastError == nil, !engine.isUndefined else {
            throw LoadError.engineFailed(lastError ?? "the cleaning engine didn't start")
        }
        self.context = context
        self.engine = engine
    }

    /// How many sites the rules cover.
    var siteCount: Int { Int(engine.objectForKeyedSubscript("siteCount")?.toInt32() ?? 0) }

    /// Rules this JavaScript engine couldn't load (should be none).
    var brokenRules: [String] {
        guard let list = engine.objectForKeyedSubscript("brokenRules")?.toArray() else { return [] }
        return list.compactMap { $0 as? String }
    }

    /// Cleans every link in `text`. `expanded` maps short share links to where they led.
    func scrub(_ text: String, expanded: [String: String]? = nil) -> Result? {
        var expandedJSON = ""
        if let expanded = expanded,
           let data = try? JSONSerialization.data(withJSONObject: expanded),
           let json = String(data: data, encoding: .utf8) {
            expandedJSON = json
        }
        guard let json = engine.invokeMethod("scrubTextJSON", withArguments: [text, expandedJSON])?.toString(),
              let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(Result.self, from: data)
    }
}

/// Opens short share links (like reddit.com/r/x/s/AbC123) to find the real address.
/// No cookies and no cache, so nothing ties the visit to you except your IP address.
final class LinkExpander {
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 12
        return URLSession(configuration: config)
    }()

    private let userAgent =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"

    private final class Found {
        private let lock = NSLock()
        private var map: [String: String] = [:]
        func set(_ key: String, _ value: String) { lock.lock(); map[key] = value; lock.unlock() }
        func all() -> [String: String] { lock.lock(); defer { lock.unlock() }; return map }
    }

    /// Calls `completion` on the main thread with [short link: final address] for the ones that opened.
    func expand(_ links: [String], completion: @escaping ([String: String]) -> Void) {
        let group = DispatchGroup()
        let found = Found()
        for link in links {
            guard let url = URL(string: link) else { continue }
            var request = URLRequest(url: url)
            request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
            request.setValue("text/html,application/xhtml+xml", forHTTPHeaderField: "Accept")
            group.enter()
            session.dataTask(with: request) { _, response, _ in
                if let address = response?.url?.absoluteString { found.set(link, address) }
                group.leave()
            }.resume()
        }
        group.notify(queue: .main) { completion(found.all()) }
    }
}
