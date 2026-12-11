using System;
using System.Collections.Generic;
using System.Linq;

namespace Rinse
{
    /// <summary>
    /// Decides whether Rinse should touch what's on the clipboard. The same rules as the Mac app,
    /// with Windows' names for things. Kept on its own so the tests can check it.
    /// </summary>
    public static class ClipboardRules
    {
        public const int MaxLength = 100000;

        // Password managers and other apps mark private copies with these, and ask clipboard
        // tools to ignore them (Microsoft's clipboard docs, plus the older "Clipboard Viewer Ignore").
        private static readonly string[] PrivateMarkers =
            { "ExcludeClipboardContentFromMonitorProcessing", "Clipboard Viewer Ignore" };

        // Apps set these to 0 for copies that shouldn't be kept in clipboard history or synced,
        // like passwords and one-time codes.
        private static readonly string[] PrivateIfZero =
            { "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard" };

        // Files and pictures are left alone.
        private static readonly string[] OtherContent =
        {
            "FileDrop", "FileName", "FileNameW", "Bitmap", "DeviceIndependentBitmap", "Format17",
            "PNG", "image/png", "JFIF", "GIF", "EnhancedMetafile", "MetaFilePict",
        };

        // Formatted text is only touched when it's a single link, so no formatting is ever lost.
        private static readonly string[] RichText =
            { "Rich Text Format", "Rich Text Format Without Objects", "RTF As Text", "HTML Format" };

        /// <summary>
        /// Returns the text to clean, or null to leave the clipboard alone.
        /// </summary>
        /// <param name="formats">The names of the formats on the clipboard.</param>
        /// <param name="readNumber">Reads a 4-byte format as a number (null if it isn't there).</param>
        /// <param name="text">The copied text, or null if there's none.</param>
        public static string TextToClean(ICollection<string> formats, Func<string, int?> readNumber, string text)
        {
            if (formats == null || text == null) return null;
            if (PrivateMarkers.Any(formats.Contains)) return null;
            foreach (var name in PrivateIfZero)
            {
                if (formats.Contains(name) && readNumber(name) == 0) return null;
            }
            if (OtherContent.Any(formats.Contains)) return null;
            if (text.Length > MaxLength) return null;

            if (RichText.Any(formats.Contains))
            {
                var trimmed = text.Trim();
                if (trimmed.Length == 0 || trimmed.Any(char.IsWhiteSpace)) return null;
            }
            return text;
        }
    }
}
