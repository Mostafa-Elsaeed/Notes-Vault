package io.github.notesvault;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Looper;
import android.view.View;
import android.webkit.JsPromptResult;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.widget.EditText;
import android.widget.TextView;
import java.net.InetAddress;
import java.time.Duration;
import java.util.function.BooleanSupplier;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.ConscryptMode;
import org.robolectric.shadow.api.Shadow;

/** The screens, with a stand-in for the sensor and the key store. The encryption is the real one. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
@ConscryptMode(ConscryptMode.Mode.OFF)
public class FingerprintTest {
    private static SecretKey key;
    private static Fingerprint.Status status;
    private static Fingerprint.Answer waiting;
    private static Cipher cipher;

    /** Has the test answer instead of a finger. */
    public static class TestActivity extends MainActivity {
        @Override
        Fingerprint newFingerprint() {
            return new Fingerprint(this, getSharedPreferences("app", MODE_PRIVATE)) {
                @Override Status status() { return status; }
                @Override SecretKey savedKey() { return key; }
                @Override void deleteKey() { key = null; }
                @Override SecretKey newKey() throws java.security.GeneralSecurityException {
                    return key = KeyGenerator.getInstance("AES").generateKey();
                }
                @Override void ask(int title, String who, Cipher c, Answer answer) {
                    cipher = c;
                    waiting = answer;
                }
            };
        }
    }

    private MockWebServer server;
    private String url;
    private String password = "Right-1!";
    private ActivityController<TestActivity> app;

    @Before
    public void start() throws Exception {
        key = null;
        waiting = null;
        status = Fingerprint.Status.READY;
        server = new MockWebServer();
        server.setDispatcher(new Dispatcher() {
            @Override
            public MockResponse dispatch(RecordedRequest request) {
                if (request.getRequestUrl() == null) return new MockResponse().setResponseCode(400);
                if (request.getPath().startsWith("/api/auth/options")) return new MockResponse().setBody("{\"allowRegistration\":true,\"needsSetup\":false}");
                try {
                    boolean right = new JSONObject(request.getBody().readUtf8()).getString("password").equals(password);
                    return right ? new MockResponse().addHeader("Set-Cookie", "notesvault.auth=abc; path=/") : new MockResponse().setResponseCode(401).setBody("{}");
                } catch (org.json.JSONException e) {
                    return new MockResponse().setResponseCode(400);
                }
            }
        });
        server.start(InetAddress.getByName("127.0.0.1"), 0);
        url = "http://127.0.0.1:" + server.getPort();
        settings().edit().putString("unencrypted", url).commit();
        launch();
    }

    @After
    public void stop() throws Exception {
        server.shutdown();
    }

    private static SharedPreferences settings() {
        return RuntimeEnvironment.getApplication().getSharedPreferences("app", Context.MODE_PRIVATE);
    }

    private void launch() {
        app = Robolectric.buildActivity(TestActivity.class).setup();
        idle();
    }

    /** What the page of a proxy looks like to the app while no Quanta runs behind it. */
    private void answers(int status, boolean mainFrame) {
        WebResourceRequest request = (WebResourceRequest) java.lang.reflect.Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[] {WebResourceRequest.class},
                (proxy, method, arguments) -> method.getName().equals("isForMainFrame") ? mainFrame : null);
        shadowOf(app.get().web).getWebViewClient().onReceivedHttpError(app.get().web, request,
                new WebResourceResponse("text/plain", "utf-8", status, "Error", java.util.Map.of(), null));
        idle();
    }

    @Test
    public void aServerWithoutQuantaDoesNotTrapTheUser() throws Exception {
        type("Right-1!");
        press(R.id.sign_in);
        until("signed in", () -> app.get().web != null);
        answers(404, false);
        assertFalse("a picture that is missing is no problem", shows(R.id.problem));

        answers(404, true);
        assertTrue(shows(R.id.problem));
        assertTrue(this.<TextView>view(R.id.problem_text).getText().toString().contains("404"));
        press(R.id.retry);
        assertFalse("tries again", shows(R.id.problem));

        answers(502, true);
        press(R.id.change_server);
        assertTrue(shows(R.id.login));
        assertFalse(settings().getBoolean("signedIn", true));
        assertNull("signed out here too", android.webkit.CookieManager.getInstance().getCookie(url));
    }

    private static void idle() {
        shadowOf(Looper.getMainLooper()).idle();
    }

    private static void until(String what, BooleanSupplier done) throws Exception {
        for (int i = 0; i < 200 && !done.getAsBoolean(); i++) {
            Thread.sleep(25);
            idle();
        }
        assertTrue("Waited too long: " + what, done.getAsBoolean());
    }

    private <T extends View> T view(int id) {
        return app.get().findViewById(id);
    }

    private boolean shows(int id) {
        return view(id).getVisibility() == View.VISIBLE;
    }

    private void press(int id) {
        view(id).performClick();
        idle();
    }

    private void type(String secret) {
        this.<EditText>view(R.id.server).setText(url);
        this.<EditText>view(R.id.email).setText("a@example.test");
        this.<EditText>view(R.id.password).setText(secret);
        press(R.id.sign_in);
    }

    @Test
    public void A_new_account_needs_the_same_password_twice() throws Exception {
        this.<EditText>view(R.id.server).setText(url);
        this.<EditText>view(R.id.email).setText("new@example.test");
        this.<EditText>view(R.id.password).setText(password);
        press(R.id.create);
        until("the question", () -> app.get().question != null);
        AlertDialog dialog = app.get().question;

        dialog.<EditText>findViewById(R.id.confirm_password).setText("Rihgt-1!");
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
        idle();
        assertTrue(dialog.isShowing());
        assertEquals(View.VISIBLE, dialog.findViewById(R.id.confirm_error).getVisibility());
        for (int i = server.getRequestCount(); i > 0; i--) assertFalse(server.takeRequest().getPath().contains("register"));

        dialog.<EditText>findViewById(R.id.confirm_password).setText(password);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
        until("signed in", () -> settings().getBoolean("signedIn", false));
        assertFalse(dialog.isShowing());
        assertTrue(server.takeRequest().getPath().contains("register"));
    }

    @Test
    public void Cancelling_a_new_account_gives_the_form_back() throws Exception {
        this.<EditText>view(R.id.server).setText(url);
        this.<EditText>view(R.id.email).setText("new@example.test");
        this.<EditText>view(R.id.password).setText(password);
        press(R.id.create);
        until("the question", () -> app.get().question != null);
        app.get().question.getButton(AlertDialog.BUTTON_NEGATIVE).performClick();
        idle();
        assertFalse(app.get().question.isShowing());
        assertTrue(view(R.id.create).isEnabled());
    }

    private static void finger() {
        Fingerprint.Answer answer = waiting;
        waiting = null;
        answer.recognised(cipher);
        idle();
    }

    /** What the web app does with its switch. */
    private void flip(boolean on, String from) {
        android.webkit.WebView web = app.get().web;
        shadowOf(web).getWebChromeClient().onJsPrompt(web, from, "quanta-app:fingerprint-" + (on ? "on" : "off"), "a@example.test",
                Shadow.newInstanceOf(JsPromptResult.class));
        idle();
    }

    private void confirm(String secret) {
        app.get().question.<EditText>findViewById(R.id.confirm_password).setText(secret);
        app.get().question.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
        idle();
    }

    private void signIn() throws Exception {
        type(password);
        until("the notes", () -> app.get().web != null);
        assertNull("not asked for without the switch", waiting);
    }

    private void turnOn() throws Exception {
        signIn();
        flip(true, url + "/");
        confirm(password);
        until("the question for the finger", () -> waiting != null);
        finger();
        assertTrue(app.get().fingerprint.isOn());
        assertTold("on");
    }

    private void assertTold(String state) {
        String script = shadowOf(app.get().web).getLastEvaluatedJavascript();
        assertTrue(script, script.contains("{fingerprint:'" + state + "',reminders:'off'}"));
    }

    private void signOut() {
        app.get().web.getWebViewClient().doUpdateVisitedHistory(app.get().web, url + "/login", false);
        idle();
        assertTrue(shows(R.id.login));
    }

    @Test
    public void signsInWithTheFingerAfterSigningOut() throws Exception {
        assertFalse(shows(R.id.fingerprint_sign_in));
        turnOn();
        assertFalse("the password cannot be read", settings().getAll().toString().contains(password));
        signOut();
        press(R.id.fingerprint_sign_in);
        finger();
        until("the notes", () -> app.get().web != null);
        assertFalse(shows(R.id.login));
    }

    @Test
    public void opensOnlyWithTheFinger() throws Exception {
        turnOn();
        app.pause().stop().destroy();
        launch();
        assertTrue(shows(R.id.lock));
        assertNull("nothing is loaded before", app.get().web);
        waiting.stopped("Too many tries");
        waiting = null;
        assertTrue(shows(R.id.lock));
        assertEquals("Too many tries", this.<TextView>view(R.id.lock_message).getText().toString());
        press(R.id.unlock);
        finger();
        assertFalse(shows(R.id.lock));
        assertEquals(url + "/", shadowOf(app.get().web).getLastLoadedUrl());
    }

    @Test
    public void locksAfterAWhileAndKeepsThePage() throws Exception {
        turnOn();
        View page = app.get().web;
        app.pause().stop();
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMinutes(1));
        app.restart().resume();
        idle();
        assertFalse("not after a minute", shows(R.id.lock));
        app.pause().stop();
        long before = android.os.SystemClock.elapsedRealtime();
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMinutes(6));
        assertEquals("the clock of the test", 360_000, android.os.SystemClock.elapsedRealtime() - before, 5_000);
        app.restart().resume();
        idle();
        assertTrue(shows(R.id.lock));
        assertFalse("the notes are hidden", shows(R.id.web));
        finger();
        assertTrue(shows(R.id.web));
        assertEquals(page, app.get().web);
    }

    @Test
    public void thePasswordIsAlwaysAWayIn() throws Exception {
        turnOn();
        app.pause().stop().destroy();
        launch();
        press(R.id.use_password);
        assertTrue(shows(R.id.login));
        app.pause().stop().destroy();
        launch();
        assertTrue("and going round it does not open the notes", shows(R.id.login));
    }

    @Test
    public void asksForThePasswordWhenTheFingerprintsChanged() throws Exception {
        turnOn();
        app.pause().stop().destroy();
        key = null;
        launch();
        assertTrue(shows(R.id.login));
        assertFalse(shows(R.id.fingerprint_sign_in));
        assertEquals(app.get().getString(R.string.fingerprint_useless), this.<TextView>view(R.id.error).getText().toString());
    }

    @Test
    public void forgetsAPasswordThatWasChanged() throws Exception {
        turnOn();
        signOut();
        password = "Another-1!";
        press(R.id.fingerprint_sign_in);
        finger();
        until("the message", () -> shows(R.id.error));
        assertEquals(app.get().getString(R.string.fingerprint_password_changed), this.<TextView>view(R.id.error).getText().toString());
        assertFalse(app.get().fingerprint.isOn());
    }

    @Test
    public void isOffAtFirst() throws Exception {
        signIn();
        app.pause().stop().destroy();
        launch();
        assertFalse(shows(R.id.lock));
        assertTrue(app.get().web != null);
    }

    @Test
    public void needsTheRightPassword() throws Exception {
        signIn();
        flip(true, url + "/");
        confirm("Wrong-1!");
        AlertDialog dialog = app.get().question;
        until("the message", () -> dialog.findViewById(R.id.confirm_error).getVisibility() == View.VISIBLE);
        assertNull(waiting);
        assertFalse(app.get().fingerprint.isOn());
        confirm(password);
        until("the question for the finger", () -> waiting != null);
        waiting.stopped(null);
        assertFalse("nor without the finger", app.get().fingerprint.isOn());
        assertTold("off");
    }

    @Test
    public void theSwitchTurnsItOff() throws Exception {
        turnOn();
        flip(false, url + "/");
        assertFalse(settings().contains("sealed"));
        assertNull(key);
        assertTold("off");
        signOut();
        assertFalse(shows(R.id.fingerprint_sign_in));
    }

    @Test
    public void otherSitesCannotSwitchIt() throws Exception {
        turnOn();
        flip(false, "https://evil.test/");
        assertTrue(app.get().fingerprint.isOn());
    }

    @Test
    public void staysOnWhenThePasswordIsTyped() throws Exception {
        turnOn();
        signOut();
        type(password);
        until("the question for the finger", () -> waiting != null);
        finger();
        assertTrue(app.get().fingerprint.isOn());
        assertTrue(app.get().web != null);
    }

    @Test
    public void saysWhenTheDeviceHasNone() throws Exception {
        signIn();
        status = Fingerprint.Status.NOT_SET_UP;
        flip(true, url + "/");
        assertNull(app.get().question);
        assertTold("notSetUp");
        status = Fingerprint.Status.NONE;
        app.pause().resume();
        assertTold("none");
    }
}
