using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Rinse
{
    /// <summary>The icon in the taskbar corner, its menu, and the clipboard watching. Mirrors the Mac app.</summary>
    internal sealed class TrayApp : ApplicationContext
    {
        /// <summary>Where new versions are posted. Rinse only opens it in your browser; it never checks by itself.</summary>
        private const string ReleasesPage = "https://github.com/dchanchani/rinse-link-cleaner/releases";

        private readonly NotifyIcon tray = new NotifyIcon();
        private readonly ContextMenuStrip menu = new ContextMenuStrip();
        private readonly ToolStripMenuItem onItem = new ToolStripMenuItem("Clean copied links");
        private readonly ToolStripMenuItem expandItem = new ToolStripMenuItem("Expand short share links");
        private readonly ToolStripMenuItem lastHeaderItem = new ToolStripMenuItem("Nothing cleaned yet") { Enabled = false };
        private readonly ToolStripMenuItem lastBeforeItem = new ToolStripMenuItem("") { Enabled = false };
        private readonly ToolStripMenuItem lastAfterItem = new ToolStripMenuItem("") { Enabled = false };
        private readonly ToolStripMenuItem undoItem = new ToolStripMenuItem("Undo last clean");
        private readonly ToolStripMenuItem loginItem = new ToolStripMenuItem("Start with Windows");
        private readonly ClipboardWatcher watcher = new ClipboardWatcher();
        private readonly Timer settle = new Timer { Interval = 150 }; // let the copying app finish first
        private readonly Timer flash = new Timer { Interval = 1200 };
        private readonly LinkExpander expander = new LinkExpander();
        private readonly Dictionary<string, Icon> icons = new Dictionary<string, Icon>();
        private readonly Engine engine;

        private uint lastSeen;          // the clipboard's change number when Rinse last looked
        private string lastOriginal;    // the last clean, for the menu and for Undo
        private bool showingCleaned;

        public TrayApp()
        {
            try
            {
                engine = Embedded.LoadEngine();
            }
            catch (Exception)
            {
                lastHeaderItem.Text = "Couldn't load the cleaning rules. Download Rinse again to fix.";
            }

            onItem.Click += (s, e) => ToggleOn();
            expandItem.Click += (s, e) => { Settings.ExpandShortLinks = !Settings.ExpandShortLinks; RefreshMenu(); };
            undoItem.Click += (s, e) => UndoLastClean();
            loginItem.Click += (s, e) => { Settings.OpenAtLogin = !Settings.OpenAtLogin; RefreshMenu(); };
            var updatesItem = new ToolStripMenuItem("Check for updates…");
            updatesItem.Click += (s, e) => OpenInBrowser(ReleasesPage);
            var quitItem = new ToolStripMenuItem("Exit");
            quitItem.Click += (s, e) => ExitThread();

            menu.Items.AddRange(new ToolStripItem[]
            {
                onItem, expandItem, new ToolStripSeparator(),
                lastHeaderItem, lastBeforeItem, lastAfterItem, undoItem, new ToolStripSeparator(),
                new ToolStripMenuItem("Rinse " + Application.ProductVersion) { Enabled = false },
                loginItem, updatesItem, quitItem,
            });
            tray.ContextMenuStrip = menu;
            tray.MouseUp += (s, e) => { if (e.Button == MouseButtons.Left) ShowMenu(); };

            watcher.Changed += () => { settle.Stop(); settle.Start(); };
            settle.Tick += (s, e) => { settle.Stop(); CheckClipboard(); };
            flash.Tick += (s, e) => { flash.Stop(); showingCleaned = false; ShowIcon(); };
            SystemEvents.UserPreferenceChanged += OnSettingsChanged;

            // Leave whatever was copied before Rinse started alone.
            lastSeen = NativeMethods.GetClipboardSequenceNumber();

            var firstRun = Settings.FirstRun;
            if (firstRun)
            {
                Settings.FirstRun = false;
                Settings.OpenAtLogin = true;
            }
            else if (Settings.OpenAtLogin)
            {
                Settings.OpenAtLogin = true; // keeps the path right if Rinse.exe was moved
            }

            RefreshMenu();
            ShowIcon();
            tray.Visible = true;
            if (firstRun)
            {
                tray.ShowBalloonTip(8000, "Rinse is running",
                    "Links get cleaned as you copy them. Rinse's icon is in the system tray, by the clock. If you don't see it, click the ^ arrow (Show hidden icons).",
                    ToolTipIcon.None);
            }
        }

        // ----- Watching the clipboard -----

        private async void CheckClipboard()
        {
            var count = NativeMethods.GetClipboardSequenceNumber();
            if (count == lastSeen) return;
            lastSeen = count;
            if (!Settings.CleanLinks || engine == null) return;

            var text = ReadCopiedText();
            if (text == null) return;
            Engine.Result result;
            try { result = engine.Scrub(text); }
            catch (Exception) { return; }

            if (result.Changed) Write(result.Text, text, result.Links);

            var shortLinks = result.Links.Where(l => l.NeedsExpansion).Select(l => l.After).Distinct().ToList();
            if (!Settings.ExpandShortLinks || shortLinks.Count == 0) return;
            var expected = lastSeen;
            var found = await expander.Expand(shortLinks);

            // Something else was copied while we were waiting: leave it alone.
            if (NativeMethods.GetClipboardSequenceNumber() != expected || found.Count == 0) return;
            Engine.Result expanded;
            try { expanded = engine.Scrub(text, found); }
            catch (Exception) { return; }
            if (expanded.Text == (result.Changed ? result.Text : text)) return;
            Write(expanded.Text, text, expanded.Links);
        }

        /// <summary>The copied text, or null when the clipboard holds something Rinse shouldn't touch.</summary>
        private static string ReadCopiedText()
        {
            for (var attempt = 0; attempt < 5; attempt++)
            {
                try
                {
                    var data = Clipboard.GetDataObject();
                    if (data == null) return null;
                    var formats = data.GetFormats(false);
                    var text = data.GetDataPresent(DataFormats.UnicodeText, false)
                        ? data.GetData(DataFormats.UnicodeText, false) as string
                        : null;
                    return ClipboardRules.TextToClean(formats, name => ReadNumber(data, name), text);
                }
                catch (ExternalException)
                {
                    System.Threading.Thread.Sleep(50); // another app has the clipboard open: try again shortly
                }
            }
            return null;
        }

        private static int? ReadNumber(IDataObject data, string format)
        {
            if (!data.GetDataPresent(format, false)) return null;
            if (!(data.GetData(format, false) is MemoryStream stream) || stream.Length < 4) return null;
            return BitConverter.ToInt32(stream.ToArray(), 0);
        }

        private bool SetClipboardText(string text)
        {
            try
            {
                Clipboard.SetDataObject(new DataObject(DataFormats.UnicodeText, text), true, 10, 50);
                lastSeen = NativeMethods.GetClipboardSequenceNumber(); // don't clean our own change
                return true;
            }
            catch (ExternalException)
            {
                return false;
            }
        }

        private void Write(string text, string original, List<Engine.Link> links)
        {
            if (!SetClipboardText(text)) return;
            lastOriginal = original;
            var changed = links.Where(l => l.Before != l.After).ToList();
            var first = changed.FirstOrDefault();
            lastHeaderItem.Text = changed.Count > 1 ? $"Last cleaned ({changed.Count} links):" : "Last cleaned:";
            lastBeforeItem.Text = "Before: " + MenuText(first?.Before ?? original);
            lastAfterItem.Text = "After:  " + MenuText(first?.After ?? text);
            RefreshMenu();
            showingCleaned = true;
            ShowIcon();
            flash.Stop();
            flash.Start();
        }

        // ----- Menu -----

        private void ToggleOn()
        {
            Settings.CleanLinks = !Settings.CleanLinks;
            lastSeen = NativeMethods.GetClipboardSequenceNumber(); // don't clean what's already copied when switching on
            RefreshMenu();
            ShowIcon();
        }

        private void UndoLastClean()
        {
            if (lastOriginal == null || !SetClipboardText(lastOriginal)) return;
            lastOriginal = null;
            lastHeaderItem.Text = "Original link put back";
            lastBeforeItem.Text = "";
            lastAfterItem.Text = "";
            RefreshMenu();
        }

        private void RefreshMenu()
        {
            onItem.Checked = Settings.CleanLinks;
            expandItem.Checked = Settings.ExpandShortLinks;
            loginItem.Checked = Settings.OpenAtLogin;
            undoItem.Visible = lastOriginal != null;
            lastBeforeItem.Visible = lastBeforeItem.Text.Length > 0;
            lastAfterItem.Visible = lastAfterItem.Text.Length > 0;
            tray.Text = Settings.CleanLinks ? "Rinse" : "Rinse (off)";
        }

        private void ShowMenu()
        {
            // NotifyIcon only opens its menu on a right-click by itself; this opens it on a left-click too.
            typeof(NotifyIcon).GetMethod("ShowContextMenu", BindingFlags.Instance | BindingFlags.NonPublic)?.Invoke(tray, null);
        }

        private static void OpenInBrowser(string url)
        {
            try { System.Diagnostics.Process.Start(url); }
            catch (Exception) { }
        }

        /// <summary>Shortens a link for the menu. "&amp;" is doubled because menus treat it as a shortcut marker.</summary>
        private static string MenuText(string link)
        {
            var text = link.Replace("https://", "").Replace("http://", "").Trim();
            const int limit = 60;
            if (text.Length > limit) text = text.Substring(0, limit / 2 - 1) + "…" + text.Substring(text.Length - limit / 2);
            return text.Replace("&", "&&");
        }

        // ----- Icon -----

        /// <summary>Black on a light taskbar, white on a dark one. Dimmed when off, a checkmark right after a clean.</summary>
        private void ShowIcon()
        {
            var shade = TaskbarIsLight() ? "black" : "white";
            var name = showingCleaned ? $"cleaned-{shade}.ico" : Settings.CleanLinks ? $"tray-{shade}.ico" : $"tray-off-{shade}.ico";
            if (!icons.TryGetValue(name, out var icon))
            {
                try { icon = Embedded.Icon(name, SystemInformation.SmallIconSize); }
                catch (Exception) { icon = SystemIcons.Application; }
                icons[name] = icon;
            }
            tray.Icon = icon;
        }

        private static bool TaskbarIsLight()
        {
            using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
            {
                return key?.GetValue("SystemUsesLightTheme") is int light && light == 1;
            }
        }

        private void OnSettingsChanged(object sender, UserPreferenceChangedEventArgs e)
        {
            if (e.Category == UserPreferenceCategory.General) ShowIcon(); // the taskbar may have switched light/dark
        }

        protected override void ExitThreadCore()
        {
            SystemEvents.UserPreferenceChanged -= OnSettingsChanged;
            tray.Visible = false;
            tray.Dispose();
            watcher.Dispose();
            settle.Dispose();
            flash.Dispose();
            foreach (var icon in icons.Values) icon.Dispose();
            base.ExitThreadCore();
        }
    }

    /// <summary>An invisible window that Windows tells whenever anything is copied.</summary>
    internal sealed class ClipboardWatcher : NativeWindow, IDisposable
    {
        private const int WM_CLIPBOARDUPDATE = 0x031D;
        private static readonly IntPtr MessageOnly = new IntPtr(-3); // HWND_MESSAGE

        public event Action Changed;

        public ClipboardWatcher()
        {
            CreateHandle(new CreateParams { Parent = MessageOnly });
            NativeMethods.AddClipboardFormatListener(Handle);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_CLIPBOARDUPDATE) Changed?.Invoke();
            base.WndProc(ref m);
        }

        public void Dispose()
        {
            if (Handle == IntPtr.Zero) return;
            NativeMethods.RemoveClipboardFormatListener(Handle);
            DestroyHandle();
        }
    }

    internal static class NativeMethods
    {
        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool AddClipboardFormatListener(IntPtr hwnd);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool RemoveClipboardFormatListener(IntPtr hwnd);

        /// <summary>A number that goes up every time anything is copied.</summary>
        [DllImport("user32.dll")]
        public static extern uint GetClipboardSequenceNumber();
    }
}
