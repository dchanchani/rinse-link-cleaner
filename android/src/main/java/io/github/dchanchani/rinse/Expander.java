package io.github.dchanchani.rinse;

import android.os.Handler;
import android.os.Looper;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/**
 * Opens short share links (like reddit.com/r/x/s/AbC123) to find the real address.
 * No cookies and no cache, so nothing ties the visit to you except your IP address.
 */
final class Expander {
    private static final String USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final ExecutorService POOL = Executors.newCachedThreadPool();
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private Expander() {
    }

    /** Calls back on the main thread with [short link: final address] for the links that opened. */
    static void expand(List<String> links, Engine.Callback<Map<String, String>> callback) {
        POOL.execute(() -> {
            Map<String, String> found = new ConcurrentHashMap<>();
            List<Future<?>> jobs = new ArrayList<>();
            for (String link : links) {
                jobs.add(POOL.submit(() -> {
                    String to = follow(link);
                    if (to != null) found.put(link, to);
                }));
            }
            for (Future<?> job : jobs) {
                try {
                    job.get(20, TimeUnit.SECONDS);
                } catch (Exception ignored) {
                    // offline, timed out, or refused: leave that link as it is
                }
            }
            Map<String, String> result = new HashMap<>(found);
            MAIN.post(() -> callback.done(result));
        });
    }

    /** Follows redirects by hand, so a hop from http to https (or back) is followed too. */
    static String follow(String link) {
        try {
            URL url = new URL(link);
            for (int hop = 0; hop < 10; hop++) {
                HttpURLConnection connection = (HttpURLConnection) url.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(8000);
                connection.setRequestProperty("User-Agent", USER_AGENT);
                connection.setRequestProperty("Accept", "text/html,application/xhtml+xml");
                try {
                    int code = connection.getResponseCode();
                    String location = connection.getHeaderField("Location");
                    if (code >= 300 && code < 400 && location != null) {
                        url = new URL(url, location);
                        continue;
                    }
                    return url.toString();
                } finally {
                    connection.disconnect();
                }
            }
        } catch (IOException | RuntimeException ignored) {
            // fall through
        }
        return null;
    }
}
