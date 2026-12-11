using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;

namespace Rinse
{
    /// <summary>
    /// "Rinse.exe --self-test [log file]" checks the finished Rinse.exe can load everything packed
    /// inside it and clean a link. Used by the automatic checks; exits with 0 if all is well.
    /// </summary>
    internal static class SelfTest
    {
        public static int Run(string logFile)
        {
            var log = new List<string>();
            var failures = 0;
            void Check(string name, bool ok, string detail = "")
            {
                log.Add((ok ? "ok    " : "FAIL  ") + name + (detail.Length > 0 ? ": " + detail : ""));
                if (!ok) failures++;
            }

            try
            {
                var engine = Embedded.LoadEngine();
                Check("the cleaner and rules load", engine.SiteCount > 200, engine.SiteCount + " sites");
                Check("every rule works in this JavaScript engine", engine.BrokenRules.Length == 0, engine.BrokenRules);
                var result = engine.Scrub("Listen: https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=a1b2c3d4e5f64a7b");
                Check("cleans a link", result.Text == "Listen: https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT", result.Text);
                var flagged = engine.Scrub("https://www.reddit.com/r/mac/s/AbCdEf123");
                Check("spots a short share link", flagged.Links.Count == 1 && flagged.Links[0].NeedsExpansion);
            }
            catch (Exception e)
            {
                Check("the cleaner and rules load", false, e.ToString());
            }

            foreach (var name in new[] { "tray-black.ico", "tray-white.ico", "tray-off-black.ico", "tray-off-white.ico", "cleaned-black.ico", "cleaned-white.ico" })
            {
                try
                {
                    using (var icon = Embedded.Icon(name, new Size(16, 16)))
                    {
                        Check(name, icon.Width == 16, icon.Width + "x" + icon.Height);
                    }
                }
                catch (Exception e)
                {
                    Check(name, false, e.Message);
                }
            }

            log.Add(failures == 0 ? "Rinse.exe works." : failures + " problem(s).");
            if (!string.IsNullOrEmpty(logFile)) File.WriteAllLines(logFile, log);
            return failures == 0 ? 0 : 1;
        }
    }
}
