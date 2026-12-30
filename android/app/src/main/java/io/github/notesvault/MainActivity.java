package io.github.notesvault;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.JsPromptResult;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * The sign-in screen, and behind it the web app of the chosen server. Kept on the device: the server, the email, and the
 * session's cookie. The password only when the user wants to sign in with a fingerprint, see {@link Fingerprint}.
 */
public class MainActivity extends Activity {
    private static final int FILES = 1;
    private static final int MICROPHONE = 2;
    private static final int NOTIFICATIONS = 3;
    /** The oldest browser engine that the web app is made for */
    private static final int WEBVIEW_WANTED = 111;
    /** With a fingerprint turned on, the app asks for it again after this time out of sight. */
    private static final long AWAY_MS = 5 * 60_000;

    private final ExecutorService background = Executors.newSingleThreadExecutor();
    private SharedPreferences settings;
    private Downloads downloads;

    private View login;
    private View problem;
    private FrameLayout webArea;
    private EditText server;
    private EditText email;
    private EditText password;
    private TextView error;
    private Button test;
    private TextView testResult;
    private Button signIn;
    private Button create;
    private Button fingerprintSignIn;
    private View lock;
    private TextView lockMessage;

    Fingerprint fingerprint;
    /** The device asks for the finger by itself only once, and after that with the button. */
    private boolean askWhenShown;
    private boolean asking;
    private long leftAt = -1;
    private Reminders reminders;
    /** The note of the reminder that was tapped, as "vault=…&note=…", until the page shows it */
    private String wanted;

    WebView web;
    AlertDialog question;
    private View fullScreen;
    private WebChromeClient.CustomViewCallback fullScreenEnd;
    private ValueCallback<Uri[]> files;
    private PermissionRequest microphone;
    /** The server whose pages are shown; null while the sign-in screen is. */
    private String origin;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        settings = getSharedPreferences("app", MODE_PRIVATE);
        downloads = new Downloads(this, background, state);
        fingerprint = newFingerprint();
        reminders = new Reminders(this);
        // Not when the app comes back from the list of recent apps.
        if (state == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) want(getIntent());
        setContentView(R.layout.main);
        login = findViewById(R.id.login);
        problem = findViewById(R.id.problem);
        webArea = findViewById(R.id.web);
        server = findViewById(R.id.server);
        email = findViewById(R.id.email);
        password = findViewById(R.id.password);
        error = findViewById(R.id.error);
        test = findViewById(R.id.test);
        testResult = findViewById(R.id.test_result);
        signIn = findViewById(R.id.sign_in);
        create = findViewById(R.id.create);
        fingerprintSignIn = findViewById(R.id.fingerprint_sign_in);
        lock = findViewById(R.id.lock);
        lockMessage = findViewById(R.id.lock_message);

        findViewById(R.id.root).setOnApplyWindowInsetsListener((view, insets) -> keepClear(view, insets));
        fitForm();
        test.setOnClickListener(v -> testServer());
        signIn.setOnClickListener(v -> connect(false));
        create.setOnClickListener(v -> connect(true));
        fingerprintSignIn.setOnClickListener(v -> signInWithFingerprint());
        findViewById(R.id.unlock).setOnClickListener(v -> unlock());
        findViewById(R.id.use_password).setOnClickListener(v -> showLogin(null));
        password.setOnEditorActionListener((v, action, event) -> {
            if (action != EditorInfo.IME_ACTION_GO && (event == null || event.getAction() != KeyEvent.ACTION_DOWN)) return false;
            connect(false);
            return true;
        });
        findViewById(R.id.retry).setOnClickListener(v -> open(origin, "/"));
        findViewById(R.id.change_server).setOnClickListener(v -> {
            // The server cannot do it now.
            CookieManager.getInstance().removeAllCookies(null);
            showLogin(null);
        });

        server.setText(settings.getString("server", ""));
        email.setText(settings.getString("email", ""));
        if (!settings.getBoolean("signedIn", false)) showLogin(null);
        else if (fingerprint.isOn()) lock();
        else open(settings.getString("server", ""), "/");
    }

    Fingerprint newFingerprint() {
        return new Fingerprint(this, settings);
    }

    /** The bars of the system and the keyboard must not cover anything. */
    private WindowInsets keepClear(View view, WindowInsets insets) {
        if (fullScreen != null) {
            view.setPadding(0, 0, 0, 0);
        } else if (Build.VERSION.SDK_INT >= 30) {
            Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(i.left, i.top, i.right, i.bottom);
        } else {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
        }
        // Done here: the page must not make room for them a second time.
        return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
    }

    /** On a tablet, the form does not get wider than it is easy to read. */
    private void fitForm() {
        View form = findViewById(R.id.form);
        login.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            float dp = getResources().getDisplayMetrics().density;
            int side = Math.max((int) (24 * dp), (int) (r - l - 420 * dp) / 2);
            if (form.getPaddingLeft() != side) form.post(() -> form.setPadding(side, form.getPaddingTop(), side, form.getPaddingBottom()));
        });
    }

    // ---------- signing in ----------

    private void showLogin(String message) {
        origin = null;
        reminders.forget();
        settings.edit().putBoolean("signedIn", false).apply();
        closeWeb();
        problem.setVisibility(View.GONE);
        lock.setVisibility(View.GONE);
        login.setVisibility(View.VISIBLE);
        showFingerprint();
        password.setText("");
        testResult.setVisibility(View.GONE);
        paint(getColor(R.color.background));
        busy(false);
        say(message);
        View first = server.length() == 0 ? server : email.length() == 0 ? email : password;
        first.requestFocus();
    }

    /** Only asks whether a Quanta server answers. Nothing but the address is used, and nothing is kept. */
    private void testServer() {
        String address = server.getText().toString().trim();
        say(null);
        if (address.isEmpty()) {
            tested(getString(R.string.test_no_address), false);
            return;
        }
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(server.getWindowToken(), 0);
        testResult.setVisibility(View.GONE);
        busy(true);
        signIn.setText(R.string.sign_in);
        test.setText(R.string.testing);
        background.execute(() -> {
            String message;
            boolean good = false;
            try {
                ServerClient.Server found = ServerClient.find(address);
                message = getString(found.needsSetup ? R.string.test_new : found.isEncrypted() ? R.string.test_encrypted : R.string.test_unencrypted, found.origin);
                good = true;
            } catch (ServerClient.Problem e) {
                message = explain(e);
            }
            String result = message;
            boolean connected = good;
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                busy(false);
                tested(result, connected);
            });
        });
    }

    private void tested(String message, boolean good) {
        testResult.setText(message);
        testResult.setTextColor(getColor(good ? R.color.good : R.color.error));
        testResult.setVisibility(View.VISIBLE);
    }

    private void say(String message) {
        error.setText(message);
        error.setVisibility(message == null ? View.GONE : View.VISIBLE);
    }

    private void busy(boolean busy) {
        for (View v : new View[] {server, test, email, password, signIn, create, fingerprintSignIn}) v.setEnabled(!busy);
        signIn.setAlpha(busy ? 0.6f : 1);
        signIn.setText(busy ? R.string.connecting : R.string.sign_in);
        test.setText(R.string.test);
    }

    private void connect(boolean newAccount) {
        String address = server.getText().toString().trim();
        String who = email.getText().toString().trim();
        String secret = password.getText().toString();
        if (address.isEmpty()) {
            say(getString(R.string.fill_in));
            return;
        }
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(password.getWindowToken(), 0);
        say(null);
        testResult.setVisibility(View.GONE);
        busy(true);
        work(() -> {
            ServerClient.Server found = ServerClient.find(address);
            runOnUiThread(() -> found(found, who, secret, newAccount));
        });
    }

    private void found(ServerClient.Server found, String who, String secret, boolean newAccount) {
        if (isDestroyed()) return;
        // Asked once for each server.
        if (!found.isEncrypted() && !found.origin.equals(settings.getString("unencrypted", null))) {
            ask(R.string.unencrypted_title, getString(R.string.unencrypted, found.origin), () -> {
                settings.edit().putString("unencrypted", found.origin).apply();
                found(found, who, secret, newAccount);
            });
            return;
        }
        if (found.needsSetup) {
            ask(R.string.setup_title, getString(R.string.setup), () -> {
                remember(found.origin, who, false);
                open(found.origin, "/setup");
            });
            return;
        }
        if (who.isEmpty() || secret.isEmpty()) {
            busy(false);
            say(getString(R.string.fill_in));
            return;
        }
        if (newAccount) {
            repeatPassword(who, secret, () -> work(() -> {
                ServerClient.register(found.origin, who, secret);
                enter(found.origin, who, secret);
            }));
            return;
        }
        work(() -> enter(found.origin, who, secret));
    }

    private void enter(String at, String who, String secret) throws ServerClient.Problem {
        List<String> cookies = ServerClient.signIn(at, who, secret);
        runOnUiThread(() -> signedIn(at, who, secret, cookies));
    }

    /** A new password is typed twice: nobody would know one with a typing mistake. */
    private void repeatPassword(String who, String secret, Runnable same) {
        AlertDialog dialog = passwordDialog(R.string.repeat_title, getString(R.string.repeat_password, who));
        dialog.setOnCancelListener(d -> busy(false));
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v -> dialog.cancel());
        EditText input = dialog.findViewById(R.id.confirm_password);
        TextView wrong = dialog.findViewById(R.id.confirm_error);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            if (!input.getText().toString().equals(secret)) {
                wrong.setText(R.string.passwords_differ);
                wrong.setVisibility(View.VISIBLE);
                return;
            }
            dialog.dismiss();
            same.run();
        });
    }

    /** Asks for a password. What "Continue" does is set afterwards: with a listener of the builder, the dialog closes by itself. */
    private AlertDialog passwordDialog(int title, String text) {
        View content = getLayoutInflater().inflate(R.layout.password, null);
        ((TextView) content.findViewById(R.id.confirm_text)).setText(text);
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle(title)
                .setView(content)
                .setPositiveButton(R.string.go_on, null)
                .setNegativeButton(R.string.cancel, null)
                .show();
        question = dialog;
        EditText input = content.findViewById(R.id.confirm_password);
        input.setOnEditorActionListener((v, action, event) -> {
            if (action == EditorInfo.IME_ACTION_DONE) dialog.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
            return action == EditorInfo.IME_ACTION_DONE;
        });
        input.requestFocus();
        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE);
        return dialog;
    }

    /** "secret" is null when the fingerprint already gave it. */
    private void signedIn(String from, String who, String secret, List<String> cookies) {
        if (isDestroyed()) return;
        CookieManager jar = CookieManager.getInstance();
        jar.setAcceptCookie(true);
        for (String cookie : cookies) jar.setCookie(from, cookie);
        jar.flush();
        // A cookie for HTTPS only is thrown away when there is none.
        if (jar.getCookie(from) == null) {
            busy(false);
            say(getString(R.string.problem_cookie));
            return;
        }
        remember(from, who, true);
        // It stays on, for the account and the password that were typed now.
        if (secret == null || !fingerprint.isOn()) {
            open(from, "/");
            return;
        }
        fingerprint.keep(new Fingerprint.Account(from, who, secret), () -> {
            if (isDestroyed()) return;
            hideFromRecents();
            open(from, "/");
        }, message -> {
            if (isDestroyed()) return;
            Toast.makeText(this, message == null ? getString(R.string.fingerprint_not_on) : message, Toast.LENGTH_LONG).show();
            open(from, "/");
        });
    }

    // ---------- fingerprint ----------

    private void showFingerprint() {
        fingerprintSignIn.setVisibility(fingerprint.isOn() ? View.VISIBLE : View.GONE);
        hideFromRecents();
    }

    /** The switch in the settings of the web app. */
    private void fingerprintSwitched(boolean on, String who) {
        if (!on) {
            fingerprint.forget();
            hideFromRecents();
            tellPage();
        } else if (fingerprint.status() == Fingerprint.Status.READY) {
            askPassword(who);
        } else {
            tellPage();
            Toast.makeText(this, R.string.fingerprint_not_set_up, Toast.LENGTH_LONG).show();
        }
    }

    /** It is needed for signing in later, and the app does not have it. */
    private void askPassword(String who) {
        String at = origin;
        AlertDialog dialog = passwordDialog(R.string.fingerprint_turn_on, getString(R.string.fingerprint_password, who));
        EditText input = dialog.findViewById(R.id.confirm_password);
        TextView wrong = dialog.findViewById(R.id.confirm_error);
        Button next = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        next.setOnClickListener(v -> {
            String secret = input.getText().toString();
            if (secret.isEmpty()) return;
            wrong.setVisibility(View.GONE);
            next.setEnabled(false);
            background.execute(() -> {
                String message = null;
                try {
                    ServerClient.signIn(at, who, secret);
                } catch (ServerClient.Problem e) {
                    message = e.kind == ServerClient.Kind.CREDENTIALS ? getString(R.string.wrong_password) : explain(e);
                }
                String result = message;
                runOnUiThread(() -> {
                    if (isDestroyed() || !dialog.isShowing()) return;
                    if (result != null) {
                        next.setEnabled(true);
                        wrong.setText(result);
                        wrong.setVisibility(View.VISIBLE);
                        return;
                    }
                    dialog.dismiss();
                    fingerprint.keep(new Fingerprint.Account(at, who, secret), () -> {
                        if (isDestroyed()) return;
                        hideFromRecents();
                        tellPage();
                    }, problem -> {
                        if (isDestroyed()) return;
                        tellPage();
                        if (problem != null) Toast.makeText(this, problem, Toast.LENGTH_LONG).show();
                    });
                });
            });
        });
    }

    /** The settings of the web app show a switch when there is a sensor. */
    private void tellPage() {
        if (web == null || !isOurs(web.getUrl())) return;
        Fingerprint.Status status = fingerprint.status();
        String state = fingerprint.isOn() ? "on" : status == Fingerprint.Status.READY ? "off" : status == Fingerprint.Status.NOT_SET_UP ? "notSetUp" : "none";
        web.evaluateJavascript("window.quantaApp={fingerprint:'" + state + "',reminders:'" + (reminders.isOn() ? "on" : "off") + "'};window.dispatchEvent(new Event('quanta:app'))", null);
    }

    // ---------- reminders ----------

    private void turnRemindersOn() {
        if (reminders.isAllowed()) {
            reminders.turnOn();
            tellPage();
            fetchReminders();
        } else if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATIONS);
        } else {
            noNotifications();
        }
    }

    private void noNotifications() {
        tellPage();
        Toast.makeText(this, R.string.no_notifications, Toast.LENGTH_LONG).show();
    }

    private void fetchReminders() {
        if (reminders.isOn()) background.execute(reminders::fetch);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        want(intent);
        showWanted();
    }

    private void want(Intent intent) {
        String vault = intent.getStringExtra(Reminders.VAULT);
        String note = intent.getStringExtra(Reminders.NOTE);
        if (vault == null || vault.isEmpty() || note == null || note.isEmpty()) return;
        wanted = Reminders.VAULT + "=" + Uri.encode(vault) + "&" + Reminders.NOTE + "=" + Uri.encode(note);
    }

    /** In a page that is open already. It is asked first, so that nothing that is being written gets lost. */
    private void showWanted() {
        if (wanted == null || web == null || origin == null || isLocked()) return;
        String address = wanted;
        wanted = null;
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('quanta:open',{cancelable:true,detail:" + JSONObject.quote(address) + "}))", unhandled -> {
            if (web != null && origin != null && !"false".equals(unhandled)) web.loadUrl(origin + "/?" + address);
        });
    }

    private void signInWithFingerprint() {
        say(null);
        testResult.setVisibility(View.GONE);
        busy(true);
        fingerprint.open(R.string.fingerprint_sign_in, account -> {
            if (isDestroyed()) return;
            work(() -> {
                try {
                    List<String> cookies = ServerClient.signIn(account.server, account.email, account.password);
                    runOnUiThread(() -> signedIn(account.server, account.email, null, cookies));
                } catch (ServerClient.Problem e) {
                    if (e.kind != ServerClient.Kind.CREDENTIALS) throw e;
                    // The password was changed since.
                    runOnUiThread(() -> {
                        if (isDestroyed()) return;
                        fingerprint.forget();
                        showLogin(getString(R.string.fingerprint_password_changed));
                    });
                }
            });
        }, message -> {
            if (isDestroyed()) return;
            busy(false);
            say(message);
        }, () -> showLogin(getString(R.string.fingerprint_useless)));
    }

    /** Covers the notes until the finger is recognised. The page behind stays as it is. */
    private void lock() {
        leaveFullScreen();
        if (question != null) question.dismiss();
        login.setVisibility(View.GONE);
        webArea.setVisibility(View.INVISIBLE);
        lockMessage.setVisibility(View.GONE);
        lock.setVisibility(View.VISIBLE);
        paint(getColor(R.color.background));
        hideFromRecents();
        askWhenShown = true;
    }

    private boolean isLocked() {
        return lock.getVisibility() == View.VISIBLE;
    }

    private void unlock() {
        if (asking) return;
        asking = true;
        lockMessage.setVisibility(View.GONE);
        fingerprint.open(R.string.fingerprint_unlock, account -> {
            asking = false;
            if (isDestroyed() || !isLocked()) return;
            lock.setVisibility(View.GONE);
            if (web == null) {
                open(settings.getString("server", ""), "/");
            } else {
                webArea.setVisibility(View.VISIBLE);
                matchBars();
                showWanted();
            }
        }, message -> {
            asking = false;
            if (isDestroyed() || message == null) return;
            lockMessage.setText(message);
            lockMessage.setVisibility(View.VISIBLE);
        }, () -> {
            asking = false;
            showLogin(getString(R.string.fingerprint_useless));
        });
    }

    /** The list of recent apps shows no picture of the notes when they are behind a fingerprint. */
    private void hideFromRecents() {
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!fingerprint.isOn());
    }

    private void remember(String from, String who, boolean signedIn) {
        settings.edit().putString("server", from).putString("email", who).putBoolean("signedIn", signedIn).apply();
        server.setText(from);
        email.setText(who);
    }

    private interface Task {
        void run() throws ServerClient.Problem;
    }

    private void work(Task task) {
        background.execute(() -> {
            try {
                task.run();
            } catch (ServerClient.Problem e) {
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    busy(false);
                    say(explain(e));
                });
            }
        });
    }

    private String explain(ServerClient.Problem e) {
        switch (e.kind) {
            case ADDRESS: return getString(R.string.problem_address);
            case UNREACHABLE: return getString(R.string.problem_unreachable);
            case CERTIFICATE: return getString(R.string.problem_certificate);
            case NOT_NOTES_VAULT: return getString(R.string.problem_not_notes_vault);
            case CREDENTIALS: return getString(R.string.problem_credentials);
            case LOCKED: return getString(R.string.problem_locked);
            case NOT_ALLOWED: return getString(R.string.problem_not_allowed);
            default: return getString(R.string.problem_server, e.getMessage());
        }
    }

    private void ask(int title, String message, Runnable yes) {
        question = new AlertDialog.Builder(this)
                .setTitle(title)
                .setMessage(message)
                .setPositiveButton(R.string.go_on, (d, w) -> yes.run())
                .setNegativeButton(R.string.cancel, (d, w) -> busy(false))
                .setOnCancelListener(d -> busy(false))
                .show();
    }

    // ---------- the web app ----------

    private void open(String at, String path) {
        origin = at;
        login.setVisibility(View.GONE);
        problem.setVisibility(View.GONE);
        webArea.setVisibility(View.VISIBLE);
        if (web == null) web = newWeb();
        web.loadUrl(at + (path.equals("/") && wanted != null ? "/?" + wanted : path));
        if (path.equals("/")) wanted = null;
        fetchReminders();
    }

    private void showProblem(String message) {
        ((TextView) findViewById(R.id.problem_text)).setText(message);
        paint(getColor(R.color.background));
        problem.setVisibility(View.VISIBLE);
    }

    private void closeWeb() {
        webArea.setVisibility(View.GONE);
        leaveFullScreen();
        if (web == null) return;
        webArea.removeView(web);
        web.destroy();
        web = null;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView newWeb() {
        WebView view = new WebView(this);
        view.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        view.setBackgroundColor(getColor(R.color.background));
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // The size of the text is a setting of Quanta, and a larger one here would break its bars.
        s.setTextZoom(100);
        view.setWebViewClient(new Pages());
        view.setWebChromeClient(new Chrome());
        view.setDownloadListener((url, agent, disposition, type, length) -> {
            if (url.startsWith("blob:") && isOurs(url.substring(5))) downloads.fromPage(view, url, type);
            else if (isOurs(url)) downloads.fromServer(url, disposition, type);
            else openOutside(Uri.parse(url));
        });
        webArea.addView(view);
        PackageInfo engine = WebView.getCurrentWebViewPackage();
        int version = engine == null ? 0 : major(engine.versionName);
        if (version > 0 && version < WEBVIEW_WANTED) Toast.makeText(this, getString(R.string.old_webview, version), Toast.LENGTH_LONG).show();
        return view;
    }

    private static int major(String version) {
        try {
            return Integer.parseInt(version.split("\\.")[0]);
        } catch (RuntimeException e) {
            return 0;
        }
    }

    private boolean isOurs(String url) {
        return origin != null && origin.equals(ServerClient.originOf(url));
    }

    private void openOutside(Uri uri) {
        String scheme = String.valueOf(uri.getScheme());
        if (!scheme.matches("(?i)https?|mailto|tel")) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_app, Toast.LENGTH_SHORT).show();
        }
    }

    private final class Pages extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String url = uri.toString();
            // A web page shown inside a note goes where it wants, but not into other apps.
            if (!request.isForMainFrame()) return !String.valueOf(uri.getScheme()).matches("(?i)https?|about|data|blob");
            String path = String.valueOf(uri.getPath());
            if (!isOurs(url) || path.startsWith("/s/")) {
                openOutside(uri);
                return true;
            }
            if (path.startsWith("/api/")) {
                downloads.fromServer(url, null, null);
                return true;
            }
            return false;
        }

        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            // Signed out, or the session is over: this app has a sign-in screen of its own.
            if (view != web || !isOurs(url)) return;
            String path = Uri.parse(url).getPath();
            // Also after the setup of a new server, which signs its admin in.
            if ("/".equals(path)) settings.edit().putBoolean("signedIn", true).apply();
            if ("/login".equals(path)) {
                view.post(() -> {
                    if (view == web) showLogin(getString(R.string.signed_out));
                });
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (view == web) tellPage();
            matchBars();
            view.postDelayed(MainActivity.this::matchBars, 1500);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError e) {
            if (request.isForMainFrame() && view == web) showProblem(getString(R.string.page_problem, origin, e.getDescription()));
        }

        /** A web proxy answers with a page of its own while no Quanta runs behind it. Nobody could get away from that page. */
        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && view == web) showProblem(getString(R.string.page_missing, origin, response.getStatusCode()));
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != web) return true;
            String at = origin;
            closeWeb();
            open(at, "/");
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public boolean onJsPrompt(WebView view, String url, String message, String value, JsPromptResult result) {
            // How the page talks to the app; see androidApp.ts.
            if (!message.startsWith("quanta-app:")) return false;
            result.cancel();
            if (view != web || !isOurs(url)) return true;
            if (message.equals("quanta-app:fingerprint-on")) fingerprintSwitched(true, value);
            if (message.equals("quanta-app:fingerprint-off")) fingerprintSwitched(false, value);
            if (message.equals("quanta-app:reminders-on")) turnRemindersOn();
            if (message.equals("quanta-app:reminders-off")) {
                reminders.turnOff();
                tellPage();
            }
            if (message.equals("quanta-app:reminders-changed")) fetchReminders();
            if (message.equals("quanta-app:reminders-test")) reminders.test();
            return true;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (files != null) files.onReceiveValue(null);
            files = callback;
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try {
                startActivityForResult(intent, FILES);
            } catch (ActivityNotFoundException e) {
                files = null;
                return false;
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            boolean sound = java.util.Arrays.equals(request.getResources(), new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            if (!sound || !isOurs(request.getOrigin().toString())) {
                request.deny();
            } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                request.grant(request.getResources());
            } else {
                if (microphone != null) microphone.deny();
                microphone = request;
                requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MICROPHONE);
            }
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullScreen != null) {
                callback.onCustomViewHidden();
                return;
            }
            fullScreen = view;
            fullScreenEnd = callback;
            ((ViewGroup) findViewById(R.id.root)).addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            showBars(false);
        }

        @Override
        public void onHideCustomView() {
            leaveFullScreen();
        }
    }

    // ---------- bars and full screen ----------

    private void leaveFullScreen() {
        if (fullScreen == null) return;
        View view = fullScreen;
        fullScreen = null;
        ((ViewGroup) view.getParent()).removeView(view);
        fullScreenEnd.onCustomViewHidden();
        showBars(true);
    }

    private void showBars(boolean show) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (show) bars.show(WindowInsets.Type.systemBars());
            else bars.hide(WindowInsets.Type.systemBars());
        } else if (show) {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            getWindow().getDecorView().setSystemUiVisibility(0);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN);
        }
        findViewById(R.id.root).requestApplyInsets();
        if (show) matchBars();
    }

    /** Gives the system's bars the colour of the theme that is chosen in the web app. */
    private void matchBars() {
        if (web == null || origin == null || isLocked() || problem.getVisibility() == View.VISIBLE) return;
        web.evaluateJavascript("(function(){var c=getComputedStyle(document.body).backgroundColor.match(/[\\d.]+/g);"
                + "return c&&c.length==3?c.map(Number).map(Math.round).join():''})()", answer -> {
            String[] rgb = Downloads.text(answer).split(",");
            if (rgb.length == 3 && origin != null && !isLocked()) paint(Color.rgb(Integer.parseInt(rgb[0]), Integer.parseInt(rgb[1]), Integer.parseInt(rgb[2])));
        });
    }

    private void paint(int color) {
        findViewById(R.id.root).setBackgroundColor(color);
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        boolean light = Color.luminance(color) > 0.4;
        View decor = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (bars != null) bars.setSystemBarsAppearance(light ? both : 0, both);
        } else if (fullScreen == null) {
            decor.setSystemUiVisibility(light ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
        }
    }

    // ---------- the rest of the device ----------

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) matchBars();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == Downloads.REQUEST) downloads.chosen(result == RESULT_OK && data != null ? data.getData() : null);
        if (request != FILES || files == null) return;
        Uri[] chosen = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                chosen = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < chosen.length; i++) chosen[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                chosen = new Uri[] {data.getData()};
            }
        }
        files.onReceiveValue(chosen);
        files = null;
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        if (request == NOTIFICATIONS) {
            if (reminders.isAllowed()) turnRemindersOn();
            else noNotifications();
        }
        if (request != MICROPHONE || microphone == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            microphone.grant(microphone.getResources());
        } else {
            microphone.deny();
            Toast.makeText(this, R.string.no_microphone, Toast.LENGTH_LONG).show();
        }
        microphone = null;
    }

    @Override
    @SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        if (fullScreen != null) {
            leaveFullScreen();
        } else if (web == null || isLocked() || problem.getVisibility() == View.VISIBLE) {
            moveTaskToBack(true);
        } else {
            // The page closes what is open, or goes to the note before. When there is nothing to go back to, the app does.
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('notesvault:back',{cancelable:true}))", unhandled -> {
                if (!"false".equals(unhandled)) moveTaskToBack(true);
            });
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        downloads.save(state);
    }

    @Override
    protected void onStart() {
        super.onStart();
        // Also counts the time that the device sleeps.
        boolean longAway = leftAt >= 0 && SystemClock.elapsedRealtime() - leftAt >= AWAY_MS;
        leftAt = -1;
        if (longAway && origin != null && fingerprint.isOn() && !isLocked()) lock();
    }

    @Override
    protected void onResume() {
        super.onResume();
        // A fingerprint may have been added in the device's settings.
        tellPage();
        if (!askWhenShown || !isLocked()) return;
        askWhenShown = false;
        // The device refuses to ask for a window that is not there yet.
        lock.post(this::unlock);
    }

    @Override
    protected void onStop() {
        super.onStop();
        leftAt = SystemClock.elapsedRealtime();
        // The session is renewed while the app is used.
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        if (question != null) question.dismiss();
        closeWeb();
        background.shutdown();
        super.onDestroy();
    }
}
