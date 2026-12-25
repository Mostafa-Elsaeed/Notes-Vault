package io.github.notesvault;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.widget.EditText;
import android.widget.TextView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Goes through the app with a real server: -e server http://10.0.2.2:3000 -e email … -e password … */
@RunWith(AndroidJUnit4.class)
public class AppTest {
    private final Instrumentation device = InstrumentationRegistry.getInstrumentation();
    private final Context app = device.getTargetContext();
    private MainActivity activity;

    private String argument(String name) {
        return InstrumentationRegistry.getArguments().getString(name);
    }

    private void launch() {
        activity = (MainActivity) device.startActivitySync(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private <T> T onScreen(Supplier<T> task) {
        AtomicReference<T> result = new AtomicReference<>();
        device.runOnMainSync(() -> result.set(task.get()));
        return result.get();
    }

    private void waitFor(String what, Supplier<Boolean> condition) {
        long end = SystemClock.uptimeMillis() + 60_000;
        while (!onScreen(condition)) {
            assertTrue("Waited too long: " + what, SystemClock.uptimeMillis() < end);
            SystemClock.sleep(200);
        }
    }

    private boolean isShown(int id) {
        return activity.findViewById(id).getVisibility() == View.VISIBLE;
    }

    private String text(int id) {
        return ((TextView) activity.findViewById(id)).getText().toString();
    }

    private String js(String script) {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>("");
        device.runOnMainSync(() -> {
            if (activity.web == null) done.countDown();
            else activity.web.evaluateJavascript(script, r -> {
                result.set(r);
                done.countDown();
            });
        });
        try {
            done.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
        return result.get();
    }

    private void waitForPage(String what, String condition) {
        long end = SystemClock.uptimeMillis() + 60_000;
        while (!"true".equals(js(condition))) {
            assertTrue("Waited too long: " + what + ". The page: " + js("location.href+' '+document.body.innerText.slice(0,300)"), SystemClock.uptimeMillis() < end);
            SystemClock.sleep(300);
        }
    }

    private void signIn(String password) {
        device.runOnMainSync(() -> {
            ((EditText) activity.findViewById(R.id.server)).setText(argument("server"));
            ((EditText) activity.findViewById(R.id.email)).setText(argument("email"));
            ((EditText) activity.findViewById(R.id.password)).setText(password);
            activity.findViewById(R.id.sign_in).performClick();
        });
    }

    /** Kept by the test script. */
    private void picture(String name) throws Exception {
        SystemClock.sleep(1500);
        android.graphics.Bitmap screen = device.getUiAutomation().takeScreenshot();
        try (java.io.OutputStream out = Files.newOutputStream(new File(app.getFilesDir(), name + ".png").toPath())) {
            screen.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out);
        }
    }

    private void pen(int action, float x, float y, float pressure, long down) {
        MotionEvent.PointerProperties p = new MotionEvent.PointerProperties();
        p.toolType = MotionEvent.TOOL_TYPE_STYLUS;
        MotionEvent.PointerCoords c = new MotionEvent.PointerCoords();
        c.x = x;
        c.y = y;
        c.pressure = pressure;
        c.size = 0.1f;
        MotionEvent event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, 1, new MotionEvent.PointerProperties[] {p},
                new MotionEvent.PointerCoords[] {c}, 0, 0, 1, 1, 0, 0, InputDevice.SOURCE_STYLUS, 0);
        device.runOnMainSync(() -> activity.web.dispatchTouchEvent(event));
        SystemClock.sleep(20);
    }

    @Test
    public void signsInWorksAndSignsOut() throws Exception {
        app.getSharedPreferences("app", Context.MODE_PRIVATE).edit().clear().commit();
        launch();
        assertTrue("starts with the sign-in screen", onScreen(() -> isShown(R.id.login)));

        // The test button finds the server, and keeps nothing.
        device.runOnMainSync(() -> {
            ((EditText) activity.findViewById(R.id.server)).setText(argument("server"));
            activity.findViewById(R.id.test).performClick();
        });
        waitFor("the result of the test", () -> isShown(R.id.test_result));
        assertEquals(app.getString(R.string.test_unencrypted, argument("server")), onScreen(() -> text(R.id.test_result)));
        assertEquals("", app.getSharedPreferences("app", Context.MODE_PRIVATE).getString("server", ""));

        // Without HTTPS it asks first, once.
        signIn("wrong");
        waitFor("the question about encryption", () -> activity.question != null && activity.question.isShowing());
        device.runOnMainSync(() -> activity.question.getButton(AlertDialog.BUTTON_POSITIVE).performClick());
        waitFor("the wrong password", () -> isShown(R.id.error));
        picture("sign-in");
        assertEquals(app.getString(R.string.problem_credentials), onScreen(() -> text(R.id.error)));

        signIn(argument("password"));
        waitForPage("the workspace", "!!document.querySelector('.workspace-tab-header')");
        picture("workspace");
        assertEquals("the page is the server's", "\"" + argument("server") + "\"", js("location.origin"));
        assertTrue("the password is not kept", !app.getSharedPreferences("app", Context.MODE_PRIVATE).getAll().toString().contains(argument("password")));

        // A pen is a pen, with its pressure.
        js("window.seen=[];window.addEventListener('pointermove',e=>seen.push([e.pointerType,Math.round(e.pressure*10)/10].join()),true);0");
        long down = SystemClock.uptimeMillis();
        pen(MotionEvent.ACTION_DOWN, 300, 700, 0.3f, down);
        for (int i = 1; i < 8; i++) pen(MotionEvent.ACTION_MOVE, 300 + i * 20, 700, 0.7f, down);
        pen(MotionEvent.ACTION_UP, 460, 700, 0, down);
        waitForPage("the pen", "seen.includes('pen,0.7')");

        // A file that the page makes goes where the user says.
        File saved = new File(app.getCacheDir(), "saved.txt");
        IntentFilter filter = new IntentFilter(Intent.ACTION_CREATE_DOCUMENT);
        filter.addCategory(Intent.CATEGORY_OPENABLE);
        filter.addDataType("*/*");
        Instrumentation.ActivityMonitor chooser = device.addMonitor(filter, new Instrumentation.ActivityResult(Activity.RESULT_OK, new Intent().setData(Uri.fromFile(saved))), true);
        js("(function(){window.notesVaultFileName='Ä.txt';var a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['x'.repeat(1700000)+'end']));a.download='Ä.txt';a.click()})()");
        waitFor("the download", () -> chooser.getHits() == 1 && saved.length() == 1_700_003);
        String content = new String(Files.readAllBytes(saved.toPath()), StandardCharsets.UTF_8);
        assertTrue("the pieces are in order", content.startsWith("xxx") && content.endsWith("xend"));

        // Still signed in the next time.
        device.runOnMainSync(activity::finish);
        launch();
        assertTrue("no sign-in screen", !onScreen(() -> isShown(R.id.login)));
        waitForPage("the workspace again", "!!document.querySelector('.workspace-tab-header')");

        js("fetch('/api/auth/logout',{method:'POST'}).then(()=>location.reload());0");
        waitFor("the sign-in screen after signing out", () -> isShown(R.id.login));
        assertEquals("the server is remembered", argument("server"), onScreen(() -> text(R.id.server)));
        assertEquals("", onScreen(() -> text(R.id.password)));
    }
}
