package com.gactocat.cfoptrainer;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.UnrecoverableKeyException;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The account's session, as the iOS app's in the Keychain: encrypted with a
 * key made in the Android Keystore, which never leaves it, so a copy of the
 * app's files alone does not sign anybody in.
 */
class SessionStore {

    private static final String KEY = "cfop-session";
    private static final String STORE = "AndroidKeyStore";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int IV = 12;
    private static final int TAG_BITS = 128;
    private final SharedPreferences values;

    SessionStore(Context context) {
        values = context.getSharedPreferences("cfop-session", Context.MODE_PRIVATE);
    }

    /** Only the session's own keys, as on iOS. */
    static boolean isKey(String key) {
        return key != null && key.startsWith("sb-") && key.length() < 256;
    }

    private SecretKey key(boolean make) throws GeneralSecurityException {
        try {
            KeyStore store = KeyStore.getInstance(STORE);
            store.load(null);
            SecretKey key = null;
            try {
                key = (SecretKey) store.getKey(KEY, null);
            } catch (UnrecoverableKeyException lost) {
                // It will never read again: a new one, and the session signs in anew.
                store.deleteEntry(KEY);
            }
            if (key != null || !make) return key;
        } catch (java.io.IOException error) {
            throw new GeneralSecurityException(error);
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        generator.init(
            new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return generator.generateKey();
    }

    /** The value, or null when there is none. One that can no longer be read (its key is gone) is none: signed out. */
    synchronized String get(String name) throws GeneralSecurityException {
        String kept = values.getString(name, null);
        if (kept == null) return null;
        try {
            byte[] bytes = Base64.decode(kept, Base64.NO_WRAP);
            SecretKey key = key(false);
            if (key != null && bytes.length > IV) {
                Cipher cipher = Cipher.getInstance(CIPHER);
                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, bytes, 0, IV));
                cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
                return new String(cipher.doFinal(bytes, IV, bytes.length - IV), StandardCharsets.UTF_8);
            }
        } catch (javax.crypto.AEADBadTagException | java.security.InvalidKeyException | IllegalArgumentException unreadable) {
            // Below. Any other failure (the Keystore busy) is thrown, and the value kept for the next try.
        }
        remove(name);
        return null;
    }

    synchronized void set(String name, String value) throws GeneralSecurityException {
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        byte[] sealed = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        byte[] bytes = Arrays.copyOf(iv, iv.length + sealed.length);
        System.arraycopy(sealed, 0, bytes, iv.length, sealed.length);
        if (!values.edit().putString(name, Base64.encodeToString(bytes, Base64.NO_WRAP)).commit()) {
            throw new GeneralSecurityException("not written");
        }
    }

    synchronized void remove(String name) {
        values.edit().remove(name).commit();
    }
}
