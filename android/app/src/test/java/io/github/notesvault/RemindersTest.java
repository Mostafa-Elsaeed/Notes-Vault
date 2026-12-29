package io.github.notesvault;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.job.JobScheduler;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import java.net.InetAddress;
import java.time.Duration;
import java.util.List;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.ConscryptMode;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
@ConscryptMode(ConscryptMode.Mode.OFF)
public class RemindersTest {
    private static final long MINUTE = 60_000;

    private final Application app = RuntimeEnvironment.getApplication();
    private final SharedPreferences settings = app.getSharedPreferences("app", Context.MODE_PRIVATE);
    private final Reminders reminders = new Reminders(app);
    private MockWebServer server;
    private String url;
    private MockResponse answer;
    private String cookie;
    private long start;
    private long now;

    @Before
    public void start() throws Exception {
        server = new MockWebServer();
        server.setDispatcher(new Dispatcher() {
            @Override
            public MockResponse dispatch(RecordedRequest request) {
                if (!"/api/reminders".equals(request.getPath())) return new MockResponse().setResponseCode(404);
                cookie = request.getHeader("Cookie");
                return answer;
            }
        });
        server.start(InetAddress.getByName("127.0.0.1"), 0);
        url = "http://127.0.0.1:" + server.getPort();
        settings.edit().putString("server", url).putBoolean("signedIn", true).commit();
        CookieManager.getInstance().setCookie(url, "notesvault.auth=abc; path=/");
        start = now = 1_800_000_000_000L;
        Reminders.clock = () -> now;
    }

    @After
    public void stop() throws Exception {
        Reminders.clock = System::currentTimeMillis;
        server.shutdown();
    }

    private static JSONObject one(String title, long at) throws Exception {
        return new JSONObject().put("title", title).put("at", at).put("vaultId", "v1").put("path", "Tasks/A & B.md");
    }

    private void answers(JSONObject... list) {
        answer = new MockResponse().setBody(new JSONArray(List.of(list)).toString());
    }

    private Long nextAlarm() {
        var next = shadowOf(app.getSystemService(AlarmManager.class)).peekNextScheduledAlarm();
        return next == null ? null : next.getTriggerAtMs();
    }

    private List<Notification> shown() {
        return shadowOf(app.getSystemService(NotificationManager.class)).getAllNotifications();
    }

    private static String title(Notification n) {
        return n.extras.getString(Notification.EXTRA_TITLE);
    }

    @Test
    public void aReminderIsShownOnceAtItsTime() throws Exception {
        reminders.turnOn();
        answers(one("Second", start + 20 * MINUTE), one("First", start + 10 * MINUTE));
        reminders.fetch();
        assertEquals("notesvault.auth=abc", cookie);
        assertEquals(Long.valueOf(start + 10 * MINUTE), nextAlarm());
        reminders.showDue();
        assertTrue(shown().isEmpty());

        now += Duration.ofMinutes(10).toMillis();
        new ReminderReceiver().onReceive(app, new Intent());
        new ReminderReceiver().onReceive(app, new Intent());
        assertEquals(1, shown().size());
        assertEquals("First", title(shown().get(0)));
        assertEquals(Long.valueOf(start + 20 * MINUTE), nextAlarm());
    }

    @Test
    public void whatWasMissedIsSaidAfterARestartButNotAfterDays() throws Exception {
        reminders.turnOn();
        answers(one("Old", start + MINUTE), one("Missed", start + 20 * 60 * MINUTE));
        reminders.fetch();
        now += Duration.ofHours(24).toMillis();
        new ReminderReceiver().onReceive(app, new Intent(Intent.ACTION_BOOT_COMPLETED));
        assertEquals(1, shown().size());
        assertEquals("Missed", title(shown().get(0)));
    }

    @Test
    public void whoeverIsSignedOutGetsNone() throws Exception {
        reminders.turnOn();
        answers(one("A", start + MINUTE));
        reminders.fetch();
        assertNotNull(nextAlarm());

        answer = new MockResponse().setResponseCode(502);
        reminders.fetch();
        assertNotNull("a server that is being updated changes nothing", nextAlarm());

        answer = new MockResponse().setResponseCode(401);
        reminders.fetch();
        assertNull(nextAlarm());
        now += Duration.ofMinutes(2).toMillis();
        reminders.showDue();
        assertTrue(shown().isEmpty());
    }

    @Test
    public void turnedOffItAsksNothingAndShowsNothing() throws Exception {
        answers(one("A", start + MINUTE));
        reminders.fetch();
        assertNull(cookie);
        reminders.turnOn();
        assertEquals(1, app.getSystemService(JobScheduler.class).getAllPendingJobs().size());
        reminders.fetch();
        reminders.turnOff();
        assertFalse(reminders.isOn());
        assertNull(nextAlarm());
        assertTrue(app.getSystemService(JobScheduler.class).getAllPendingJobs().isEmpty());
    }

    @Test
    public void theLockScreenSaysNothingWhenTheNotesAreBehindAFingerprint() throws Exception {
        reminders.turnOn();
        settings.edit().putString("sealed", "x").commit();
        reminders.keep(new JSONArray().put(one("Secret", start + MINUTE)));
        now += Duration.ofMinutes(1).toMillis();
        reminders.showDue();
        Notification n = shown().get(0);
        assertEquals(Notification.VISIBILITY_PRIVATE, n.visibility);
        assertEquals("Reminder", title(n.publicVersion));
    }

    @Test
    public void aTapOpensTheNote() throws Exception {
        reminders.turnOn();
        answers();
        reminders.keep(new JSONArray().put(one("A", start + MINUTE)));
        now += Duration.ofMinutes(1).toMillis();
        reminders.showDue();
        Intent tapped = shadowOf(shown().get(0).contentIntent).getSavedIntent();
        MainActivity activity = Robolectric.buildActivity(MainActivity.class, tapped).setup().get();
        assertEquals(url + "/?vault=v1&note=Tasks%2FA%20%26%20B.md", shadowOf(activity.web).getLastLoadedUrl());
    }

    @Test
    public void aTapWithoutANoteOnlyOpensTheApp() {
        answers();
        reminders.turnOn();
        reminders.test();
        Intent tapped = shadowOf(shown().get(0).contentIntent).getSavedIntent();
        MainActivity activity = Robolectric.buildActivity(MainActivity.class, tapped).setup().get();
        assertEquals(url + "/", shadowOf(activity.web).getLastLoadedUrl());
    }
}
