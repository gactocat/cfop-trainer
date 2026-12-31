package com.gactocat.cfoptrainer;

import android.app.Activity;
import android.content.Context;
import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.GetCredentialUnsupportedException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * Google's sign-in by the system's own sheet (Credential Manager), never in a
 * web view. The ID token goes to the page only (lib/oauth.ts), which hands it
 * to Supabase; nothing of it is logged or kept.
 */
class GoogleSignIn {

    /**
     * Resolves with the ID token, made for the website's client ID with this
     * nonce in it; rejected with what kept it from that: `canceled`,
     * `no-account`, `unavailable` (no Google Play services to ask), or no code.
     */
    static void signIn(Activity activity, String clientId, String nonce, PluginCall call) {
        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(new GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build())
            .build();
        CredentialManager.create(activity).getCredentialAsync(
            activity,
            request,
            new CancellationSignal(),
            ContextCompat.getMainExecutor(activity),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential credential = response.getCredential();
                    try {
                        if (!(credential instanceof CustomCredential)) throw new IllegalArgumentException(credential.getType());
                        call.resolve(new JSObject().put("idToken", GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken()));
                    } catch (RuntimeException unread) {
                        call.reject("Google returned no identity token");
                    }
                }

                @Override
                public void onError(GetCredentialException error) {
                    call.reject("Google sign-in failed", why(error), new JSObject().put("said", error.getClass().getSimpleName() + ": " + error.getMessage()));
                }
            }
        );
    }

    static String why(GetCredentialException error) {
        // An app Google does not know (its signature is not registered, docs/android.md) is told so in the
        // words of a sheet closed or of no account, with these numbers in them.
        if (String.valueOf(error.getMessage()).matches("(?s).*\\[(16|28444)].*")) return null;
        if (error instanceof GetCredentialCancellationException) return "canceled";
        if (error instanceof NoCredentialException) return "no-account";
        if (error instanceof GetCredentialProviderConfigurationException || error instanceof GetCredentialUnsupportedException) return "unavailable";
        return null;
    }

    /** Signed out: Google's sheet asks which account again. */
    static void forget(Context context, PluginCall call) {
        CredentialManager.create(context).clearCredentialStateAsync(
            new ClearCredentialStateRequest(),
            new CancellationSignal(),
            ContextCompat.getMainExecutor(context),
            new CredentialManagerCallback<Void, ClearCredentialException>() {
                @Override
                public void onResult(Void done) {
                    call.resolve();
                }

                @Override
                public void onError(ClearCredentialException error) {
                    call.reject("Google's choice could not be cleared");
                }
            }
        );
    }
}
