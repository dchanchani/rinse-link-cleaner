package io.github.dchanchani.rinse;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Bundle;

/** Share → Rinse: cleans the shared text, copies it, and opens the share sheet again with it. */
public final class ShareActivity extends Activity {
    private Engine engine;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        CharSequence shared = getIntent().getCharSequenceExtra(Intent.EXTRA_TEXT);
        String text = shared == null ? null : shared.toString();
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
                finish();
                return;
            }
            Rinse.copy(this, result.text, false);
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, result.text);
            Intent chooser = Intent.createChooser(send, null);
            chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[] {new ComponentName(this, ShareActivity.class)});
            startActivity(chooser);
            finish();
        });
    }

    @Override
    protected void onDestroy() {
        if (engine != null) engine.destroy();
        super.onDestroy();
    }
}
