using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using Jint;

namespace Rinse
{
    /// <summary>
    /// Runs the shared cleaning engine (core/scrub.js) with Jint, a small JavaScript engine that's
    /// built into Rinse.exe. Same code and rules as every other version.
    /// </summary>
    public sealed class Engine
    {
        public sealed class Link
        {
            public string Before;
            public string After;
            public bool NeedsExpansion;
        }

        public sealed class Result
        {
            public string Text;
            public bool Changed;
            public List<Link> Links = new List<Link>();
        }

        private readonly Jint.Engine js;

        /// <param name="code">core/scrub.js</param>
        /// <param name="clearUrls">core/rules/clearurls.json</param>
        /// <param name="extra">core/rules/extra.json</param>
        /// <param name="shortLinks">core/rules/short-links.json</param>
        public Engine(string code, string clearUrls, string extra, string shortLinks)
        {
            js = new Jint.Engine(options => options
                .RegexTimeoutInterval(TimeSpan.FromSeconds(1))   // a bad pattern can't freeze Rinse
                .TimeoutInterval(TimeSpan.FromSeconds(10)));
            js.Execute(code);
            js.SetValue("clearUrls", clearUrls);
            js.SetValue("extra", extra);
            js.SetValue("shortLinks", shortLinks);
            js.Execute(
                "var engine = Rinse.create(clearUrls, extra, shortLinks);" +
                "function scrub(text, expandedJSON) { return engine.scrubText(text, expandedJSON ? JSON.parse(expandedJSON) : null); }");
            SiteCount = (int)js.Evaluate("engine.siteCount").AsNumber();
            BrokenRules = js.Evaluate("engine.brokenRules.join(', ')").AsString();
        }

        /// <summary>How many sites the rules cover.</summary>
        public int SiteCount { get; }

        /// <summary>Rules this JavaScript engine couldn't load (should be empty).</summary>
        public string BrokenRules { get; }

        /// <summary>Cleans every link in text. expanded maps short share links to where they led.</summary>
        public Result Scrub(string text, IDictionary<string, string> expanded = null)
        {
            var value = js.Invoke("scrub", text, expanded == null ? "" : ToJson(expanded)).ToObject();
            var fields = (IDictionary<string, object>)value;
            var result = new Result { Text = (string)fields["text"], Changed = (bool)fields["changed"] };
            foreach (var item in (IEnumerable)fields["links"])
            {
                var link = (IDictionary<string, object>)item;
                result.Links.Add(new Link
                {
                    Before = (string)link["before"],
                    After = (string)link["after"],
                    NeedsExpansion = (bool)link["needsExpansion"],
                });
            }
            return result;
        }

        private static string ToJson(IDictionary<string, string> map)
        {
            var json = new StringBuilder("{");
            foreach (var pair in map)
            {
                if (json.Length > 1) json.Append(',');
                AppendString(json, pair.Key);
                json.Append(':');
                AppendString(json, pair.Value);
            }
            return json.Append('}').ToString();
        }

        private static void AppendString(StringBuilder json, string text)
        {
            json.Append('"');
            foreach (var c in text)
            {
                if (c == '"' || c == '\\') json.Append('\\').Append(c);
                else if (c < 0x20 || c == '\u2028' || c == '\u2029') json.Append("\\u").Append(((int)c).ToString("x4"));
                else json.Append(c);
            }
            json.Append('"');
        }
    }
}
