package com.gactocat.cfoptrainer;

import android.Manifest;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginHandle;
import java.io.IOException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends BridgeActivity {

    /** The oldest WebView the pages run on: `AbortSignal.any` came with 116, colours and CSS with 111. */
    static final int MIN_WEBVIEW = 116;
    private static final String KEPT = "cfop";
    private static final String THEME = "theme";
    // Written by the page through Preferences (lib/last-screen.ts).
    private static final String PAGE_STORE = "CapacitorStorage";
    private static final String LAST_SCREEN = "cfop:last-screen:v1";
    private static final Pattern PAGE = Pattern.compile("[A-Za-z0-9/_-]{1,199}");
    /** The page's process may end this often in a row before the app is left to the system. */
    private static final int PAGES_LOST = 3;
    private static final long PAGES_LOST_IN_MS = 60_000;
    private static int pagesLost = 0;
    private static long firstLostAt = 0;

    private boolean oldWebView = false;
    private boolean pageLost = false;
    private boolean started = false;

    /** The theme chosen in the app (setAppearance keeps it), here as the activity takes its colours from now on. */
    @Override
    protected void attachBaseContext(Context base) {
        AppCompatDelegate.setDefaultNightMode(nightMode(kept(base).getString(THEME, "system")));
        super.attachBaseContext(base);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeBridge.class);
        // The link of an email this was once opened by, its code used: opened again from the recent apps, or
        // made anew, the activity would be told of it as of a new one.
        Intent intent = getIntent();
        if (savedInstanceState != null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) intent.setData(null);
        super.onCreate(savedInstanceState);
        // After Capacitor's own first setting of the bars, which waits on this thread too.
        getWindow().getDecorView().post(this::drawBars);
    }

    /** The web view and its page: not where the WebView is too old to run them. */
    @Override
    protected void load() {
        PackageInfo webView = WebView.getCurrentWebViewPackage();
        if (webView == null || majorVersion(webView.versionName) < MIN_WEBVIEW) {
            showOldWebView(webView);
            return;
        }
        super.load();
        bridge.setWebViewClient(new StaticExportClient(bridge, this::onPageLost));
        String path = lastScreen();
        // Before the top page has begun to load: it leaves no entry in the history.
        if (path != null) bridge.getWebView().loadUrl(bridge.getLocalUrl() + "/" + path + "/");
    }

    /** The page the app was left on, when there is such a page (as startPath in ios/App/App/NativeBridge.swift). */
    private String lastScreen() {
        String kept = getSharedPreferences(PAGE_STORE, Context.MODE_PRIVATE).getString(LAST_SCREEN, null);
        if (kept == null) return null;
        String path = kept.replaceAll("^/+|/+$", "");
        if (!PAGE.matcher(path).matches()) return null;
        try {
            getAssets().open("public/" + path + "/index.html").close();
            return path;
        } catch (IOException none) {
            return null;
        }
    }

    // --- A WebView too old for the pages

    static int majorVersion(String version) {
        Matcher number = Pattern.compile("^\\d+").matcher(version == null ? "" : version);
        return number.find() ? Integer.parseInt(number.group()) : 0;
    }

    private void showOldWebView(PackageInfo webView) {
        oldWebView = true;
        setContentView(R.layout.old_webview);
        String version = webView == null ? "-" : webView.versionName;
        ((TextView) findViewById(R.id.old_webview_body)).setText(getString(R.string.old_webview_body, MIN_WEBVIEW, version));
        String name = webView == null ? "com.google.android.webview" : webView.packageName;
        findViewById(R.id.old_webview_open).setOnClickListener((view) -> StorePage.open(this, name));
        View root = findViewById(R.id.old_webview);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });
    }

    @Override
    public void onStart() {
        super.onStart();
        started = true;
        // The page's process ended while the app was out of sight: a new page now.
        if (pageLost) recreate();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Updated in the store meanwhile: go on without being opened again.
        if (!oldWebView) return;
        PackageInfo webView = WebView.getCurrentWebViewPackage();
        if (webView != null && majorVersion(webView.versionName) >= MIN_WEBVIEW) recreate();
    }

    @Override
    public void onStop() {
        started = false;
        super.onStop();
    }

    // --- The page's process ended (the system took its memory back, or it crashed)

    /**
     * Makes the page anew where it was left: without this the system closes
     * the whole app. False (it may) when that has happened again and again.
     */
    private boolean onPageLost(WebView view) {
        long now = SystemClock.elapsedRealtime();
        if (now - firstLostAt > PAGES_LOST_IN_MS) {
            pagesLost = 0;
            firstLostAt = now;
        }
        if (++pagesLost > PAGES_LOST) return false;
        Log.w("cfop", "The page's process ended, a new page is made");
        pageLost = true;
        if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
        releaseLinks();
        if (started) recreate();
        return true;
    }

    /**
     * Ends this app's links to cubes: the new page knows nothing of them, and
     * a linked cube is found by nobody. The plugin holds the links, so it is
     * asked for every linked device; for one that is not its own (a watch) it
     * does nothing.
     */
    private void releaseLinks() {
        if (bridge == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) return;
        BluetoothManager bluetooth = getSystemService(BluetoothManager.class);
        PluginHandle plugin = bridge.getPlugin("BluetoothLe");
        if (bluetooth == null || bluetooth.getAdapter() == null || plugin == null) return;
        for (BluetoothDevice device : bluetooth.getConnectedDevices(BluetoothProfile.GATT)) {
            PluginCall call = new Unanswered("disconnect", new JSObject().put("deviceId", device.getAddress()));
            bridge.execute(() -> {
                try {
                    plugin.invoke("disconnect", call);
                } catch (Exception error) {
                    Log.w("cfop", "A link could not be ended", error);
                }
            });
        }
    }

    /** A call no page waits for. */
    private static class Unanswered extends PluginCall {

        Unanswered(String method, JSObject data) {
            super(null, "BluetoothLe", PluginCall.CALLBACK_ID_DANGLING, method, data);
        }

        @Override
        public void resolve() {}

        @Override
        public void resolve(JSObject data) {}

        @Override
        public void reject(String message, String code, Exception error, JSObject data) {}
    }

    @Override
    public void onDestroy() {
        releaseLinks();
        super.onDestroy();
    }

    // --- The theme, and the system bars' icons in it

    static SharedPreferences kept(Context context) {
        return context.getSharedPreferences(KEPT, Context.MODE_PRIVATE);
    }

    static int nightMode(String theme) {
        if ("dark".equals(theme)) return AppCompatDelegate.MODE_NIGHT_YES;
        return "light".equals(theme) ? AppCompatDelegate.MODE_NIGHT_NO : AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM;
    }

    /** The theme chosen in the app, now and at the next start. */
    void setAppearance(String theme) {
        kept(this).edit().putString(THEME, theme).apply();
        AppCompatDelegate.setDefaultNightMode(nightMode(theme));
        drawBars();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // After Capacitor, which keeps the icons of the theme it started in.
        drawBars();
    }

    @SuppressWarnings("deprecation")
    private void setBarColours(int ground) {
        getWindow().setStatusBarColor(ground);
        getWindow().setNavigationBarColor(ground);
    }

    /** Dark icons over the light theme, light ones over the dark. */
    private void drawBars() {
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(!night);
        bars.setAppearanceLightNavigationBars(!night);
        int ground = getColor(R.color.page_background);
        getWindow().getDecorView().setBackgroundColor(ground);
        // From Android 15 on the bars have no ground of their own: the page is seen through them.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) setBarColours(ground);
    }
}
