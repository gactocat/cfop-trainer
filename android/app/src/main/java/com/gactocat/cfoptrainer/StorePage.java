package com.gactocat.cfoptrainer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;

/** An app's page in Google Play: in its app, else in the browser. */
class StorePage {

    static void open(Activity activity, String packageName) {
        Uri page = Uri.parse("market://details?id=" + packageName);
        Uri site = Uri.parse("https://play.google.com/store/apps/details?id=" + packageName);
        for (Uri address : new Uri[] { page, site }) {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, address).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                Log.i("cfop", "store page: " + address);
                return;
            } catch (ActivityNotFoundException none) {
                // The next one.
            }
        }
        Log.w("cfop", "store page: nothing here opens " + site);
    }
}
