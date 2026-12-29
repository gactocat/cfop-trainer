package com.gactocat.cfoptrainer;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.function.Predicate;

/**
 * Next exports an HTML document per route. Capacitor's own server answers
 * every address without a file extension with the top page, whatever its
 * route, and hands a RouteProcessor no path there, so these addresses are
 * answered here (StaticExportRouter in ios/App/App/NativeBridge.swift).
 */
class StaticExportClient extends BridgeWebViewClient {

    private static final String ROOT = "public";
    private final Bridge bridge;
    private final AssetManager assets;

    /** Whether the app goes on after the page's process has ended. */
    private final Predicate<WebView> pageLost;

    StaticExportClient(Bridge bridge, Predicate<WebView> pageLost) {
        super(bridge);
        this.pageLost = pageLost;
        this.bridge = bridge;
        this.assets = bridge.getContext().getAssets();
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        WebResourceResponse page = page(request);
        return page != null ? page : super.shouldInterceptRequest(view, request);
    }

    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        return super.onRenderProcessGone(view, detail) || pageLost.test(view);
    }

    private WebResourceResponse page(WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (!"GET".equals(request.getMethod()) || path == null || !bridge.getHost().equals(url.getHost())) return null;
        String name = url.getLastPathSegment();
        // The top page and files with an extension are Capacitor's; so are its own addresses.
        if (name == null || name.contains(".") || path.startsWith("/_capacitor") || path.contains("..")) return null;
        String route = path.endsWith("/") ? path : path + "/";
        try {
            return html(assets.open(ROOT + route + "index.html"), 200, "OK");
        } catch (IOException missing) {
            try {
                return html(assets.open(ROOT + "/404.html"), 404, "Not Found");
            } catch (IOException none) {
                return null;
            }
        }
    }

    private WebResourceResponse html(InputStream document, int status, String reason) {
        // An old WebView gets Capacitor's script in the document itself.
        InputStream body = bridge.getLocalServer().getJavaScriptInjectedStream(document);
        return new WebResourceResponse("text/html", "UTF-8", status, reason, Collections.singletonMap("Cache-Control", "no-cache"), body);
    }
}
