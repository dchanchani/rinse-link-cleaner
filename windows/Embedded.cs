using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;

namespace Rinse
{
    /// <summary>
    /// Everything Rinse needs is packed inside Rinse.exe: the cleaner, the rules, the icons, and the
    /// JavaScript engine's files. This reads them back out.
    /// </summary>
    internal static class Embedded
    {
        private static readonly Assembly Self = Assembly.GetExecutingAssembly();
        private static readonly Dictionary<string, Assembly> Loaded = new Dictionary<string, Assembly>();

        public static string Text(string name)
        {
            using (var stream = Open(name))
            using (var reader = new StreamReader(stream, Encoding.UTF8))
            {
                return reader.ReadToEnd();
            }
        }

        public static Engine LoadEngine()
        {
            return new Engine(Text("scrub.js"), Text("rules/clearurls.json"), Text("rules/extra.json"), Text("rules/short-links.json"));
        }

        public static Icon Icon(string name, Size size)
        {
            using (var stream = Open(name))
            {
                return new Icon(stream, size);
            }
        }

        /// <summary>Loads the JavaScript engine's files (Jint) from inside Rinse.exe when Windows asks for them.</summary>
        public static Assembly ResolveLibrary(object sender, ResolveEventArgs args)
        {
            var name = new AssemblyName(args.Name).Name;
            lock (Loaded)
            {
                if (Loaded.TryGetValue(name, out var already)) return already;
                using (var stream = Self.GetManifestResourceStream("lib/" + name + ".dll"))
                {
                    if (stream == null) return null;
                    var bytes = new byte[stream.Length];
                    var read = 0;
                    while (read < bytes.Length) read += stream.Read(bytes, read, bytes.Length - read);
                    var assembly = Assembly.Load(bytes);
                    Loaded[name] = assembly;
                    return assembly;
                }
            }
        }

        private static Stream Open(string name)
        {
            return Self.GetManifestResourceStream(name) ?? throw new FileNotFoundException("Missing from Rinse.exe: " + name);
        }
    }
}
