package io.github.dchanchani.rinse;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Select a link → Rinse, in the menu with Copy and Paste. Where you can type, the selection is
 * replaced with the clean version. Elsewhere, the clean version is copied.
 */
public final class ProcessTextActivity extends Activity {
    private Engine engine;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        CharSequence selected = getIntent().getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
        boolean readOnly = getIntent().getBooleanExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, false);
        String text = selected == null ? null : selected.toString();
        if (!Rinse.hasLink(text)) {
            Rinse.say(this, R.string.no_links);
            finish();
            return;
        }
        if (text.length() > Rinse.MAX_LENGTH) {
            Rinse.say(this, R.string.too_long);
            finish();
            return;
        }

        engine = new Engine(this);
        Rinse.clean(this, engine, text, result -> {
            if (isFinishing() || isDestroyed()) return;
            if (result == null) {
                Rinse.say(this, R.string.failed);
            } else if (!result.changed) {
                Rinse.say(this, R.string.nothing_to_clean);
            } else if (readOnly) {
                Rinse.copy(this, result.text, true);
            } else {
                setResult(RESULT_OK, new Intent().putExtra(Intent.EXTRA_PROCESS_TEXT, result.text));
            }
            finish();
        });
    }

    @Override
    protected void onDestroy() {
        if (engine != null) engine.destroy();
        super.onDestroy();
    }
}
