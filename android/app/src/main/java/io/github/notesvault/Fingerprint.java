package io.github.notesvault;

import android.annotation.TargetApi;
import android.app.Activity;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.function.Consumer;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Keeps the password for signing in with a fingerprint. It is encrypted with a key that stays in the device's key store and
 * works only right after a fingerprint was recognised. Adding a fingerprint to the device makes the key useless.
 */
class Fingerprint {
    private static final String KEY = "fingerprint";
    private static final String STORE = "AndroidKeyStore";
    private static final String CIPHER = "AES/GCM/NoPadding";

    enum Status { READY, NOT_SET_UP, NONE }

    static final class Account {
        final String server;
        final String email;
        final String password;

        Account(String server, String email, String password) {
            this.server = server;
            this.email = email;
            this.password = password;
        }
    }

    /** What the user sees while the device waits for the finger. */
    interface Answer {
        void recognised(Cipher cipher);

        /** With a message, unless the user stopped it. */
        void stopped(String message);
    }

    private final Activity activity;
    private final SharedPreferences settings;

    Fingerprint(Activity activity, SharedPreferences settings) {
        this.activity = activity;
        this.settings = settings;
    }

    Status status() {
        if (Build.VERSION.SDK_INT < 29) {
            // Whether one is set up shows when the key is made.
            boolean has = Build.VERSION.SDK_INT == 28 && activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
            return has ? Status.READY : Status.NONE;
        }
        BiometricManager manager = activity.getSystemService(BiometricManager.class);
        if (manager == null) return Status.NONE;
        int answer = Build.VERSION.SDK_INT >= 30 ? manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) : manager.canAuthenticate();
        if (answer == BiometricManager.BIOMETRIC_SUCCESS) return Status.READY;
        return answer == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED ? Status.NOT_SET_UP : Status.NONE;
    }

    boolean isOn() {
        return isOn(settings);
    }

    /** Also while no screen of the app is open. */
    static boolean isOn(SharedPreferences settings) {
        return settings.contains("sealed");
    }

    void forget() {
        settings.edit().remove("sealed").remove("sealedIv").apply();
        try {
            deleteKey();
        } catch (GeneralSecurityException | java.io.IOException e) {
            // Without the encrypted password, the key opens nothing.
        }
    }

    /** Asks for the finger, and keeps the password. */
    void keep(Account account, Runnable kept, Consumer<String> failed) {
        Cipher cipher;
        try {
            cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.ENCRYPT_MODE, newKey());
        } catch (GeneralSecurityException | RuntimeException e) {
            forget();
            failed.accept(activity.getString(R.string.fingerprint_not_set_up));
            return;
        }
        ask(R.string.fingerprint_turn_on, account.email, cipher, new Answer() {
            @Override
            public void recognised(Cipher ready) {
                try {
                    String text = new JSONObject().put("server", account.server).put("email", account.email).put("password", account.password).toString();
                    byte[] sealed = ready.doFinal(text.getBytes(StandardCharsets.UTF_8));
                    settings.edit()
                            .putString("sealed", Base64.encodeToString(sealed, Base64.NO_WRAP))
                            .putString("sealedIv", Base64.encodeToString(ready.getIV(), Base64.NO_WRAP))
                            .apply();
                } catch (GeneralSecurityException | JSONException | RuntimeException e) {
                    stopped(activity.getString(R.string.fingerprint_failed));
                    return;
                }
                kept.run();
            }

            @Override
            public void stopped(String message) {
                // The new key cannot open what was kept before.
                forget();
                failed.accept(message);
            }
        });
    }

    /** Asks for the finger, and gives the account back. "useless" is called when only the password helps from now on. */
    void open(int title, Consumer<Account> opened, Consumer<String> stopped, Runnable useless) {
        Cipher cipher;
        try {
            SecretKey key = savedKey();
            if (key == null) throw new GeneralSecurityException("No key");
            cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(settings.getString("sealedIv", ""), Base64.NO_WRAP)));
        } catch (GeneralSecurityException | java.io.IOException | RuntimeException e) {
            // Also when a fingerprint was added, or all were removed.
            forget();
            useless.run();
            return;
        }
        ask(title, settings.getString("email", ""), cipher, new Answer() {
            @Override
            public void recognised(Cipher ready) {
                Account account;
                try {
                    byte[] text = ready.doFinal(Base64.decode(settings.getString("sealed", ""), Base64.NO_WRAP));
                    JSONObject o = new JSONObject(new String(text, StandardCharsets.UTF_8));
                    account = new Account(o.getString("server"), o.getString("email"), o.getString("password"));
                } catch (GeneralSecurityException | JSONException | RuntimeException e) {
                    forget();
                    useless.run();
                    return;
                }
                opened.accept(account);
            }

            @Override
            public void stopped(String message) {
                stopped.accept(message);
            }
        });
    }

    // ---------- the device ----------

    @TargetApi(28)
    void ask(int title, String who, Cipher cipher, Answer answer) {
        BiometricPrompt.Builder prompt = new BiometricPrompt.Builder(activity)
                .setTitle(activity.getString(title))
                .setSubtitle(who)
                .setNegativeButton(activity.getString(R.string.cancel), activity.getMainExecutor(), (d, w) -> answer.stopped(null));
        if (Build.VERSION.SDK_INT >= 29) prompt.setConfirmationRequired(false);
        if (Build.VERSION.SDK_INT >= 30) prompt.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        prompt.build().authenticate(new BiometricPrompt.CryptoObject(cipher), new CancellationSignal(), activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                answer.recognised(result.getCryptoObject().getCipher());
            }

            @Override
            public void onAuthenticationError(int code, CharSequence message) {
                boolean byUser = code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED;
                answer.stopped(byUser || message == null ? null : message.toString());
            }
        });
    }

    SecretKey newKey() throws GeneralSecurityException {
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        generator.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(true)
                .setInvalidatedByBiometricEnrollment(true)
                .build());
        return generator.generateKey();
    }

    SecretKey savedKey() throws GeneralSecurityException, java.io.IOException {
        KeyStore store = KeyStore.getInstance(STORE);
        store.load(null);
        return (SecretKey) store.getKey(KEY, null);
    }

    void deleteKey() throws GeneralSecurityException, java.io.IOException {
        KeyStore store = KeyStore.getInstance(STORE);
        store.load(null);
        store.deleteEntry(KEY);
    }
}
