package io.github.dchanchani.rinse;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.Switch;
import android.widget.TextView;

/**
 * The app itself. Opening it cleans whatever link you've copied (like running Rinse on iPhone),
 * and it holds the one setting.
 */
public final class MainActivity extends Activity {
    private Engine engine;
    private TextView status;
    private TextView change;
    private String lastHandled; // what was on the clipboard last time, so it isn't checked again

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.main);
        status = findViewById(R.id.status);
        change = findViewById(R.id.change);

        Switch expand = findViewById(R.id.expand);
        expand.setChecked(Rinse.expandsShortLinks(this));
        expand.setOnCheckedChangeListener((view, on) -> Rinse.setExpandsShortLinks(this, on));

        ((TextView) findViewById(R.id.version)).setText(getString(R.string.version, BuildConfigVersion.name(this)));
        findViewById(R.id.updates).setOnClickListener(view ->
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(getString(R.string.releases_page)))));

        engine = new Engine(this);
    }

    /** Android only lets an app read the clipboard while it's on screen and in focus, so check then. */
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) checkClipboard();
    }

    private void checkClipboard() {
        ClipboardManager clipboard = getSystemService(ClipboardManager.class);
        ClipData clip = clipboard.getPrimaryClip();
        if (clip == null || clip.getItemCount() == 0) return;
        CharSequence copied = clip.getItemAt(0).coerceToText(this);
        String text = copied == null ? null : copied.toString();
        if (text == null || text.equals(lastHandled)) return;
        lastHandled = text;
        if (!Rinse.hasLink(text) || text.length() > Rinse.MAX_LENGTH) return;

        Rinse.clean(this, engine, text, result -> {
            if (isFinishing() || isDestroyed()) return;
            if (result == null) {
                status.setText(R.string.failed);
                return;
            }
            if (!result.changed) {
                status.setText(R.string.nothing_to_clean);
                change.setVisibility(View.GONE);
                return;
            }
            lastHandled = result.text;
            Rinse.copy(this, result.text, false);
            status.setText(R.string.cleaned);
            String before = text, after = result.text;
            for (Engine.Link link : result.links) {
                if (!link.before.equals(link.after)) {
                    before = link.before;
                    after = link.after;
                    break;
                }
            }
            change.setText(getString(R.string.before_after, before, after));
            change.setVisibility(View.VISIBLE);
        });
    }

    @Override
    protected void onDestroy() {
        engine.destroy();
        super.onDestroy();
    }
}
