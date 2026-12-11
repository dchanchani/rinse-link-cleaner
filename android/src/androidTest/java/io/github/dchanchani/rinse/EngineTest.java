package io.github.dchanchani.rinse;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.content.Context;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.AfterClass;
import org.junit.BeforeClass;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Runs every case in tests/cases.json through the engine as the app runs it, on a real Android system. */
@RunWith(AndroidJUnit4.class)
public final class EngineTest {
    private static Instrumentation instrumentation;
    private static Engine engine;
    private static JSONObject cases;

    @BeforeClass
    public static void start() throws Exception {
        instrumentation = InstrumentationRegistry.getInstrumentation();
        Context app = instrumentation.getTargetContext();
        instrumentation.runOnMainSync(() -> engine = new Engine(app));
        try (InputStream in = instrumentation.getContext().getAssets().open("cases.json")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            cases = new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
        }
    }

    @AfterClass
    public static void stop() {
        instrumentation.runOnMainSync(() -> engine.destroy());
    }

    private static Engine.Result scrub(String text, Map<String, String> expanded) throws InterruptedException {
        AtomicReference<Engine.Result> result = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        instrumentation.runOnMainSync(() -> engine.scrub(text, expanded, value -> {
            result.set(value);
            done.countDown();
        }));
        assertTrue("the engine answered in time", done.await(30, TimeUnit.SECONDS));
        assertNotNull("the engine gave a result", result.get());
        return result.get();
    }

    private static String scrub(String text) throws InterruptedException {
        return scrub(text, null).text;
    }

    @Test
    public void everyRuleLoads() throws InterruptedException {
        AtomicReference<String> broken = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        instrumentation.runOnMainSync(() -> engine.brokenRules(value -> {
            broken.set(value);
            done.countDown();
        }));
        assertTrue(done.await(30, TimeUnit.SECONDS));
        assertEquals("", broken.get());
    }

    @Test
    public void linksThatGetCleaned() throws Exception {
        JSONArray list = cases.getJSONArray("cleans");
        for (int i = 0; i < list.length(); i++) {
            JSONObject c = list.getJSONObject(i);
            String once = scrub(c.getString("in"));
            assertEquals(c.getString("name"), c.getString("out"), once);
            assertEquals(c.getString("name") + " (cleaning again changes nothing)", once, scrub(once));
        }
    }

    @Test
    public void linksThatStayAsCopied() throws Exception {
        JSONArray list = cases.getJSONArray("unchanged");
        for (int i = 0; i < list.length(); i++) {
            JSONObject c = list.getJSONObject(i);
            Engine.Result result = scrub(c.getString("in"), null);
            assertEquals(c.getString("name"), c.getString("in"), result.text);
            assertFalse(c.getString("name") + " (not reported as changed)", result.changed);
        }
    }

    @Test
    public void shortShareLinks() throws Exception {
        JSONArray list = cases.getJSONArray("shortLinks");
        for (int i = 0; i < list.length(); i++) {
            JSONObject c = list.getJSONObject(i);
            List<String> flagged = scrub(c.getString("in"), null).shortLinks();
            assertEquals(c.getString("name") + " (flagged for opening)", 1, flagged.size());
            Map<String, String> found = new HashMap<>();
            if (c.has("expandsTo")) found.put(flagged.get(0), c.getString("expandsTo"));
            assertEquals(c.getString("name"), c.getString("out"), scrub(c.getString("in"), found).text);
        }
    }

    @Test
    public void bigClipboards() throws Exception {
        String huge = String.join("", Collections.nCopies(4000, "https://youtu.be/dQw4w9WgXcQ?si=abc "));
        assertEquals("huge clipboard left alone", huge, scrub(huge));

        String many = String.join("", Collections.nCopies(500, "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc\n"));
        long start = System.nanoTime();
        String cleaned = scrub(many);
        long ms = (System.nanoTime() - start) / 1000000;
        assertEquals(String.join("", Collections.nCopies(500, "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT\n")), cleaned);
        assertTrue("500 links in under 5 seconds (took " + ms + " ms)", ms < 5000);
    }

    @Test
    public void unusualCharacters() throws Exception {
        String text = "a\u2028b\u2029 \"quoted\" \\ </script> é 🎵 https://youtu.be/dQw4w9WgXcQ?si=abc";
        assertEquals(text.replace("?si=abc", ""), scrub(text));
    }

    @Test
    public void textWithoutLinks() {
        assertFalse(Rinse.hasLink("just some words"));
        assertFalse(Rinse.hasLink(null));
        assertTrue(Rinse.hasLink("see HTTPS://example.com"));
    }
}
