package io.github.notesvault;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.text.format.DateFormat;
import android.webkit.CookieManager;
import java.util.Date;
import java.util.function.LongSupplier;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Shows the reminders of tasks. The app fetches the list from the server and sets the alarms itself, so it needs no service of
 * Google, and reminders also come while the device is offline.
 */
final class Reminders {
    static final String VAULT = "vault";
    static final String NOTE = "note";

    private static final String CHANNEL = "reminders";
    private static final int JOB = 1;
    /** The shortest time that Android allows. */
    private static final long FETCH_EVERY_MS = 15 * 60_000;
    /** What was missed while the device was off is still said within this time, as the server does it. */
    private static final long LATE_MS = 12 * 60 * 60_000;

    /** Another one in tests. */
    static LongSupplier clock = System::currentTimeMillis;

    private final Context context;
    private final SharedPreferences saved;
    private final SharedPreferences settings;

    Reminders(Context context) {
        this.context = context.getApplicationContext();
        saved = context.getSharedPreferences("reminders", Context.MODE_PRIVATE);
        settings = context.getSharedPreferences("app", Context.MODE_PRIVATE);
    }

    boolean isAllowed() {
        return context.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    boolean isOn() {
        return saved.getBoolean("on", false) && isAllowed();
    }

    void turnOn() {
        saved.edit().putBoolean("on", true).putLong("shownUntil", clock.getAsLong()).apply();
        JobInfo job = new JobInfo.Builder(JOB, new ComponentName(context, ReminderJob.class))
                .setPeriodic(FETCH_EVERY_MS)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build();
        context.getSystemService(JobScheduler.class).schedule(job);
    }

    void turnOff() {
        saved.edit().putBoolean("on", false).apply();
        context.getSystemService(JobScheduler.class).cancel(JOB);
        forget();
    }

    /** Nobody is signed in: the next one may be someone else. */
    void forget() {
        saved.edit().remove("list").apply();
        context.getSystemService(AlarmManager.class).cancel(alarm());
    }

    /** Gets the list from the server. Waits for the network. When that does not work, the old list stays. */
    void fetch() {
        String server = settings.getString("server", "");
        if (!isOn() || !settings.getBoolean("signedIn", false) || server.isEmpty()) return;
        CookieManager jar = CookieManager.getInstance();
        String cookie = jar.getCookie(server);
        if (cookie == null) return;
        try {
            ServerClient.Fetched fetched = ServerClient.reminders(server, cookie);
            // Someone may have signed out in the meantime.
            if (!isOn() || !settings.getBoolean("signedIn", false) || !server.equals(settings.getString("server", ""))) return;
            // The server renews the session now and then.
            for (String renewed : fetched.cookies) jar.setCookie(server, renewed);
            jar.flush();
            keep(fetched.list);
        } catch (ServerClient.Problem e) {
            if (e.kind == ServerClient.Kind.CREDENTIALS || e.kind == ServerClient.Kind.NOT_ALLOWED) forget();
        }
    }

    void keep(JSONArray list) {
        // The new list has only what is still to come.
        showDue();
        saved.edit().putString("list", list.toString()).apply();
        setAlarm();
    }

    /** Shows what is due since the last time, and waits for the next one. */
    synchronized void showDue() {
        if (!isOn()) return;
        long now = clock.getAsLong();
        // The clock may have been set back.
        long since = Math.max(Math.min(saved.getLong("shownUntil", now), now), now - LATE_MS);
        JSONArray list = list();
        for (int i = 0; i < list.length(); i++) {
            JSONObject one = list.optJSONObject(i);
            long at = one == null ? 0 : one.optLong("at");
            if (at > since && at <= now) show(one.optString("title"), at, one.optString("vaultId"), one.optString("path"));
        }
        saved.edit().putLong("shownUntil", now).apply();
        setAlarm();
    }

    private void setAlarm() {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        long now = clock.getAsLong();
        long next = Long.MAX_VALUE;
        JSONArray list = list();
        for (int i = 0; i < list.length(); i++) {
            JSONObject one = list.optJSONObject(i);
            if (one != null && one.optLong("at") > now) next = Math.min(next, one.optLong("at"));
        }
        if (next == Long.MAX_VALUE) {
            alarms.cancel(alarm());
        } else if (Build.VERSION.SDK_INT >= 31 && !alarms.canScheduleExactAlarms()) {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm());
        } else {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm());
        }
    }

    private PendingIntent alarm() {
        Intent intent = new Intent(context, ReminderReceiver.class);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private JSONArray list() {
        try {
            return new JSONArray(saved.getString("list", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    void test() {
        show(context.getString(R.string.reminder_test), 0, "", "");
    }

    private void show(String title, long at, String vault, String note) {
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL, context.getString(R.string.reminders), NotificationManager.IMPORTANCE_HIGH));
        String id = vault + "/" + at + "/" + title;
        // The address only makes the intents different from each other.
        Intent open = new Intent(context, MainActivity.class).setData(Uri.fromParts("reminder", id, null)).putExtra(VAULT, vault).putExtra(NOTE, note);
        Notification.Builder builder = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_reminder)
                .setColor(context.getColor(R.color.accent))
                .setContentTitle(title)
                .setStyle(new Notification.BigTextStyle())
                .setCategory(Notification.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        if (at > 0) builder.setContentText(DateFormat.getTimeFormat(context).format(new Date(at))).setWhen(at).setShowWhen(true);
        // Whoever protects the notes with a fingerprint does not want them on the lock screen.
        if (Fingerprint.isOn(settings)) {
            Notification hidden = new Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_reminder).setContentTitle(context.getString(R.string.reminder)).build();
            builder.setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(hidden);
        }
        notifications.notify(id, 0, builder.build());
    }
}
