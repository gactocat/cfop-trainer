package com.gactocat.cfoptrainer;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.util.Log;
import android.view.WindowManager;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.GeneralSecurityException;

/**
 * What the pages ask of the system besides the plugins, as NativeBridge.swift
 * on iOS (lib/native.ts). Still missing, and so refused as not implemented:
 * Apple's sign-in and the review request.
 */
@CapacitorPlugin(name = "NativeBridge")
public class NativeBridge extends Plugin {

    private SessionStore session;

    @Override
    public void load() {
        session = new SessionStore(getContext());
    }

    // --- The account's session

    @PluginMethod
    public void get(PluginCall call) {
        String key = sessionKey(call);
        if (key == null) return;
        try {
            String value = session.get(key);
            call.resolve(new JSObject().put("value", value == null ? JSObject.NULL : value));
        } catch (GeneralSecurityException error) {
            call.reject("Could not read session", error.getClass().getSimpleName());
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        String key = sessionKey(call);
        if (key == null) return;
        String value = call.getString("value");
        if (value == null) {
            call.reject("Missing session value");
            return;
        }
        try {
            session.set(key, value);
            call.resolve();
        } catch (GeneralSecurityException error) {
            call.reject("Could not save session", error.getClass().getSimpleName());
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = sessionKey(call);
        if (key == null) return;
        session.remove(key);
        call.resolve();
    }

    private String sessionKey(PluginCall call) {
        String key = call.getString("key");
        if (SessionStore.isKey(key)) return key;
        call.reject("Invalid session key");
        return null;
    }

    // --- Google's sign-in

    @PluginMethod
    public void signInWithGoogle(PluginCall call) {
        String clientId = call.getString("clientId", "");
        String nonce = call.getString("nonce", "");
        if (clientId.isEmpty() || nonce.isEmpty()) {
            call.reject("Missing client or nonce");
            return;
        }
        getBridge().executeOnMainThread(() -> GoogleSignIn.signIn(getActivity(), clientId, nonce, call));
    }

    @PluginMethod
    public void forgetGoogle(PluginCall call) {
        getBridge().executeOnMainThread(() -> GoogleSignIn.forget(getContext(), call));
    }

    // --- The screen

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
        getBridge().executeOnMainThread(() -> {
            ((MainActivity) getActivity()).setAppearance(theme);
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

    // --- The app

    /** A debug build can be told it is another version, where to read the update config, and to throw an error (am start --es CFOPVersion 1.1); a release build never. */
    @PluginMethod
    public void appInfo(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            String version = pretended("CFOPVersion");
            JSObject answer = new JSObject()
                .put("version", version == null ? info.versionName : version)
                .put("build", Long.toString(info.getLongVersionCode()))
                .put("osVersion", Build.VERSION.RELEASE)
                .put("model", Build.MODEL)
                .put("debug", debug());
            String config = pretended("CFOPConfigURL");
            if (config != null) answer.put("configUrl", config);
            String error = pretended("CFOPTestError");
            if (error != null) answer.put("testError", error);
            call.resolve(answer);
        } catch (PackageManager.NameNotFoundException error) {
            call.reject("No app info");
        }
    }

    @PluginMethod
    public void openAppStore(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            StorePage.open(getActivity(), getContext().getPackageName());
            call.resolve();
        });
    }

    /**
     * What stands between the app and a scan for cubes, before anything is
     * asked for (smart-cube/android-bluetooth.ts). A debug build can take the
     * device for one with Bluetooth (--es CFOPBluetooth there), as the
     * emulator of Android 10 has none, to see the questions up to there.
     */
    @PluginMethod
    public void bluetoothSupport(PluginCall call) {
        PackageManager packages = getContext().getPackageManager();
        boolean toScan = Build.VERSION.SDK_INT < Build.VERSION_CODES.S;
        LocationManager location = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        call.resolve(
            new JSObject()
                .put("le", packages.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) || "there".equals(pretended("CFOPBluetooth")))
                .put("locationToScan", toScan)
                .put("locationAllowed", !toScan || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED)
                .put("locationOn", location != null && LocationManagerCompat.isLocationEnabled(location))
        );
    }

    @PluginMethod
    public void debugLog(PluginCall call) {
        if (debug()) Log.i("cfop", call.getString("message", ""));
        call.resolve();
    }

    /** Something a debug build was started with; null in a release build. */
    private String pretended(String name) {
        Intent intent = getActivity().getIntent();
        return debug() && intent != null ? intent.getStringExtra(name) : null;
    }

    private boolean debug() {
        return (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }
}
