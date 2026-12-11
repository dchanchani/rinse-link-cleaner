using System;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Threading;
using System.Windows.Forms;

namespace Rinse
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            // Must come first: the JavaScript engine's files are packed inside Rinse.exe.
            AppDomain.CurrentDomain.AssemblyResolve += Embedded.ResolveLibrary;
            return Run(args);
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static int Run(string[] args)
        {
            if (args.Contains("--self-test")) return SelfTest.Run(args.SkipWhile(a => a != "--self-test").Skip(1).FirstOrDefault());

            // Only one copy at a time (e.g. opened again while already running from login).
            using (var mutex = new Mutex(true, @"Local\Rinse-LinkCleaner", out var first))
            {
                if (!first) return 0;
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new TrayApp());
                return 0;
            }
        }
    }
}
