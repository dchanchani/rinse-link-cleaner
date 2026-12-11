package io.github.dchanchani.rinse;

import android.annotation.SuppressLint;
import android.content.Context;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Runs the shared cleaning engine (core/scrub.js) in the web engine built into Android
 * (Android System WebView). Same code and rules as every other version. The page it runs in
 * is blank and can't load anything from the internet.
 *
 * Use it on the main thread. Callbacks come back on the main thread too.
 */
final class Engine {
    interface Callback<T> {
        void done(T value);
    }

    static final class Link {
        final String before;
        final String after;
        final boolean needsExpansion;

        Link(String before, String after, boolean needsExpansion) {
            this.before = before;
            this.after = after;
            this.needsExpansion = needsExpansion;
        }
    }

    static final class Result {
        final String text;
        final boolean changed;
        final List<Link> links;

        Result(String text, boolean changed, List<Link> links) {
            this.text = text;
            this.changed = changed;
            this.links = links;
        }

        /** Short share links that need opening to find the real address. */
        List<String> shortLinks() {
            Set<String> found = new LinkedHashSet<>();
            for (Link link : links) if (link.needsExpansion) found.add(link.after);
            return new ArrayList<>(found);
        }
    }

    private final WebView web;
    private final List<Runnable> waiting = new ArrayList<>();
    private boolean started;
    private boolean ready;
    private boolean failed;

    @SuppressLint("SetJavaScriptEnabled")
    Engine(Context context) {
        web = new WebView(context);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setBlockNetworkLoads(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        final String setup;
        try {
            setup = read(context, "scrub.js")
                    + "\n;var engine = Rinse.create("
                    + quote(read(context, "rules/clearurls.json")) + ","
                    + quote(read(context, "rules/extra.json")) + ","
                    + quote(read(context, "rules/short-links.json")) + ");"
                    + "typeof engine.scrubTextJSON === 'function'";
        } catch (IOException e) {
            failed = true;
            return;
        }

        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                if (started) return;
                started = true;
                view.evaluateJavascript(setup, value -> {
                    ready = "true".equals(value);
                    failed = !ready;
                    for (Runnable job : waiting) job.run();
                    waiting.clear();
                });
            }
        });
        web.loadDataWithBaseURL(null, "<!DOCTYPE html><html></html>", "text/html", "utf-8", null);
    }

    /** Cleans every link in text. expanded maps short share links to where they led (or null). Gives null if the engine failed. */
    void scrub(String text, Map<String, String> expanded, Callback<Result> callback) {
        whenReady(() -> {
            if (failed) {
                callback.done(null);
                return;
            }
            String expandedJSON = expanded == null ? "" : new JSONObject(expanded).toString();
            String call = "engine.scrubTextJSON(" + quote(text) + "," + quote(expandedJSON) + ")";
            web.evaluateJavascript(call, value -> callback.done(parse(value)));
        });
    }

    /** Rules this web engine couldn't load (should be none). For the tests. */
    void brokenRules(Callback<String> callback) {
        whenReady(() -> {
            if (failed) {
                callback.done("the engine didn't start");
                return;
            }
            web.evaluateJavascript("engine.brokenRules.join(', ')", value -> callback.done(decode(value)));
        });
    }

    void destroy() {
        web.destroy();
    }

    private void whenReady(Runnable job) {
        if (ready || failed) job.run();
        else waiting.add(job);
    }

    private static Result parse(String value) {
        try {
            String json = decode(value);
            if (json == null) return null;
            JSONObject result = new JSONObject(json);
            JSONArray items = result.getJSONArray("links");
            List<Link> links = new ArrayList<>();
            for (int i = 0; i < items.length(); i++) {
                JSONObject link = items.getJSONObject(i);
                links.add(new Link(link.getString("before"), link.getString("after"), link.getBoolean("needsExpansion")));
            }
            return new Result(result.getString("text"), result.getBoolean("changed"), links);
        } catch (JSONException e) {
            return null;
        }
    }

    /** Text as a JavaScript string. Line and paragraph separators are escaped too, which older web engines need. */
    private static String quote(String text) {
        return JSONObject.quote(text).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    /** evaluateJavascript hands back results as JSON, so a string comes wrapped in quotes. */
    private static String decode(String value) {
        try {
            Object decoded = new JSONTokener(value).nextValue();
            return decoded instanceof String ? (String) decoded : null;
        } catch (JSONException e) {
            return null;
        }
    }

    private static String read(Context context, String asset) throws IOException {
        try (InputStream in = context.getAssets().open(asset)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
