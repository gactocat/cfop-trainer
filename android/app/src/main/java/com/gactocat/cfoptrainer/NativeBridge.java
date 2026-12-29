package com.gactocat.cfoptrainer;

import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;
import android.view.WindowManager;
import androidx.appcompat.app.AppCompatDelegate;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The part of the iOS app's NativeBridge a first build needs. Still missing,
 * and so refused as not implemented: the session's storage (get, set,
 * remove), Google's and Apple's sign-in, the review request and the store's
 * page. Without Supabase settings nothing asks for the first.
 */
@CapacitorPlugin(name = "NativeBridge")
public class NativeBridge extends Plugin {

    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        getBridge().executeOnMainThread(() -> {
            if (enabled) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @PluginMethod
    public void setAppearance(PluginCall call) {
        String theme = call.getString("theme", "system");
        int mode = "dark".equals(theme)
            ? AppCompatDelegate.MODE_NIGHT_YES
            : "light".equals(theme) ? AppCompatDelegate.MODE_NIGHT_NO : AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM;
        getBridge().executeOnMainThread(() -> {
            AppCompatDelegate.setDefaultNightMode(mode);
            call.resolve();
        });
    }

    /** Android has no strip as iPhone Duo's. */
    @PluginMethod
    public void sideStrip(PluginCall call) {
        call.resolve(new JSObject().put("strip", JSObject.NULL));
    }

    @PluginMethod
    public void ready(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void appInfo(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            call.resolve(
                new JSObject()
                    .put("version", info.versionName)
                    .put("build", Long.toString(info.getLongVersionCode()))
                    .put("osVersion", Build.VERSION.RELEASE)
                    .put("model", Build.MODEL)
                    .put("debug", debug())
            );
        } catch (PackageManager.NameNotFoundException error) {
            call.reject("No app info");
        }
    }

    @PluginMethod
    public void debugLog(PluginCall call) {
        if (debug()) Log.i("cfop", call.getString("message", ""));
        call.resolve();
    }

    private boolean debug() {
        return (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }
}
