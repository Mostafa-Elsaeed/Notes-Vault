package io.github.notesvault;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Fetches the reminders now and then, for tasks that were changed on another device. */
public class ReminderJob extends JobService {
    @Override
    public boolean onStartJob(JobParameters job) {
        new Thread(() -> {
            new Reminders(this).fetch();
            jobFinished(job, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters job) {
        return false;
    }
}
