package com.gactocat.cfoptrainer;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeBridge.class);
        super.onCreate(savedInstanceState);
        // Null when the phone has no usable WebView: Capacitor then shows its own notice.
        if (bridge != null) bridge.setWebViewClient(new StaticExportClient(bridge));
    }
}
