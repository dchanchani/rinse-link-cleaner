using System.Windows.Forms;
using Microsoft.Win32;

namespace Rinse
{
    /// <summary>Rinse's settings, kept in the registry under HKEY_CURRENT_USER\Software\Rinse.</summary>
    internal static class Settings
    {
        private const string KeyPath = @"Software\Rinse";
        private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string RunName = "Rinse";

        public static bool CleanLinks
        {
            get => Get("CleanLinks", true);
            set => Set("CleanLinks", value);
        }

        public static bool ExpandShortLinks
        {
            get => Get("ExpandShortLinks", true);
            set => Set("ExpandShortLinks", value);
        }

        /// <summary>True until Rinse has started once.</summary>
        public static bool FirstRun
        {
            get => !Get("Started", false);
            set => Set("Started", !value);
        }

        /// <summary>Starts Rinse when you log in to Windows (the same list as Task Manager's Startup apps).</summary>
        public static bool OpenAtLogin
        {
            get
            {
                using (var key = Registry.CurrentUser.OpenSubKey(RunKeyPath))
                {
                    return key?.GetValue(RunName) != null;
                }
            }
            set
            {
                using (var key = Registry.CurrentUser.CreateSubKey(RunKeyPath))
                {
                    if (value) key.SetValue(RunName, "\"" + Application.ExecutablePath + "\"");
                    else key.DeleteValue(RunName, false);
                }
            }
        }

        private static bool Get(string name, bool fallback)
        {
            using (var key = Registry.CurrentUser.OpenSubKey(KeyPath))
            {
                return key?.GetValue(name) is int value ? value != 0 : fallback;
            }
        }

        private static void Set(string name, bool value)
        {
            using (var key = Registry.CurrentUser.CreateSubKey(KeyPath))
            {
                key.SetValue(name, value ? 1 : 0, RegistryValueKind.DWord);
            }
        }
    }
}
