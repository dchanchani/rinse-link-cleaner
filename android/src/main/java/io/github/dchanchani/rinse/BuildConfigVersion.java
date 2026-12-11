package io.github.dchanchani.rinse;

import android.content.Context;
import android.content.pm.PackageManager;

/** The version shown in the app, read from the app's own package info. */
final class BuildConfigVersion {
    private BuildConfigVersion() {
    }

    static String name(Context context) {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }
}
