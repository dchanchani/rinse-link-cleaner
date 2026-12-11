package io.github.dchanchani.rinse;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.widget.Toast;

import java.util.Map;
import java.util.regex.Pattern;

/** What the screens share: cleaning a text all the way through, the setting, and the clipboard. */
final class Rinse {
    static final int MAX_LENGTH = 100000; // characters; more is left alone, like on the Mac
    private static final Pattern ANY_LINK = Pattern.compile("https?://", Pattern.CASE_INSENSITIVE);

    private Rinse() {
    }

    static boolean hasLink(String text) {
        return text != null && ANY_LINK.matcher(text).find();
    }

    /** Cleans text, opening short share links first if that's allowed. Gives null if the engine failed. */
    static void clean(Context context, Engine engine, String text, Engine.Callback<Engine.Result> callback) {
        engine.scrub(text, null, first -> {
            if (first == null || first.shortLinks().isEmpty() || !expandsShortLinks(context)) {
                callback.done(first);
                return;
            }
            Expander.expand(first.shortLinks(), (Map<String, String> found) -> {
                if (found.isEmpty()) {
                    callback.done(first);
                    return;
                }
                engine.scrub(text, found, second -> callback.done(second != null ? second : first));
            });
        });
    }

    static boolean expandsShortLinks(Context context) {
        return prefs(context).getBoolean("expandShortLinks", true);
    }

    static void setExpandsShortLinks(Context context, boolean on) {
        prefs(context).edit().putBoolean("expandShortLinks", on).apply();
    }

    static void copy(Context context, String text, boolean tell) {
        ClipboardManager clipboard = context.getSystemService(ClipboardManager.class);
        clipboard.setPrimaryClip(ClipData.newPlainText("Link", text));
        // Android 13 and later show their own "Copied" message.
        if (tell && Build.VERSION.SDK_INT < 33) Toast.makeText(context, R.string.copied, Toast.LENGTH_SHORT).show();
    }

    static void say(Context context, int message) {
        Toast.makeText(context, message, Toast.LENGTH_SHORT).show();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("rinse", Context.MODE_PRIVATE);
    }
}
