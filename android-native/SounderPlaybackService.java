package com.sounder.music;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import androidx.core.content.ContextCompat;

/**
 * Dedicated Android mediaPlayback Foreground Service for Sounder Music.
 * Keeps audio playback, Direct PCM decoding, and WebView queue auto-advance alive
 * reliably when the user leaves the app or turns off the phone screen.
 */
public class SounderPlaybackService extends Service {
    public static final String CHANNEL_ID = "sounder_playback_channel";
    public static final int NOTIFICATION_ID = 4091;
    public static final String ACTION_UPDATE = "com.sounder.music.SERVICE_UPDATE";
    public static final String ACTION_STOP = "com.sounder.music.SERVICE_STOP";

    // Grace period before demoting out of foreground on pause so track-to-track gaps
    // never exit foreground state or trigger ForegroundServiceStartNotAllowedException.
    private static final long PAUSE_DEMOTE_DELAY_MS = 15_000L;
    private static final long WAKELOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L;

    private static volatile SounderPlaybackService activeService;
    private static volatile Notification latestNotification;
    private static volatile boolean latestIsPlaying = false;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock wakeLock;
    private boolean isInForeground = false;
    private Runnable pendingDemoteRunnable;

    public static boolean isPlayingNow() {
        return latestIsPlaying;
    }

    public static void syncPlaybackState(Context context, Notification notification, boolean isPlaying) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        if (notification != null) {
            latestNotification = notification;
        }
        latestIsPlaying = isPlaying;

        SounderPlaybackService svc = activeService;
        if (svc != null) {
            svc.mainHandler.post(() -> svc.applyState(latestNotification, latestIsPlaying));
            return;
        }

        if (isPlaying) {
            Intent intent = new Intent(appCtx, SounderPlaybackService.class);
            intent.setAction(ACTION_UPDATE);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(appCtx, intent);
                } else {
                    appCtx.startService(intent);
                }
            } catch (Exception e) {
                // Android 12+ may reject startForegroundService from cold background;
                // fall back gracefully to NotificationManager without crashing.
                postNotificationFallback(appCtx, latestNotification);
            }
        } else if (latestNotification != null) {
            postNotificationFallback(appCtx, latestNotification);
        }
    }

    public static void stopServiceNow(Context context) {
        latestIsPlaying = false;
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SounderPlaybackService svc = activeService;
        if (svc != null) {
            svc.mainHandler.post(svc::shutdownGracefully);
            return;
        }
        try {
            appCtx.stopService(new Intent(appCtx, SounderPlaybackService.class));
        } catch (Exception ignored) {}
    }

    private static void postNotificationFallback(Context ctx, Notification notif) {
        if (ctx == null || notif == null) return;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notif);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeService = this;
        ensureNotificationChannel();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SounderMusic:PlaybackWakeLock");
                wakeLock.setReferenceCounted(false);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        activeService = this;
        String action = intent != null ? intent.getAction() : ACTION_UPDATE;
        if (ACTION_STOP.equals(action)) {
            shutdownGracefully();
            return START_NOT_STICKY;
        }

        Notification notif = latestNotification != null ? latestNotification : buildFallbackNotification();
        // Always satisfy startForegroundService() contract immediately on startup
        if (!isInForeground) {
            promoteToForeground(notif);
        }
        applyState(notif, latestIsPlaying);
        return START_STICKY;
    }

    private void applyState(Notification notification, boolean playing) {
        Notification notif = notification != null ? notification : buildFallbackNotification();
        if (playing) {
            cancelPendingDemote();
            acquireWakeLock();
            if (!isInForeground) {
                promoteToForeground(notif);
            } else {
                postNotificationFallback(this, notif);
            }
        } else {
            postNotificationFallback(this, notif);
            scheduleDemote();
        }
    }

    private void promoteToForeground(Notification notif) {
        if (notif == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIFICATION_ID, notif);
            }
            isInForeground = true;
        } catch (Exception e) {
            isInForeground = false;
            postNotificationFallback(this, notif);
        }
    }

    private void scheduleDemote() {
        cancelPendingDemote();
        pendingDemoteRunnable = () -> {
            if (latestIsPlaying) return;
            releaseWakeLock();
            if (isInForeground) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        stopForeground(STOP_FOREGROUND_DETACH);
                    } else {
                        stopForeground(false);
                    }
                } catch (Exception ignored) {}
                isInForeground = false;
            }
        };
        mainHandler.postDelayed(pendingDemoteRunnable, PAUSE_DEMOTE_DELAY_MS);
    }

    private void cancelPendingDemote() {
        if (pendingDemoteRunnable != null) {
            mainHandler.removeCallbacks(pendingDemoteRunnable);
            pendingDemoteRunnable = null;
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(WAKELOCK_TIMEOUT_MS);
            }
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
    }

    private void shutdownGracefully() {
        cancelPendingDemote();
        releaseWakeLock();
        if (isInForeground) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } else {
                    stopForeground(true);
                }
            } catch (Exception ignored) {}
            isInForeground = false;
        }
        stopSelf();
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Reprodução de Música",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Controles de reprodução do Sounder Music");
            channel.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildFallbackNotification() {
        ensureNotificationChannel();
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            launch != null ? launch : new Intent(),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        return builder
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("Sounder Music")
            .setContentText("Reproduzindo em segundo plano")
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .build();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        // Keep playing if user swipes the task while music is active; otherwise clean up
        if (!latestIsPlaying) {
            shutdownGracefully();
        }
    }

    @Override
    public void onDestroy() {
        cancelPendingDemote();
        releaseWakeLock();
        if (activeService == this) {
            activeService = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
