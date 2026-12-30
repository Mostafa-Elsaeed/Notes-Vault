package io.github.notesvault;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** It is time for a reminder. Also after a restart, an update or a change of the clock, when Android has forgotten the alarm. */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        new Reminders(context).showDue();
    }
}
