using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;

namespace Rinse.Tests
{
    internal static class Program
    {
        private static int passes, failures;

        private static void Check(string name, object actual, object expected)
        {
            if (Equals(actual, expected)) { passes++; return; }
            failures++;
            Console.WriteLine($"FAIL  {name}\n  expected: {expected}\n  actual:   {actual}");
        }

        private static int Main(string[] args)
        {
            var root = args.Length > 0 ? args[0] : FindRoot();
            string Read(string p) => File.ReadAllText(Path.Combine(root, p));
            var engine = new Engine(Read("core/scrub.js"), Read("core/rules/clearurls.json"), Read("core/rules/extra.json"), Read("core/rules/short-links.json"));

            // 1. Every rule loads in this JavaScript engine.
            Check("all rules load", engine.BrokenRules, "");
            Console.WriteLine($"Loaded rules for {engine.SiteCount} sites.");

            // The cases file, read with a separate copy of the JavaScript engine.
            var cases = (IDictionary<string, object>)new Jint.Engine().SetValue("text", Read("tests/cases.json"))
                .Evaluate("JSON.parse(text)").ToObject();
            IEnumerable<IDictionary<string, object>> List(string key) => ((IEnumerable)cases[key]).Cast<IDictionary<string, object>>();

            // 2. Links that get cleaned. Cleaning twice changes nothing more.
            foreach (var c in List("cleans"))
            {
                var once = engine.Scrub((string)c["in"]).Text;
                Check((string)c["name"], once, (string)c["out"]);
                Check(c["name"] + " (cleaning again changes nothing)", engine.Scrub(once).Text, once);
            }

            // 3. Links that must stay exactly as copied.
            foreach (var c in List("unchanged"))
            {
                var r = engine.Scrub((string)c["in"]);
                Check((string)c["name"], r.Text, (string)c["in"]);
                Check(c["name"] + " (not reported as changed)", r.Changed, false);
            }

            // 4. Short share links: flagged first, then cleaned with whatever the app found.
            foreach (var c in List("shortLinks"))
            {
                var flagged = engine.Scrub((string)c["in"]).Links.Where(l => l.NeedsExpansion).Select(l => l.After).ToList();
                Check(c["name"] + " (flagged for opening)", flagged.Count, 1);
                var found = new Dictionary<string, string>();
                if (c["expandsTo"] is string to && flagged.Count > 0) found[flagged[0]] = to;
                Check((string)c["name"], engine.Scrub((string)c["in"], found).Text, (string)c["out"]);
            }

            // 5. Size limit, and speed with a big but normal clipboard.
            var huge = string.Concat(Enumerable.Repeat("https://youtu.be/dQw4w9WgXcQ?si=abc ", 4000));
            Check("huge clipboard left alone", engine.Scrub(huge).Text, huge);
            var many = string.Concat(Enumerable.Repeat("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc\n", 500));
            var timer = Stopwatch.StartNew();
            var manyOut = engine.Scrub(many).Text;
            timer.Stop();
            Check("500 links cleaned", manyOut, string.Concat(Enumerable.Repeat("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT\n", 500)));
            Check($"500 links in under 3 seconds (took {timer.ElapsedMilliseconds} ms)", timer.ElapsedMilliseconds < 3000, true);

            // 6. What's on the clipboard that Rinse must leave alone.
            int? None(string _) => null;
            const string link = "https://youtu.be/dQw4w9WgXcQ?si=abc";
            Check("plain text is cleaned", ClipboardRules.TextToClean(new[] { "UnicodeText", "Text" }, None, link), link);
            Check("password manager copy is skipped", ClipboardRules.TextToClean(new[] { "UnicodeText", "ExcludeClipboardContentFromMonitorProcessing" }, None, link), null);
            Check("older password manager marker is skipped", ClipboardRules.TextToClean(new[] { "UnicodeText", "Clipboard Viewer Ignore" }, None, link), null);
            Check("copy kept out of clipboard history is skipped", ClipboardRules.TextToClean(new[] { "UnicodeText", "CanIncludeInClipboardHistory" }, _ => 0, link), null);
            Check("copy allowed in clipboard history is cleaned", ClipboardRules.TextToClean(new[] { "UnicodeText", "CanIncludeInClipboardHistory" }, _ => 1, link), link);
            Check("files are skipped", ClipboardRules.TextToClean(new[] { "FileDrop", "UnicodeText" }, None, link), null);
            Check("pictures are skipped", ClipboardRules.TextToClean(new[] { "Bitmap", "UnicodeText" }, None, link), null);
            Check("formatted single link is cleaned", ClipboardRules.TextToClean(new[] { "HTML Format", "UnicodeText" }, None, link), link);
            Check("formatted paragraph is skipped", ClipboardRules.TextToClean(new[] { "HTML Format", "UnicodeText" }, None, "see " + link), null);
            Check("no text is skipped", ClipboardRules.TextToClean(new[] { "UnicodeText" }, None, null), null);
            Check("too much text is skipped", ClipboardRules.TextToClean(new[] { "UnicodeText" }, None, new string('a', 100001)), null);

            Console.WriteLine($"{passes} passed, {failures} failed");
            return failures == 0 ? 0 : 1;
        }

        private static string FindRoot()
        {
            var dir = AppContext.BaseDirectory;
            while (dir != null && !File.Exists(Path.Combine(dir, "tests", "cases.json"))) dir = Path.GetDirectoryName(dir);
            return dir ?? throw new DirectoryNotFoundException("Couldn't find the repository; pass its path.");
        }
    }
}
