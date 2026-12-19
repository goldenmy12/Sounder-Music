package com.sounder.music;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadata;
import android.media.MediaMetadataRetriever;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.util.Base64;

import android.content.SharedPreferences;
import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "SounderNative")
public class SounderNativePlugin extends Plugin {
    private static final String PREFS_NAME = "sounder_native_prefs";
    private static final String KEY_LAST_TREE_URI = "last_tree_uri";
    private static final String KEY_LAST_DIRECT_PATH = "last_direct_path";
    private static final String KEY_SAVED_QUEUE = "saved_native_queue_v1";
    private static final String KEY_SAVED_QUEUE_INDEX = "saved_native_queue_idx_v1";
    private static final String KEY_SAVED_REPEAT_ONE = "saved_repeat_one_v1";
    private static final String KEY_SAVED_SHUFFLE = "saved_shuffle_v1";
    private static final String KEY_SAVED_DIRECT_PCM = "saved_direct_pcm_v1";
    public static final String KEY_PENDING_WIDGET_ACTION = "pending_widget_action_v1";
    private static final String CHANNEL_ID = "sounder_playback_channel";
    private static final int NOTIFICATION_ID = 4091;
    private static final String ACTION_PLAY_PAUSE = "com.sounder.music.ACTION_PLAY_PAUSE";
    private static final String ACTION_NEXT = "com.sounder.music.ACTION_NEXT";
    private static final String ACTION_PREV = "com.sounder.music.ACTION_PREV";

    private final ExecutorService scanExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "sounder-folder-scan");
        t.setPriority(Thread.MIN_PRIORITY + 1);
        return t;
    });
    private final ExecutorService playbackExecutor = Executors.newFixedThreadPool(2, r -> {
        Thread t = new Thread(r, "sounder-audio-prep");
        t.setPriority(Thread.NORM_PRIORITY + 1);
        return t;
    });
    private MediaSession mediaSession;
    private BroadcastReceiver mediaReceiver;
    private boolean receiverRegistered = false;
    private BroadcastReceiver noisyAudioReceiver;
    private boolean noisyReceiverRegistered = false;
    private AudioDeviceCallback audioDeviceCallback;
    private long pluginLoadedAtMs = 0L;
    private OnBackPressedCallback backCallback;
    private String pendingSaveContent;
    private String pendingSaveFilename;

    // Native MediaPlayer + Direct PCM Hi-Res AudioTrack (MediaExtractor + MediaCodec)
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private MediaPlayer nativePlayer;
    private boolean nativePlayerPrepared = false;
    private Runnable nativeProgressRunnable;
    private float nativeVolume = 0.8f;
    private long nativePlaySessionId = 0L;
    private static final int ENC_PCM_16BIT = AudioFormat.ENCODING_PCM_16BIT;
    private static final int ENC_PCM_FLOAT = AudioFormat.ENCODING_PCM_FLOAT;
    private static final int ENC_PCM_24BIT_PACKED = 21;
    private static final int ENC_PCM_32BIT = 22;
    private static final int CORRUPT_FLOAT_SENTINEL = -999;

    private volatile AudioTrack directPcmTrack;
    private volatile boolean directPcmActive = false;
    private volatile boolean directPcmPaused = false;
    private volatile long directPcmSeekUs = -1L;
    private volatile long directPcmPosUs = 0L;
    private volatile long directPcmDurationUs = 0L;
    private volatile Uri activeNativeUri = null;
    private volatile String activeFormatLabel = "";
    private volatile AudioDeviceInfo activeUsbMixerDevice = null;
    private Thread directPcmThread;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private AudioManager.OnAudioFocusChangeListener audioFocusListener;
    private PowerManager.WakeLock playbackWakeLock;
    private Runnable wakeLockReleaseRunnable;
    private volatile Notification lastBuiltNotification;
    private boolean notificationPermissionRequested = false;

    // Native Playback Queue mirror (enables zero-WebView screen-off auto-advance & instant widget play)
    private static class NativeQueueItem {
        String id;
        String uri;
        String title;
        String artist;
        String album;
        String formatLabel;
        double durationSec;
    }

    private final Object queueLock = new Object();
    private final List<NativeQueueItem> nativeQueue = new ArrayList<>();
    private final List<String> pendingCompletedTrackIds = new ArrayList<>();
    private final Random shuffleRng = new Random();
    private volatile int nativeQueueIndex = -1;
    private volatile String activeNativeTrackId = "";
    private volatile boolean nativeRepeatOne = false;
    private volatile boolean nativeShuffle = false;
    private volatile boolean nativePreferDirectPcm = true;
    private volatile long lastEndedAdvanceAtMs = 0L;

    private static class ScannedDoc {
        Uri uri;
        String name;
        String mime;
        long size;
        String folderName;
    }

    private static volatile SounderNativePlugin activeInstance;

    public static boolean dispatchExternalMediaAction(String action) {
        SounderNativePlugin instance = activeInstance;
        if (instance == null || action == null) return false;
        instance.handleExternalMediaAction(action);
        return true;
    }

    private void acquirePlaybackWakeLock() {
        if (wakeLockReleaseRunnable != null) {
            mainHandler.removeCallbacks(wakeLockReleaseRunnable);
            wakeLockReleaseRunnable = null;
        }
        try {
            if (playbackWakeLock == null) {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    playbackWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SounderMusic:PluginAudioLock");
                    playbackWakeLock.setReferenceCounted(false);
                }
            }
            if (playbackWakeLock != null && !playbackWakeLock.isHeld()) {
                playbackWakeLock.acquire(4L * 60L * 60L * 1000L);
            }
        } catch (Exception ignored) {}
    }

    private void scheduleReleasePlaybackWakeLock(long delayMs) {
        if (wakeLockReleaseRunnable != null) {
            mainHandler.removeCallbacks(wakeLockReleaseRunnable);
            wakeLockReleaseRunnable = null;
        }
        if (delayMs <= 0L) {
            releasePlaybackWakeLockNow();
            return;
        }
        wakeLockReleaseRunnable = () -> {
            wakeLockReleaseRunnable = null;
            if (!SounderPlaybackService.isPlayingNow() && !directPcmActive) {
                releasePlaybackWakeLockNow();
            }
        };
        mainHandler.postDelayed(wakeLockReleaseRunnable, delayMs);
    }

    private void releasePlaybackWakeLockNow() {
        if (wakeLockReleaseRunnable != null) {
            mainHandler.removeCallbacks(wakeLockReleaseRunnable);
            wakeLockReleaseRunnable = null;
        }
        try {
            if (playbackWakeLock != null && playbackWakeLock.isHeld()) {
                playbackWakeLock.release();
            }
        } catch (Exception ignored) {}
    }

    private boolean requestAudioFocusInternal() {
        ensureAudioFocusSetup();
        if (audioManager == null) return false;
        try {
            int result;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build();
                    audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(audioFocusListener, mainHandler)
                        .build();
                }
                result = audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                result = audioManager.requestAudioFocus(
                    audioFocusListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
                );
            }
            return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        } catch (Exception ignored) {
            return false;
        }
    }

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        pluginLoadedAtMs = System.currentTimeMillis();
        restoreNativeQueueFromPrefs();
        createNotificationChannel();
        initMediaSession();
        registerMediaReceiver();
        registerAudioOutputReceivers();
        registerBackInterceptor();
    }

    private void registerBackInterceptor() {
        Activity activity = getActivity();
        if (activity instanceof ComponentActivity) {
            activity.runOnUiThread(() -> {
                if (backCallback != null) return;
                backCallback = new OnBackPressedCallback(true) {
                    @Override
                    public void handleOnBackPressed() {
                        JSObject data = new JSObject();
                        data.put("source", "android");
                        notifyListeners("hardwareBack", data);
                    }
                };
                ((ComponentActivity) activity).getOnBackPressedDispatcher().addCallback(
                    (ComponentActivity) activity,
                    backCallback
                );
            });
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        if (activeInstance == this) {
            activeInstance = null;
        }
        if (backCallback != null) {
            backCallback.remove();
            backCallback = null;
        }
        if (receiverRegistered) {
            try {
                getContext().unregisterReceiver(mediaReceiver);
            } catch (Exception ignored) {}
            receiverRegistered = false;
        }
        unregisterAudioOutputReceivers();
        if (mediaSession != null) {
            try {
                mediaSession.release();
            } catch (Exception ignored) {}
            mediaSession = null;
        }
        releaseNativePlayer();
        releasePlaybackWakeLockNow();
        SounderPlaybackService.stopServiceNow(getContext());
        scanExecutor.shutdownNow();
        playbackExecutor.shutdownNow();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Reprodução de Música",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Controles de reprodução do Sounder Music");
            channel.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void initMediaSession() {
        mediaSession = new MediaSession(getContext(), "SounderMusicSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                handleExternalMediaAction("play");
            }
            @Override
            public void onPause() {
                handleExternalMediaAction("pause");
            }
            @Override
            public void onSkipToNext() {
                handleExternalMediaAction("next");
            }
            @Override
            public void onSkipToPrevious() {
                handleExternalMediaAction("prev");
            }
        });
        mediaSession.setActive(true);
    }

    private void registerMediaReceiver() {
        if (receiverRegistered) return;
        mediaReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String action = intent.getAction();
                if (ACTION_PLAY_PAUSE.equals(action)) {
                    handleExternalMediaAction("toggle");
                } else if (ACTION_NEXT.equals(action)) {
                    handleExternalMediaAction("next");
                } else if (ACTION_PREV.equals(action)) {
                    handleExternalMediaAction("prev");
                }
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(ACTION_PLAY_PAUSE);
        filter.addAction(ACTION_NEXT);
        filter.addAction(ACTION_PREV);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getContext().registerReceiver(mediaReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            getContext().registerReceiver(mediaReceiver, filter);
        }
        receiverRegistered = true;
    }

    private String classifyExternalAudioDevice(AudioDeviceInfo device) {
        if (device == null || !device.isSink()) return null;
        int type = device.getType();
        // Exclude TYPE_BLUETOOTH_SCO (voice-call channel) which Android tears down
        // routinely on screen-off or notifications without disconnecting A2DP music.
        if (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP) {
            return "bluetooth";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && type == AudioDeviceInfo.TYPE_BLE_HEADSET) {
            return "bluetooth";
        }
        if (type == AudioDeviceInfo.TYPE_WIRED_HEADSET
            || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
            || type == AudioDeviceInfo.TYPE_USB_HEADSET) {
            return "headset";
        }
        return null;
    }

    private void pauseNativePlayerForDisconnect() {
        directPcmPaused = true;
        if (directPcmTrack != null) {
            try {
                if (directPcmTrack.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                    directPcmTrack.pause();
                }
            } catch (Exception ignored) {}
        }
        mainHandler.post(() -> {
            stopNativeProgressLoop();
            if (nativePlayer != null && nativePlayerPrepared) {
                try {
                    if (nativePlayer.isPlaying()) nativePlayer.pause();
                } catch (Exception ignored) {}
            }
        });
    }

    private void emitAudioOutputChanged(String event, String deviceType) {
        JSObject data = new JSObject();
        data.put("event", event);
        if (deviceType != null) {
            data.put("deviceType", deviceType);
        }
        notifyListeners("audioOutputChanged", data);
    }

    private void ensureAudioFocusSetup() {
        if (audioManager == null) {
            audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        }
        if (audioFocusListener == null) {
            audioFocusListener = focusChange -> {
                JSObject evt = new JSObject();
                if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
                    evt.put("state", "gain");
                    if (directPcmTrack != null) {
                        try { directPcmTrack.setVolume(nativeVolume); } catch (Exception ignored) {}
                    }
                    mainHandler.post(() -> {
                        if (nativePlayer != null && nativePlayerPrepared) {
                            try {
                                nativePlayer.setVolume(nativeVolume, nativeVolume);
                            } catch (Exception ignored) {}
                        }
                    });
                } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    evt.put("state", "loss_transient");
                    pauseNativePlayerForDisconnect();
                } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                    evt.put("state", "duck");
                    if (directPcmTrack != null) {
                        try { directPcmTrack.setVolume(nativeVolume * 0.25f); } catch (Exception ignored) {}
                    }
                    mainHandler.post(() -> {
                        if (nativePlayer != null && nativePlayerPrepared) {
                            try {
                                float ducked = nativeVolume * 0.25f;
                                nativePlayer.setVolume(ducked, ducked);
                            } catch (Exception ignored) {}
                        }
                    });
                } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
                    evt.put("state", "loss");
                    pauseNativePlayerForDisconnect();
                } else {
                    return;
                }
                notifyListeners("audioFocusChanged", evt);
            };
        }
    }

    @PluginMethod
    public void requestAudioFocus(PluginCall call) {
        ensureAudioFocusSetup();
        if (audioManager == null) {
            JSObject res = new JSObject();
            res.put("granted", false);
            call.resolve(res);
            return;
        }
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attrs)
                    .setOnAudioFocusChangeListener(audioFocusListener, mainHandler)
                    .build();
            }
            result = audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            result = audioManager.requestAudioFocus(
                audioFocusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN
            );
        }
        JSObject res = new JSObject();
        res.put("granted", result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
        call.resolve(res);
    }

    @PluginMethod
    public void abandonAudioFocus(PluginCall call) {
        if (audioManager != null) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                    audioManager.abandonAudioFocusRequest(audioFocusRequest);
                } else if (audioFocusListener != null) {
                    audioManager.abandonAudioFocus(audioFocusListener);
                }
            } catch (Exception ignored) {}
        }
        call.resolve();
    }

    private void registerAudioOutputReceivers() {
        // 1. ACTION_AUDIO_BECOMING_NOISY: guaranteed instant pause on headphone/Bluetooth unplug
        if (!noisyReceiverRegistered) {
            noisyAudioReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                        pauseNativePlayerForDisconnect();
                        emitAudioOutputChanged("becoming_noisy", "external");
                    }
                }
            };
            IntentFilter noisyFilter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                getContext().registerReceiver(noisyAudioReceiver, noisyFilter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                getContext().registerReceiver(noisyAudioReceiver, noisyFilter);
            }
            noisyReceiverRegistered = true;
        }

        // 2. AudioDeviceCallback (API 23+): permission-free Bluetooth & wired headset connect/disconnect detection
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && audioDeviceCallback == null) {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                audioDeviceCallback = new AudioDeviceCallback() {
                    @Override
                    public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                        if (System.currentTimeMillis() - pluginLoadedAtMs < 1500L) return;
                        for (AudioDeviceInfo dev : addedDevices) {
                            String kind = classifyExternalAudioDevice(dev);
                            if (kind != null) {
                                emitAudioOutputChanged("connected", kind);
                                return;
                            }
                        }
                    }

                    @Override
                    public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                        if (System.currentTimeMillis() - pluginLoadedAtMs < 1500L) return;
                        AudioDeviceInfo activeRouted = null;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && directPcmTrack != null) {
                            try {
                                activeRouted = directPcmTrack.getRoutedDevice();
                            } catch (Exception ignored) {}
                        }
                        for (AudioDeviceInfo dev : removedDevices) {
                            String kind = classifyExternalAudioDevice(dev);
                            if (kind != null) {
                                // Skip unrelated device removals if audio is actively routed to a different sink
                                if (activeRouted != null && activeRouted.getId() != dev.getId()) {
                                    continue;
                                }
                                pauseNativePlayerForDisconnect();
                                emitAudioOutputChanged("disconnected", kind);
                                return;
                            }
                        }
                    }
                };
                am.registerAudioDeviceCallback(audioDeviceCallback, mainHandler);
            }
        }
    }

    private void unregisterAudioOutputReceivers() {
        if (noisyReceiverRegistered && noisyAudioReceiver != null) {
            try {
                getContext().unregisterReceiver(noisyAudioReceiver);
            } catch (Exception ignored) {}
            noisyReceiverRegistered = false;
            noisyAudioReceiver = null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && audioDeviceCallback != null) {
            try {
                AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    am.unregisterAudioDeviceCallback(audioDeviceCallback);
                }
            } catch (Exception ignored) {}
            audioDeviceCallback = null;
        }
    }

    private void emitMediaAction(String action) {
        JSObject data = new JSObject();
        data.put("action", action);
        notifyListeners("mediaAction", data);
    }

    private void wakeWebViewIfNeeded() {
        mainHandler.post(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().onResume();
                    getBridge().getWebView().resumeTimers();
                }
            } catch (Exception ignored) {}
        });
    }

    private boolean isCurrentlyPlayingNative() {
        if (directPcmActive && !directPcmPaused) return true;
        try {
            if (nativePlayer != null && nativePlayerPrepared && nativePlayer.isPlaying()) return true;
        } catch (Exception ignored) {}
        return false;
    }

    private boolean hasNativePlayerLoaded() {
        return directPcmActive || (nativePlayer != null && nativePlayerPrepared);
    }

    private NativeQueueItem getCurrentNativeItem() {
        synchronized (queueLock) {
            if (nativeQueue.isEmpty()) return null;
            int idx = nativeQueueIndex;
            if (idx < 0 || idx >= nativeQueue.size()) idx = 0;
            return nativeQueue.get(idx);
        }
    }

    private void restoreNativeQueueFromPrefs() {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String json = prefs.getString(KEY_SAVED_QUEUE, null);
            int savedIdx = prefs.getInt(KEY_SAVED_QUEUE_INDEX, 0);
            nativeRepeatOne = prefs.getBoolean(KEY_SAVED_REPEAT_ONE, false);
            nativeShuffle = prefs.getBoolean(KEY_SAVED_SHUFFLE, false);
            nativePreferDirectPcm = prefs.getBoolean(KEY_SAVED_DIRECT_PCM, true);
            if (json == null || json.isEmpty()) return;
            JSONArray arr = new JSONArray(json);
            List<NativeQueueItem> restored = new ArrayList<>(arr.length());
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String uri = o.optString("uri", "");
                String id = o.optString("id", "");
                if (uri.isEmpty() || id.isEmpty()) continue;
                NativeQueueItem item = new NativeQueueItem();
                item.id = id;
                item.uri = uri;
                item.title = o.optString("title", "Sounder Music");
                item.artist = o.optString("artist", "Artista desconhecido");
                item.album = o.optString("album", "");
                item.formatLabel = o.optString("formatLabel", "");
                item.durationSec = o.optDouble("durationSec", 0.0);
                restored.add(item);
            }
            if (!restored.isEmpty()) {
                synchronized (queueLock) {
                    nativeQueue.clear();
                    nativeQueue.addAll(restored);
                    nativeQueueIndex = Math.max(0, Math.min(savedIdx, restored.size() - 1));
                    activeNativeTrackId = restored.get(nativeQueueIndex).id;
                }
            }
        } catch (Exception ignored) {}
    }

    private void persistNativeQueueAsync() {
        final List<NativeQueueItem> copy;
        final int idx;
        final boolean rep = nativeRepeatOne;
        final boolean shuf = nativeShuffle;
        final boolean direct = nativePreferDirectPcm;
        synchronized (queueLock) {
            copy = new ArrayList<>(nativeQueue);
            idx = nativeQueueIndex;
        }
        playbackExecutor.execute(() -> {
            try {
                JSONArray arr = new JSONArray();
                int limit = Math.min(copy.size(), 400);
                for (int i = 0; i < limit; i++) {
                    NativeQueueItem it = copy.get(i);
                    JSONObject o = new JSONObject();
                    o.put("id", it.id);
                    o.put("uri", it.uri);
                    o.put("title", it.title);
                    o.put("artist", it.artist);
                    o.put("album", it.album);
                    o.put("formatLabel", it.formatLabel);
                    o.put("durationSec", it.durationSec);
                    arr.put(o);
                }
                SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit()
                    .putString(KEY_SAVED_QUEUE, arr.toString())
                    .putInt(KEY_SAVED_QUEUE_INDEX, idx)
                    .putBoolean(KEY_SAVED_REPEAT_ONE, rep)
                    .putBoolean(KEY_SAVED_SHUFFLE, shuf)
                    .putBoolean(KEY_SAVED_DIRECT_PCM, direct)
                    .apply();
            } catch (Exception ignored) {}
        });
    }

    private void emitNativePlayStateChanged(boolean playing) {
        JSObject evt = new JSObject();
        evt.put("isPlaying", playing);
        evt.put("trackId", activeNativeTrackId != null ? activeNativeTrackId : "");
        notifyListeners("nativePlaybackStateChanged", evt);
    }

    private void updateNotificationForNativeItemAsync(final NativeQueueItem item, final boolean isPlaying, final double posSec) {
        if (item == null) return;
        buildAndSyncNotification(item.title, item.artist, item.album, null, isPlaying, item.durationSec, posSec);
        final String targetId = item.id;
        final String targetUri = item.uri;
        playbackExecutor.execute(() -> {
            Bitmap embeddedArt = null;
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(getContext(), Uri.parse(targetUri));
                byte[] pic = mmr.getEmbeddedPicture();
                if (pic != null && pic.length > 0) {
                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inSampleSize = 2;
                    embeddedArt = BitmapFactory.decodeByteArray(pic, 0, pic.length, opts);
                }
            } catch (Exception ignored) {
            } finally {
                try { mmr.release(); } catch (Exception ignored) {}
            }
            if (embeddedArt != null && targetId.equals(activeNativeTrackId)) {
                final Bitmap artFinal = embeddedArt;
                mainHandler.post(() -> {
                    if (targetId.equals(activeNativeTrackId)) {
                        buildAndSyncNotification(
                            item.title,
                            item.artist,
                            item.album,
                            artFinal,
                            isCurrentlyPlayingNative(),
                            item.durationSec,
                            getCurrentNativePosSec()
                        );
                    }
                });
            }
        });
    }

    private double getCurrentNativePosSec() {
        if (directPcmActive) {
            return Math.max(0.0, directPcmPosUs / 1_000_000.0);
        }
        try {
            if (nativePlayer != null && nativePlayerPrepared) {
                return Math.max(0.0, nativePlayer.getCurrentPosition() / 1000.0);
            }
        } catch (Exception ignored) {}
        return 0.0;
    }

    private void startNativeQueueItem(final int targetIdx, final double startSec, final String completedTrackId) {
        mainHandler.post(() -> {
            NativeQueueItem item;
            synchronized (queueLock) {
                if (nativeQueue.isEmpty()) return;
                int safeIdx = ((targetIdx % nativeQueue.size()) + nativeQueue.size()) % nativeQueue.size();
                nativeQueueIndex = safeIdx;
                item = nativeQueue.get(safeIdx);
            }
            if (item == null || item.uri == null || item.uri.isEmpty()) return;

            activeNativeTrackId = item.id;
            try {
                getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putInt(KEY_SAVED_QUEUE_INDEX, nativeQueueIndex)
                    .apply();
            } catch (Exception ignored) {}

            releaseNativePlayer();
            acquirePlaybackWakeLock();
            requestAudioFocusInternal();

            final long sessionId = ++nativePlaySessionId;
            Uri uri = Uri.parse(item.uri);
            String ext = resolveAudioExtension(item.formatLabel, uri);
            activeNativeUri = uri;
            activeFormatLabel = ext;
            directPcmPosUs = (long) Math.max(0.0, startSec * 1_000_000.0);
            directPcmDurationUs = (long) Math.max(0.0, item.durationSec * 1_000_000.0);

            updateNotificationForNativeItemAsync(item, true, startSec);

            if (nativePreferDirectPcm) {
                startHiResDirectPcmPlayer(uri, ext, startSec, sessionId);
            } else {
                startMediaPlayerFallback(uri, ext, startSec, sessionId);
            }

            JSObject evt = new JSObject();
            evt.put("trackId", item.id);
            evt.put("index", nativeQueueIndex);
            evt.put("completedTrackId", completedTrackId != null ? completedTrackId : "");
            evt.put("durationSec", item.durationSec);
            evt.put("isPlaying", true);
            notifyListeners("nativeTrackAutoAdvanced", evt);
        });
    }

    private void handleNativeTrackCompleted(final long sessionId) {
        mainHandler.post(() -> {
            if (sessionId != nativePlaySessionId) return;
            long now = android.os.SystemClock.elapsedRealtime();
            if (now - lastEndedAdvanceAtMs < 350L) return;
            lastEndedAdvanceAtMs = now;

            String completedId = activeNativeTrackId != null ? activeNativeTrackId : "";
            int nextIdx = -1;
            int queueSize;
            synchronized (queueLock) {
                queueSize = nativeQueue.size();
                if (!completedId.isEmpty()) {
                    if (pendingCompletedTrackIds.size() >= 50) {
                        pendingCompletedTrackIds.remove(0);
                    }
                    pendingCompletedTrackIds.add(completedId);
                }
                if (queueSize > 0) {
                    int curIdx = nativeQueueIndex;
                    if (curIdx < 0 || curIdx >= queueSize) curIdx = 0;
                    if (nativeRepeatOne) {
                        nextIdx = curIdx;
                    } else if (nativeShuffle && queueSize > 1) {
                        int candidate = curIdx;
                        for (int tries = 0; tries < 8 && candidate == curIdx; tries++) {
                            candidate = shuffleRng.nextInt(queueSize);
                        }
                        if (candidate == curIdx) candidate = (curIdx + 1) % queueSize;
                        nextIdx = candidate;
                    } else {
                        nextIdx = (curIdx + 1) % queueSize;
                    }
                }
            }

            if (nextIdx >= 0) {
                // Advance natively in Java so screen-off & background playback NEVER stalls waiting for WebView
                startNativeQueueItem(nextIdx, 0.0, completedId);
            } else {
                notifyListeners("nativeAudioEnded", new JSObject());
            }
        });
    }

    private void handleExternalMediaAction(final String rawAction) {
        if (rawAction == null) return;
        wakeWebViewIfNeeded();
        mainHandler.post(() -> {
            boolean hasNative = hasNativePlayerLoaded();
            boolean nativePlaying = isCurrentlyPlayingNative();
            boolean hasQueue;
            synchronized (queueLock) {
                hasQueue = !nativeQueue.isEmpty();
            }

            String action = rawAction;
            if ("toggle".equals(action)) {
                if (!hasNative && SounderPlaybackService.isPlayingNow()) {
                    // Playing inside WebView AudioContext (e.g. 5-band EQ active)
                    emitMediaAction("toggle");
                    return;
                }
                action = nativePlaying ? "pause" : "play";
            }

            if ("play".equals(action)) {
                if (directPcmActive && directPcmPaused && directPcmTrack != null) {
                    directPcmPaused = false;
                    try {
                        if (directPcmTrack.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) {
                            directPcmTrack.play();
                        }
                    } catch (Exception ignored) {}
                    acquirePlaybackWakeLock();
                    requestAudioFocusInternal();
                    NativeQueueItem cur = getCurrentNativeItem();
                    if (cur != null) {
                        updateNotificationForNativeItemAsync(cur, true, getCurrentNativePosSec());
                    } else {
                        SounderPlaybackService.syncPlaybackState(getContext(), lastBuiltNotification, true);
                    }
                    emitNativePlayStateChanged(true);
                    return;
                }
                if (nativePlayer != null && nativePlayerPrepared) {
                    try {
                        if (!nativePlayer.isPlaying()) nativePlayer.start();
                        startNativeProgressLoop(nativePlaySessionId);
                    } catch (Exception ignored) {}
                    acquirePlaybackWakeLock();
                    requestAudioFocusInternal();
                    NativeQueueItem cur = getCurrentNativeItem();
                    if (cur != null) {
                        updateNotificationForNativeItemAsync(cur, true, getCurrentNativePosSec());
                    } else {
                        SounderPlaybackService.syncPlaybackState(getContext(), lastBuiltNotification, true);
                    }
                    emitNativePlayStateChanged(true);
                    return;
                }
                if (hasQueue) {
                    int idx = Math.max(0, nativeQueueIndex);
                    startNativeQueueItem(idx, 0.0, null);
                    return;
                }
                emitMediaAction("play");
                return;
            }

            if ("pause".equals(action)) {
                if (hasNative) {
                    directPcmPaused = true;
                    if (directPcmTrack != null) {
                        try {
                            if (directPcmTrack.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                                directPcmTrack.pause();
                            }
                        } catch (Exception ignored) {}
                    }
                    stopNativeProgressLoop();
                    if (nativePlayer != null && nativePlayerPrepared) {
                        try {
                            if (nativePlayer.isPlaying()) nativePlayer.pause();
                        } catch (Exception ignored) {}
                    }
                    scheduleReleasePlaybackWakeLock(15_000L);
                    NativeQueueItem cur = getCurrentNativeItem();
                    if (cur != null) {
                        updateNotificationForNativeItemAsync(cur, false, getCurrentNativePosSec());
                    } else {
                        SounderPlaybackService.syncPlaybackState(getContext(), lastBuiltNotification, false);
                    }
                    emitNativePlayStateChanged(false);
                    return;
                }
                emitMediaAction("pause");
                return;
            }

            if ("next".equals(action) || "prev".equals(action)) {
                if (hasQueue && (hasNative || !SounderPlaybackService.isPlayingNow())) {
                    if ("prev".equals(action) && hasNative && getCurrentNativePosSec() > 4.0) {
                        if (directPcmActive) {
                            directPcmSeekUs = 0L;
                            directPcmPosUs = 0L;
                        } else if (nativePlayer != null && nativePlayerPrepared) {
                            try { nativePlayer.seekTo(0); } catch (Exception ignored) {}
                        }
                        return;
                    }
                    int targetIdx;
                    synchronized (queueLock) {
                        int size = nativeQueue.size();
                        int cur = Math.max(0, Math.min(nativeQueueIndex, size - 1));
                        if ("next".equals(action)) {
                            if (nativeShuffle && size > 1) {
                                int cand = cur;
                                for (int t = 0; t < 8 && cand == cur; t++) cand = shuffleRng.nextInt(size);
                                targetIdx = cand == cur ? (cur + 1) % size : cand;
                            } else {
                                targetIdx = (cur + 1) % size;
                            }
                        } else {
                            targetIdx = (cur - 1 + size) % size;
                        }
                    }
                    startNativeQueueItem(targetIdx, 0.0, null);
                    return;
                }
                emitMediaAction(action);
            }
        });
    }

    @PluginMethod
    public void syncPlaybackQueue(PluginCall call) {
        JSArray arr = call.getArray("tracks");
        int curIdx = call.getInt("currentIndex", -1);
        String curTrackId = call.getString("currentTrackId", "");
        boolean rep = Boolean.TRUE.equals(call.getBoolean("repeatOne", false));
        boolean shuf = Boolean.TRUE.equals(call.getBoolean("shuffle", false));
        boolean direct = Boolean.TRUE.equals(call.getBoolean("preferDirectPcm", true));

        List<NativeQueueItem> nextList = new ArrayList<>();
        if (arr != null) {
            int len = arr.length();
            for (int i = 0; i < len; i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String uri = o.optString("uri", "");
                String id = o.optString("id", "");
                if (uri.isEmpty() || id.isEmpty()) continue;
                NativeQueueItem it = new NativeQueueItem();
                it.id = id;
                it.uri = uri;
                it.title = o.optString("title", "Sounder Music");
                it.artist = o.optString("artist", "Artista desconhecido");
                it.album = o.optString("album", "");
                it.formatLabel = o.optString("formatLabel", "");
                it.durationSec = o.optDouble("durationSec", 0.0);
                nextList.add(it);
            }
        }

        synchronized (queueLock) {
            nativeQueue.clear();
            nativeQueue.addAll(nextList);
            int resolvedIdx = curIdx;
            if (curTrackId != null && !curTrackId.isEmpty()) {
                for (int i = 0; i < nativeQueue.size(); i++) {
                    if (curTrackId.equals(nativeQueue.get(i).id)) {
                        resolvedIdx = i;
                        break;
                    }
                }
            }
            if (nativeQueue.isEmpty()) {
                nativeQueueIndex = -1;
            } else {
                nativeQueueIndex = Math.max(0, Math.min(resolvedIdx >= 0 ? resolvedIdx : 0, nativeQueue.size() - 1));
                if (activeNativeTrackId == null || activeNativeTrackId.isEmpty() || !hasNativePlayerLoaded()) {
                    activeNativeTrackId = nativeQueue.get(nativeQueueIndex).id;
                }
            }
            nativeRepeatOne = rep;
            nativeShuffle = shuf;
            nativePreferDirectPcm = direct;
        }
        persistNativeQueueAsync();
        call.resolve();
    }

    @PluginMethod
    public void getNativePlaybackSnapshot(PluginCall call) {
        JSObject ret = new JSObject();
        boolean active = hasNativePlayerLoaded();
        boolean playing = isCurrentlyPlayingNative();
        double posSec = getCurrentNativePosSec();
        double durSec = 0.0;
        if (directPcmActive) {
            durSec = Math.max(0.0, directPcmDurationUs / 1_000_000.0);
        } else {
            try {
                if (nativePlayer != null && nativePlayerPrepared) {
                    durSec = Math.max(0.0, nativePlayer.getDuration() / 1000.0);
                }
            } catch (Exception ignored) {}
        }

        JSArray completedArr = new JSArray();
        synchronized (queueLock) {
            for (String cid : pendingCompletedTrackIds) {
                completedArr.put(cid);
            }
            pendingCompletedTrackIds.clear();
        }

        String pendingWidgetAction = "";
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            pendingWidgetAction = prefs.getString(KEY_PENDING_WIDGET_ACTION, "");
            if (pendingWidgetAction != null && !pendingWidgetAction.isEmpty()) {
                prefs.edit().remove(KEY_PENDING_WIDGET_ACTION).apply();
            }
        } catch (Exception ignored) {}

        ret.put("active", active);
        ret.put("isPlaying", playing);
        ret.put("trackId", activeNativeTrackId != null ? activeNativeTrackId : "");
        ret.put("queueIndex", nativeQueueIndex);
        ret.put("currentTime", posSec);
        ret.put("duration", durSec);
        ret.put("completedTrackIds", completedArr);
        ret.put("pendingWidgetAction", pendingWidgetAction != null ? pendingWidgetAction : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void minimizeApp(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> activity.moveTaskToBack(true));
        }
        call.resolve();
    }

    @PluginMethod
    public void rescanSavedFolder(PluginCall call) {
        scanThreadsOverride = call.getInt("threads", 0);
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String requestedTree = call.getString("treeUri", "");
        if (requestedTree != null && !requestedTree.isEmpty()) {
            boolean granted = false;
            for (android.content.UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
                if (p.isReadPermission() && requestedTree.equals(p.getUri().toString())) granted = true;
            }
            if (granted) {
                Uri treeUri = Uri.parse(requestedTree);
                JSObject started = new JSObject();
                started.put("hasSavedFolder", true);
                started.put("started", true);
                started.put("treeUri", requestedTree);
                call.resolve(started);
                scanExecutor.execute(() -> scanTreeInBackground(treeUri));
                return;
            }
        }
        String savedDirectPath = prefs.getString(KEY_LAST_DIRECT_PATH, null);
        if (savedDirectPath != null && !savedDirectPath.isEmpty()) {
            File targetDir = resolveStorageDir(savedDirectPath);
            if (targetDir.exists() && targetDir.isDirectory() && targetDir.listFiles() != null) {
                JSObject started = new JSObject();
                started.put("hasSavedFolder", true);
                started.put("started", true);
                started.put("directPath", targetDir.getAbsolutePath());
                call.resolve(started);
                scanExecutor.execute(() -> scanFileDirectoryInBackground(targetDir));
                return;
            }
        }

        String savedUri = prefs.getString(KEY_LAST_TREE_URI, null);
        if (savedUri == null || savedUri.isEmpty()) {
            JSObject res = new JSObject();
            res.put("hasSavedFolder", false);
            call.resolve(res);
            return;
        }
        try {
            Uri treeUri = Uri.parse(savedUri);
            JSObject started = new JSObject();
            started.put("hasSavedFolder", true);
            started.put("started", true);
            started.put("treeUri", savedUri);
            call.resolve(started);
            scanExecutor.execute(() -> scanTreeInBackground(treeUri));
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("hasSavedFolder", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void saveTextFile(PluginCall call) {
        String filename = call.getString("filename", "sounder-stats-backup.json");
        String content = call.getString("content", "");
        String mimeType = call.getString("mimeType", "application/json");
        if (content == null || content.isEmpty()) {
            call.reject("Empty file content");
            return;
        }
        pendingSaveContent = content;
        pendingSaveFilename = filename != null && !filename.isEmpty() ? filename : "sounder-stats-backup.json";

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType != null && !mimeType.isEmpty() ? mimeType : "application/json");
        intent.putExtra(Intent.EXTRA_TITLE, pendingSaveFilename);
        startActivityForResult(call, intent, "onTextFileCreated");
    }

    @ActivityCallback
    private void onTextFileCreated(PluginCall call, ActivityResult result) {
        String contentToWrite = pendingSaveContent;
        String fileLabel = pendingSaveFilename != null ? pendingSaveFilename : "sounder-stats-backup.json";
        pendingSaveContent = null;
        pendingSaveFilename = null;

        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("cancelled", true);
            res.put("filename", fileLabel);
            call.resolve(res);
            return;
        }

        Uri targetUri = result.getData().getData();
        if (contentToWrite == null) {
            call.reject("Missing backup content");
            return;
        }

        playbackExecutor.execute(() -> {
            try (OutputStream os = getContext().getContentResolver().openOutputStream(targetUri, "wt")) {
                if (os == null) {
                    call.reject("Cannot open output stream for selected file");
                    return;
                }
                os.write(contentToWrite.getBytes(StandardCharsets.UTF_8));
                os.flush();
                JSObject res = new JSObject();
                res.put("saved", true);
                res.put("cancelled", false);
                res.put("filename", fileLabel);
                res.put("uri", targetUri.toString());
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Failed to write file: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void hasAllFilesAccess(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", isAllFilesAccessGranted());
        res.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    @PluginMethod
    public void requestAllFilesAccess(PluginCall call) {
        if (isAllFilesAccessGranted()) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                startActivityForResult(call, intent, "onAllFilesPermissionReturned");
                return;
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                    startActivityForResult(call, fallback, "onAllFilesPermissionReturned");
                    return;
                } catch (Exception ignored) {}
            }
        }
        JSObject res = new JSObject();
        res.put("granted", isAllFilesAccessGranted());
        call.resolve(res);
    }

    @ActivityCallback
    private void onAllFilesPermissionReturned(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject res = new JSObject();
        res.put("granted", isAllFilesAccessGranted());
        call.resolve(res);
    }

    private boolean isAllFilesAccessGranted() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return ContextCompat.checkSelfPermission(
            getContext(),
            Manifest.permission.READ_EXTERNAL_STORAGE
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private File resolveStorageDir(String rawPath) {
        String trimmed = rawPath == null ? "" : rawPath.trim();
        while (trimmed.startsWith("/")) {
            trimmed = trimmed.substring(1);
        }
        if (rawPath != null && rawPath.trim().startsWith("/storage/")) {
            return new File(rawPath.trim());
        }
        File root = Environment.getExternalStorageDirectory();
        return trimmed.isEmpty() ? root : new File(root, trimmed);
    }

    @PluginMethod
    public void scanDirectPath(PluginCall call) {
        String rawPath = call.getString("path", "");
        if (rawPath == null || rawPath.trim().isEmpty()) {
            call.reject("Missing folder path");
            return;
        }

        if (!isAllFilesAccessGranted()) {
            JSObject res = new JSObject();
            res.put("needsAllFilesPermission", true);
            res.put("sdkInt", Build.VERSION.SDK_INT);
            call.resolve(res);
            return;
        }

        File targetDir = resolveStorageDir(rawPath);
        if (!targetDir.exists() || !targetDir.isDirectory()) {
            JSObject res = new JSObject();
            res.put("notFound", true);
            res.put("resolvedPath", targetDir.getAbsolutePath());
            call.resolve(res);
            return;
        }

        File[] testList = targetDir.listFiles();
        if (testList == null) {
            JSObject res = new JSObject();
            res.put("blockedByScopedStorage", true);
            res.put("resolvedPath", targetDir.getAbsolutePath());
            res.put("sdkInt", Build.VERSION.SDK_INT);
            call.resolve(res);
            return;
        }

        getContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_LAST_DIRECT_PATH, rawPath.trim())
            .apply();

        JSObject started = new JSObject();
        started.put("started", true);
        started.put("resolvedPath", targetDir.getAbsolutePath());
        call.resolve(started);

        scanExecutor.execute(() -> scanFileDirectoryInBackground(targetDir));
    }

    private void scanFileDirectoryInBackground(File rootDir) {
        List<ScannedDoc> audioDocs = new ArrayList<>();
        Map<String, String> lrcByBase = new HashMap<>();

        collectFilesRecursive(rootDir, rootDir.getName(), audioDocs, lrcByBase);

        emitScannedDocs(audioDocs, lrcByBase);
    }


    /** Worker threads for metadata extraction; 0 = automatic. Settable per scan for testing. */
    private volatile int scanThreadsOverride = 0;
    /** Album key -> cover file written during this app session (one extraction per album). */
    private final ConcurrentHashMap<String, String> scanCoverByAlbum = new ConcurrentHashMap<>();

    /**
     * Extracts metadata for every file on a small worker pool and streams results to JS in a few
     * large batches (first one fast, then about every 700ms): each JS batch re-renders the
     * library, so 12-track batches meant ~100 re-renders for 1,000 songs.
     */
    private void emitScannedDocs(List<ScannedDoc> audioDocs, Map<String, String> lrcByBase) {
        long t0 = SystemClock.uptimeMillis();
        int total = audioDocs.size();
        JSObject startEvt = new JSObject();
        startEvt.put("total", total);
        notifyListeners("folderScanStart", startEvt);

        if (total == 0) {
            JSObject endEvt = new JSObject();
            endEvt.put("total", 0);
            notifyListeners("folderScanComplete", endEvt);
            return;
        }

        File coverDir = new File(getContext().getFilesDir(), "covers");
        //noinspection ResultOfMethodCallIgnored
        coverDir.mkdirs();

        int cores = Runtime.getRuntime().availableProcessors();
        int override = scanThreadsOverride;
        scanThreadsOverride = 0; // a test override applies to one scan only
        int threads = override > 0 ? override : Math.max(2, Math.min(6, cores - 2));
        threads = Math.max(1, Math.min(threads, total));
        ExecutorService pool = Executors.newFixedThreadPool(threads, r -> {
            Thread th = new Thread(r, "sounder-scan-worker");
            th.setPriority(Thread.MIN_PRIORITY + 1);
            return th;
        });
        ExecutorCompletionService<JSObject> ecs = new ExecutorCompletionService<>(pool);
        for (ScannedDoc doc : audioDocs) {
            ecs.submit(() -> extractAudioMeta(doc, lrcByBase, coverDir));
        }

        JSArray batch = new JSArray();
        int done = 0;
        boolean firstSent = false;
        long lastEmit = SystemClock.uptimeMillis();
        try {
            for (int i = 0; i < total; i++) {
                JSObject item = null;
                try {
                    item = ecs.take().get();
                } catch (Exception ignored) {}
                done++;
                if (item != null) batch.put(item);
                long now = SystemClock.uptimeMillis();
                boolean flush = done == total
                    || (!firstSent && batch.length() >= 8)
                    || batch.length() >= 150
                    || (batch.length() > 0 && now - lastEmit >= 700);
                if (flush) {
                    JSObject batchEvt = new JSObject();
                    batchEvt.put("done", done);
                    batchEvt.put("total", total);
                    batchEvt.put("tracks", batch);
                    notifyListeners("folderScanBatch", batchEvt);
                    batch = new JSArray();
                    firstSent = true;
                    lastEmit = now;
                }
            }
        } finally {
            pool.shutdown();
        }

        JSObject endEvt = new JSObject();
        endEvt.put("total", total);
        endEvt.put("elapsedMs", SystemClock.uptimeMillis() - t0);
        endEvt.put("threads", threads);
        notifyListeners("folderScanComplete", endEvt);
    }

    /** Stable file name for a cover key. */
    private static String coverFileBase(String key) {
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-1");
            byte[] d = md.digest(key.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 12; i++) sb.append(String.format(Locale.ROOT, "%02x", d[i]));
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(key.hashCode()) + "_" + key.length();
        }
    }

    private static File findExistingCover(File dir, String base) {
        for (String ext : new String[]{"jpg", "png", "webp"}) {
            File f = new File(dir, base + "." + ext);
            if (f.isFile() && f.length() > 0) return f;
        }
        return null;
    }

    /**
     * Writes embedded artwork to a file (original bytes when already a reasonable size, else a
     * high-quality JPEG) and returns its path. Covers travel to JS as short file paths instead
     * of base64 strings, which made the saved library ~100MB for 1,000 songs.
     */
    private String writeCoverFile(File dir, String base, byte[] rawBytes) {
        try {
            if (rawBytes == null || rawBytes.length == 0) return null;
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, bounds);
            int maxDim = 1400;
            int largest = Math.max(bounds.outWidth, bounds.outHeight);
            if (largest <= 0) return null;

            byte[] outBytes = null;
            String ext = "jpg";
            String mime = bounds.outMimeType;
            if (largest <= maxDim && rawBytes.length <= 1_200_000) {
                if ("image/jpeg".equals(mime)) { outBytes = rawBytes; ext = "jpg"; }
                else if ("image/png".equals(mime)) { outBytes = rawBytes; ext = "png"; }
                else if ("image/webp".equals(mime)) { outBytes = rawBytes; ext = "webp"; }
            }
            if (outBytes == null) {
                int sample = 1;
                while (largest / sample > maxDim * 2) sample *= 2;
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                Bitmap bmp = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, opts);
                if (bmp == null) return null;
                float scale = Math.min(1f, (float) maxDim / Math.max(bmp.getWidth(), bmp.getHeight()));
                if (scale < 1f) {
                    int w = Math.max(1, Math.round(bmp.getWidth() * scale));
                    int h = Math.max(1, Math.round(bmp.getHeight() * scale));
                    Bitmap scaled = Bitmap.createScaledBitmap(bmp, w, h, true);
                    bmp.recycle();
                    bmp = scaled;
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, 95, out);
                bmp.recycle();
                outBytes = out.toByteArray();
                ext = "jpg";
            }
            File target = new File(dir, base + "." + ext);
            File tmp = new File(dir, base + "." + ext + ".tmp" + Thread.currentThread().getId());
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(outBytes);
            }
            if (!tmp.renameTo(target)) {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
            return target.isFile() ? target.getAbsolutePath() : null;
        } catch (Exception e) {
            return null;
        }
    }

    /** Saves a data: URL cover (libraries imported before covers became files) and returns its path. */
    @PluginMethod
    public void storeCoverFile(PluginCall call) {
        String dataUrl = call.getString("dataUrl", "");
        scanExecutor.execute(() -> {
            JSObject res = new JSObject();
            try {
                int comma = dataUrl == null ? -1 : dataUrl.indexOf(',');
                if (comma < 0) { call.resolve(res); return; }
                byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
                File dir = new File(getContext().getFilesDir(), "covers");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                String base;
                try {
                    java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-1");
                    byte[] d = md.digest(bytes);
                    StringBuilder sb = new StringBuilder("m");
                    for (int i = 0; i < 12; i++) sb.append(String.format(Locale.ROOT, "%02x", d[i]));
                    base = sb.toString();
                } catch (Exception e) {
                    base = "m" + Integer.toHexString(java.util.Arrays.hashCode(bytes));
                }
                File existing = findExistingCover(dir, base);
                String path = existing != null ? existing.getAbsolutePath() : writeCoverFile(dir, base, bytes);
                if (path != null) res.put("path", path);
            } catch (Exception ignored) {}
            call.resolve(res);
        });
    }

    private void collectFilesRecursive(
        File dir,
        String folderLabel,
        List<ScannedDoc> audioDocs,
        Map<String, String> lrcByBase
    ) {
        File[] children = dir.listFiles();
        if (children == null) return;

        for (File child : children) {
            if (child == null) continue;
            if (child.isDirectory()) {
                if (child.getName().startsWith(".")) continue;
                collectFilesRecursive(child, child.getName(), audioDocs, lrcByBase);
                continue;
            }
            String name = child.getName();
            String lower = name.toLowerCase(Locale.ROOT);
            if (lower.endsWith(".lrc")) {
                try (FileInputStream fis = new FileInputStream(child)) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    int read;
                    while ((read = fis.read(buf)) != -1) {
                        out.write(buf, 0, read);
                    }
                    String lrcText = new String(out.toByteArray(), StandardCharsets.UTF_8);
                    if (!lrcText.isEmpty()) {
                        String base = lower.replaceFirst("\\.lrc$", "").trim();
                        lrcByBase.put(base, lrcText);
                    }
                } catch (Exception ignored) {}
            } else if (isAudioFile(lower, null)) {
                ScannedDoc d = new ScannedDoc();
                d.uri = Uri.fromFile(child);
                d.name = name;
                d.mime = "audio/*";
                d.size = child.length();
                d.folderName = (folderLabel == null || folderLabel.isEmpty()) ? "Música Local" : folderLabel;
                audioDocs.add(d);
            }
        }
    }

    @PluginMethod
    public void pickAndScanFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        String initialPath = call.getString("initialPath", "");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && initialPath != null && !initialPath.trim().isEmpty()) {
            String clean = initialPath.trim().replaceAll("^/+", "").replaceAll("/+$", "");
            if (clean.startsWith("storage/emulated/0/")) {
                clean = clean.substring("storage/emulated/0/".length());
            }
            if (!clean.isEmpty()) {
                Uri initialUri = Uri.parse(
                    "content://com.android.externalstorage.documents/document/" +
                    Uri.encode("primary:" + clean)
                );
                intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, initialUri);
            }
        }
        startActivityForResult(call, intent, "onFolderPicked");
    }

    @ActivityCallback
    private void onFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject res = new JSObject();
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            JSObject res = new JSObject();
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }

        try {
            getContext().getContentResolver().takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
        } catch (Exception ignored) {}

        getContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(KEY_LAST_DIRECT_PATH)
            .putString(KEY_LAST_TREE_URI, treeUri.toString())
            .apply();

        JSObject started = new JSObject();
        started.put("started", true);
        started.put("treeUri", treeUri.toString());
        call.resolve(started);

        scanExecutor.execute(() -> scanTreeInBackground(treeUri));
    }

    private void scanTreeInBackground(Uri treeUri) {
        ContentResolver resolver = getContext().getContentResolver();
        String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);

        scanTreeStreaming(resolver, treeUri, rootDocId);
    }

    /**
     * Folder-picker scan, streamed: every listed folder's songs go straight to the extraction
     * workers while the remaining folders are still being listed. Listing through the
     * DocumentsProvider costs ~25ms per file on mid-range phones (~30s for 1,000+ songs), so
     * listing first and extracting after doubled the wait. Progress is reported from the start.
     */
    private void scanTreeStreaming(ContentResolver resolver, Uri treeUri, String rootDocId) {
        long t0 = SystemClock.uptimeMillis();
        JSObject startEvt = new JSObject();
        startEvt.put("total", 0);
        startEvt.put("listing", true);
        notifyListeners("folderScanStart", startEvt);

        File coverDir = new File(getContext().getFilesDir(), "covers");
        //noinspection ResultOfMethodCallIgnored
        coverDir.mkdirs();
        int cores = Runtime.getRuntime().availableProcessors();
        int override = scanThreadsOverride;
        scanThreadsOverride = 0;
        int threads = override > 0 ? override : Math.max(2, Math.min(6, cores - 2));

        ExecutorService extractPool = Executors.newFixedThreadPool(threads, r -> {
            Thread th = new Thread(r, "sounder-scan-worker");
            th.setPriority(Thread.MIN_PRIORITY + 1);
            return th;
        });
        ExecutorCompletionService<JSObject> ecs = new ExecutorCompletionService<>(extractPool);
        ConcurrentHashMap<String, String> lrcByBase = new ConcurrentHashMap<>();
        java.util.concurrent.atomic.AtomicInteger submitted = new java.util.concurrent.atomic.AtomicInteger();
        java.util.concurrent.atomic.AtomicBoolean listingDone = new java.util.concurrent.atomic.AtomicBoolean(false);

        Thread lister = new Thread(() -> {
            ExecutorService listPool = Executors.newFixedThreadPool(4, r -> {
                Thread th = new Thread(r, "sounder-scan-list");
                th.setPriority(Thread.MIN_PRIORITY + 1);
                return th;
            });
            try {
                List<String[]> level = new ArrayList<>();
                level.add(new String[]{rootDocId, rootDocId});
                while (!level.isEmpty()) {
                    java.util.concurrent.ExecutorCompletionService<DirListing> lcs =
                        new java.util.concurrent.ExecutorCompletionService<>(listPool);
                    for (String[] dir : level) {
                        lcs.submit(() -> {
                            DirListing out = new DirListing();
                            collectDocsRecursive(resolver, treeUri, dir[0], dir[1], out.docs, out.lrc, out.subdirs);
                            return out;
                        });
                    }
                    List<String[]> next = new ArrayList<>();
                    for (int i = 0; i < level.size(); i++) {
                        try {
                            DirListing r = lcs.take().get();
                            // A folder's lyrics are known before its songs are queued
                            lrcByBase.putAll(r.lrc);
                            for (ScannedDoc doc : r.docs) {
                                submitted.incrementAndGet();
                                ecs.submit(() -> extractAudioMeta(doc, lrcByBase, coverDir));
                            }
                            next.addAll(r.subdirs);
                        } catch (Exception ignored) {}
                    }
                    level = next;
                }
            } finally {
                listPool.shutdown();
                listingDone.set(true);
            }
        }, "sounder-scan-lister");
        lister.setPriority(Thread.MIN_PRIORITY + 1);
        lister.start();

        JSArray batch = new JSArray();
        int done = 0;
        boolean firstSent = false;
        long lastEmit = SystemClock.uptimeMillis();
        try {
            while (true) {
                boolean finished = listingDone.get() && done >= submitted.get();
                if (finished) break;
                java.util.concurrent.Future<JSObject> fu = null;
                try {
                    fu = ecs.poll(150, java.util.concurrent.TimeUnit.MILLISECONDS);
                } catch (InterruptedException ignored) {}
                if (fu != null) {
                    done++;
                    try {
                        JSObject item = fu.get();
                        if (item != null) batch.put(item);
                    } catch (Exception ignored) {}
                }
                long now = SystemClock.uptimeMillis();
                boolean listing = !listingDone.get();
                int total = submitted.get();
                boolean last = !listing && done >= total;
                boolean flush = last
                    || (!firstSent && batch.length() >= 8)
                    || batch.length() >= 150
                    || now - lastEmit >= 700;
                if (flush && (batch.length() > 0 || last || now - lastEmit >= 700)) {
                    JSObject batchEvt = new JSObject();
                    batchEvt.put("done", done);
                    batchEvt.put("total", total);
                    batchEvt.put("listing", listing);
                    batchEvt.put("tracks", batch);
                    notifyListeners("folderScanBatch", batchEvt);
                    if (batch.length() > 0) firstSent = true;
                    batch = new JSArray();
                    lastEmit = now;
                }
            }
        } finally {
            extractPool.shutdown();
        }

        JSObject endEvt = new JSObject();
        endEvt.put("total", done);
        endEvt.put("elapsedMs", SystemClock.uptimeMillis() - t0);
        endEvt.put("threads", threads);
        notifyListeners("folderScanComplete", endEvt);
    }

    /** Marks a lyrics map value that is a document URI still to be read, not the lyrics text. */
    private static final String LRC_URI_PREFIX = "\u0000lrc-uri:";

    private static class DirListing {
        final List<ScannedDoc> docs = new ArrayList<>();
        final Map<String, String> lrc = new HashMap<>();
        final List<String[]> subdirs = new ArrayList<>();
    }

    private void collectDocsRecursive(
        ContentResolver resolver,
        Uri treeUri,
        String parentDocId,
        String folderLabel,
        List<ScannedDoc> audioDocs,
        Map<String, String> lrcByBase
    ) {
        collectDocsRecursive(resolver, treeUri, parentDocId, folderLabel, audioDocs, lrcByBase, null);
    }

    /** Lists one folder; subfolders go to subdirsOut when given (no recursion), else recursed into. */
    private void collectDocsRecursive(
        ContentResolver resolver,
        Uri treeUri,
        String parentDocId,
        String folderLabel,
        List<ScannedDoc> audioDocs,
        Map<String, String> lrcByBase,
        List<String[]> subdirsOut
    ) {
        collectDocsRecursiveImpl(resolver, treeUri, parentDocId, folderLabel, audioDocs, lrcByBase, subdirsOut);
    }

    private void collectDocsRecursiveImpl(
        ContentResolver resolver,
        Uri treeUri,
        String parentDocId,
        String folderLabel,
        List<ScannedDoc> audioDocs,
        Map<String, String> lrcByBase,
        List<String[]> subdirsOut
    ) {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] projection = new String[]{
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE
        };

        try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
            if (cursor == null) return;
            while (cursor.moveToNext()) {
                String docId = cursor.getString(0);
                String name = cursor.getString(1);
                String mime = cursor.getString(2);
                long size = cursor.isNull(3) ? 0L : cursor.getLong(3);
                if (name == null) continue;

                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    // Hidden folders (.thumbnails, .trash...) never hold the user's music
                    if (name.startsWith(".")) continue;
                    if (subdirsOut != null) subdirsOut.add(new String[]{docId, name});
                    else collectDocsRecursive(resolver, treeUri, docId, name, audioDocs, lrcByBase, null);
                } else {
                    String lower = name.toLowerCase(Locale.ROOT);
                    if (lower.endsWith(".lrc")) {
                        // Only remember where the lyrics are: opening each .lrc here (~40ms
                        // through the provider) made listing 750 lyric files take ~30s. The
                        // scan workers read it in parallel with the matching song.
                        Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                        String base = lower.replaceFirst("\\.lrc$", "").trim();
                        lrcByBase.put(base, LRC_URI_PREFIX + docUri);
                    } else if (isAudioFile(lower, mime)) {
                        ScannedDoc d = new ScannedDoc();
                        d.uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                        d.name = name;
                        d.mime = mime != null ? mime : "audio/mpeg";
                        d.size = size;
                        d.folderName = folderLabel.contains(":") ? "Música Local" : folderLabel;
                        audioDocs.add(d);
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    private boolean isAudioFile(String lowerName, String mime) {
        if (mime != null && mime.startsWith("audio/")) return true;
        return lowerName.endsWith(".mp3")
            || lowerName.endsWith(".flac")
            || lowerName.endsWith(".wav")
            || lowerName.endsWith(".m4a")
            || lowerName.endsWith(".ogg")
            || lowerName.endsWith(".aac")
            || lowerName.endsWith(".opus")
            || lowerName.endsWith(".webm");
    }

    private String readTextUri(ContentResolver resolver, Uri uri) {
        try (InputStream is = resolver.openInputStream(uri)) {
            if (is == null) return null;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            int total = 0;
            while ((n = is.read(buf)) > 0 && total < 256 * 1024) {
                bos.write(buf, 0, n);
                total += n;
            }
            return bos.toString("UTF-8");
        } catch (Exception e) {
            return null;
        }
    }

    private JSObject extractAudioMeta(ScannedDoc doc, Map<String, String> lrcByBase, File coverDir) {
        JSObject obj = new JSObject();
        obj.put("uri", doc.uri.toString());
        obj.put("fileName", doc.name);
        obj.put("size", doc.size);
        obj.put("folderName", doc.folderName);

        String baseKey = doc.name.replaceFirst("\\.[^.]+$", "").toLowerCase(Locale.ROOT).trim();
        String lrcEntry = lrcByBase.get(baseKey);
        if (lrcEntry != null && lrcEntry.startsWith(LRC_URI_PREFIX)) {
            lrcEntry = readTextUri(getContext().getContentResolver(), Uri.parse(lrcEntry.substring(LRC_URI_PREFIX.length())));
        }
        if (lrcEntry != null && !lrcEntry.isEmpty()) {
            obj.put("lrcText", lrcEntry);
        }

        String ext = "mp3";
        int dot = doc.name.lastIndexOf('.');
        if (dot >= 0 && dot < doc.name.length() - 1) {
            ext = doc.name.substring(dot + 1).toLowerCase(Locale.ROOT);
        }
        obj.put("formatLabel", ext);

        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(getContext(), doc.uri);
            String title = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
            String artist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            String albumArtist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
            String album = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM);
            String genre = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE);
            String yearStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR);
            String dateStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE);
            String trackNumStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER);
            String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);

            if (title != null && !title.trim().isEmpty()) obj.put("title", title.trim());
            String resolvedArtist = (artist != null && !artist.trim().isEmpty()) ? artist.trim()
                : (albumArtist != null && !albumArtist.trim().isEmpty() ? albumArtist.trim() : null);
            if (resolvedArtist != null) obj.put("artist", resolvedArtist);
            if (album != null && !album.trim().isEmpty()) obj.put("album", album.trim());
            if (genre != null && !genre.trim().isEmpty()) obj.put("genre", genre.trim());

            String rawDateCandidate = (yearStr != null && !yearStr.trim().isEmpty()) ? yearStr : dateStr;
            if (rawDateCandidate != null) {
                try {
                    java.util.regex.Matcher ym = java.util.regex.Pattern
                        .compile("(19\\d{2}|20[0-3]\\d)")
                        .matcher(rawDateCandidate);
                    if (ym.find()) {
                        obj.put("year", Integer.parseInt(ym.group(1)));
                    }
                } catch (Exception ignored) {}
            }

            if (trackNumStr != null && !trackNumStr.trim().isEmpty()) {
                try {
                    String firstPart = trackNumStr.trim().split("/")[0].replaceAll("[^0-9]", "");
                    if (!firstPart.isEmpty()) {
                        int tn = Integer.parseInt(firstPart);
                        if (tn > 0 && tn < 999) obj.put("trackNumber", tn);
                    }
                } catch (Exception ignored) {}
            }

            int durationSec = 180;
            if (durStr != null) {
                try {
                    durationSec = Math.max(1, (int) Math.round(Long.parseLong(durStr) / 1000.0));
                } catch (Exception ignored) {}
            }
            obj.put("durationSec", durationSec);

            int[] headerSpecs = probeFastStreamHeader(doc.uri, ext);
            int sampleRateHz = headerSpecs[0];
            int bitDepth = headerSpecs[1];
            int channels = headerSpecs[2] > 0 ? headerSpecs[2] : 2;
            if (sampleRateHz <= 0) {
                try {
                    String srStr = mmr.extractMetadata(38); // METADATA_KEY_SAMPLERATE (API 31+)
                    if (srStr != null && !srStr.trim().isEmpty()) {
                        sampleRateHz = Integer.parseInt(srStr.trim());
                    }
                } catch (Exception ignored) {}
            }
            if (bitDepth <= 0) {
                try {
                    String bpsStr = mmr.extractMetadata(39); // METADATA_KEY_BITS_PER_SAMPLE (API 31+)
                    if (bpsStr != null && !bpsStr.trim().isEmpty()) {
                        bitDepth = Integer.parseInt(bpsStr.trim());
                    }
                } catch (Exception ignored) {}
            }
            if (sampleRateHz <= 0) {
                sampleRateHz = ("flac".equals(ext) || "wav".equals(ext)) ? 48000 : 44100;
            }
            if (bitDepth <= 0) {
                bitDepth = 16;
            }
            int bitrateKbps = 0;
            try {
                String brStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE);
                if (brStr != null && !brStr.trim().isEmpty()) {
                    bitrateKbps = Math.round(Integer.parseInt(brStr.trim()) / 1000f);
                }
            } catch (Exception ignored) {}
            if (bitrateKbps <= 0 && doc.size > 0 && durationSec > 0) {
                bitrateKbps = Math.max(64, Math.round((doc.size * 8f) / durationSec / 1000f));
            }
            obj.put("sampleRateHz", sampleRateHz);
            obj.put("bitDepth", bitDepth);
            obj.put("channels", channels);
            if (bitrateKbps > 0) obj.put("bitrateKbps", bitrateKbps);

            // One cover per album: tracks of an already-seen album (this session or a previous
            // scan) reuse its file and skip reading/decoding the embedded picture entirely.
            // Tracks without an album tag get their own key (a folder may mix unrelated songs).
            String albumTag = album != null ? album.trim().toLowerCase(Locale.ROOT) : "";
            String artistTag = albumArtist != null && !albumArtist.trim().isEmpty()
                ? albumArtist.trim().toLowerCase(Locale.ROOT)
                : (resolvedArtist != null ? resolvedArtist.toLowerCase(Locale.ROOT) : "");
            String coverKey = albumTag.isEmpty() ? "file:" + doc.uri : "album:" + artistTag + "|" + albumTag;
            String coverPath = scanCoverByAlbum.get(coverKey);
            if (coverPath != null && !new File(coverPath).isFile()) coverPath = null;
            String base = coverFileBase(coverKey);
            if (coverPath == null && coverDir != null) {
                File existing = findExistingCover(coverDir, base);
                if (existing != null) coverPath = existing.getAbsolutePath();
            }
            if (coverPath == null && coverDir != null) {
                byte[] pic = mmr.getEmbeddedPicture();
                if (pic != null && pic.length > 0) coverPath = writeCoverFile(coverDir, base, pic);
            }
            if (coverPath != null) {
                scanCoverByAlbum.put(coverKey, coverPath);
                obj.put("coverPath", coverPath);
            }
        } catch (Exception ignored) {
            obj.put("durationSec", 180);
        } finally {
            try {
                mmr.release();
            } catch (Exception ignored) {}
        }

        return obj;
    }

    /** Returns [sampleRateHz, bitDepth, channels] from FLAC STREAMINFO or WAV fmt header, or [0, 0, 0]. */
    private int[] probeFastStreamHeader(Uri uri, String ext) {
        int[] out = new int[]{0, 0, 0};
        if (uri == null || (!"flac".equals(ext) && !"wav".equals(ext))) return out;
        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            if (is == null) return out;
            byte[] buf = new byte[4096];
            int n = is.read(buf);
            if (n < 36) return out;
            if ("flac".equals(ext)) {
                int pos = 0;
                if (buf[0] == 'I' && buf[1] == 'D' && buf[2] == '3') {
                    int tagSize = ((buf[6] & 0x7F) << 21) | ((buf[7] & 0x7F) << 14) | ((buf[8] & 0x7F) << 7) | (buf[9] & 0x7F);
                    pos = Math.min(n - 38, 10 + tagSize);
                    while (pos + 4 < n && !(buf[pos] == 'f' && buf[pos + 1] == 'L' && buf[pos + 2] == 'a' && buf[pos + 3] == 'C')) {
                        pos++;
                    }
                }
                if (pos + 26 <= n && buf[pos] == 'f' && buf[pos + 1] == 'L' && buf[pos + 2] == 'a' && buf[pos + 3] == 'C') {
                    int bType = buf[pos + 4] & 0x7F;
                    if (bType == 0) {
                        int d = pos + 8;
                        int sr = ((buf[d + 10] & 0xFF) << 12) | ((buf[d + 11] & 0xFF) << 4) | ((buf[d + 12] & 0xF0) >>> 4);
                        int ch = ((buf[d + 12] & 0x0E) >>> 1) + 1;
                        int bps = (((buf[d + 12] & 0x01) << 4) | ((buf[d + 13] & 0xF0) >>> 4)) + 1;
                        if (sr >= 8000 && sr <= 384000) out[0] = sr;
                        if (bps >= 8 && bps <= 32) out[1] = bps;
                        if (ch >= 1 && ch <= 8) out[2] = ch;
                    }
                }
            } else if ("wav".equals(ext)) {
                if (buf[0] == 'R' && buf[1] == 'I' && buf[2] == 'F' && buf[3] == 'F' &&
                    buf[8] == 'W' && buf[9] == 'A' && buf[10] == 'V' && buf[11] == 'E') {
                    int off = 12;
                    while (off + 8 <= n) {
                        boolean isFmt = buf[off] == 'f' && buf[off + 1] == 'm' && buf[off + 2] == 't' && buf[off + 3] == ' ';
                        int cSize = (buf[off + 4] & 0xFF) | ((buf[off + 5] & 0xFF) << 8) | ((buf[off + 6] & 0xFF) << 16) | ((buf[off + 7] & 0xFF) << 24);
                        off += 8;
                        if (isFmt && off + 16 <= n) {
                            int ch = (buf[off + 2] & 0xFF) | ((buf[off + 3] & 0xFF) << 8);
                            int sr = (buf[off + 4] & 0xFF) | ((buf[off + 5] & 0xFF) << 8) | ((buf[off + 6] & 0xFF) << 16) | ((buf[off + 7] & 0xFF) << 24);
                            int bps = (buf[off + 14] & 0xFF) | ((buf[off + 15] & 0xFF) << 8);
                            if (sr >= 8000 && sr <= 384000) out[0] = sr;
                            if (bps >= 8 && bps <= 32) out[1] = bps;
                            if (ch >= 1 && ch <= 8) out[2] = ch;
                            break;
                        }
                        if (cSize < 0) break;
                        off += cSize + (cSize & 1);
                    }
                }
            }
        } catch (Exception ignored) {}
        return out;
    }

    private String compressCoverToDataUrl(byte[] rawBytes) {
        try {
            if (rawBytes == null || rawBytes.length == 0) return null;
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, bounds);

            int maxDim = 1400;
            int largest = Math.max(bounds.outWidth, bounds.outHeight);

            // Preserve original untouched embedded artwork bytes at maximum quality when <= 1400px and <= 1.2MB
            if (largest > 0 && largest <= maxDim && rawBytes.length <= 1_200_000) {
                String mime = bounds.outMimeType;
                if ("image/jpeg".equals(mime) || "image/png".equals(mime) || "image/webp".equals(mime)) {
                    return "data:" + mime + ";base64," + Base64.encodeToString(rawBytes, Base64.NO_WRAP);
                }
            }

            int sample = 1;
            while (largest / sample > maxDim * 2) {
                sample *= 2;
            }

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            Bitmap bmp = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, opts);
            if (bmp == null) return null;

            float scale = Math.min(1f, (float) maxDim / Math.max(bmp.getWidth(), bmp.getHeight()));
            if (scale < 1f) {
                int w = Math.max(1, Math.round(bmp.getWidth() * scale));
                int h = Math.max(1, Math.round(bmp.getHeight() * scale));
                Bitmap scaled = Bitmap.createScaledBitmap(bmp, w, h, true);
                bmp.recycle();
                bmp = scaled;
            }

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 95, out);
            bmp.recycle();
            return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }

    @PluginMethod
    public void extractHighResCover(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null || uriStr.isEmpty()) {
            JSObject empty = new JSObject();
            empty.put("coverDataUrl", "");
            call.resolve(empty);
            return;
        }
        playbackExecutor.execute(() -> {
            String coverDataUrl = "";
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(getContext(), Uri.parse(uriStr));
                byte[] pic = mmr.getEmbeddedPicture();
                if (pic != null && pic.length > 0) {
                    String encoded = compressCoverToDataUrl(pic);
                    if (encoded != null) coverDataUrl = encoded;
                }
            } catch (Exception ignored) {
            } finally {
                try { mmr.release(); } catch (Exception ignored) {}
            }
            JSObject res = new JSObject();
            res.put("coverDataUrl", coverDataUrl);
            call.resolve(res);
        });
    }

    private String resolveAudioExtension(String formatLabel, Uri uri) {
        if (formatLabel != null) {
            String clean = formatLabel.trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
            if (clean.equals("flac") || clean.equals("mp3") || clean.equals("m4a") ||
                clean.equals("ogg") || clean.equals("opus") || clean.equals("wav") ||
                clean.equals("aac") || clean.equals("webm")) {
                return clean;
            }
        }
        try {
            String mime = getContext().getContentResolver().getType(uri);
            if (mime != null) {
                String m = mime.toLowerCase(Locale.ROOT);
                if (m.contains("flac")) return "flac";
                if (m.contains("mpeg") || m.contains("mp3")) return "mp3";
                if (m.contains("mp4") || m.contains("m4a") || m.contains("aac")) return "m4a";
                if (m.contains("opus")) return "opus";
                if (m.contains("ogg")) return "ogg";
                if (m.contains("wav")) return "wav";
                if (m.contains("webm")) return "webm";
            }
        } catch (Exception ignored) {}
        String uriLower = uri.toString().toLowerCase(Locale.ROOT);
        if (uriLower.contains(".flac")) return "flac";
        if (uriLower.contains(".m4a")) return "m4a";
        if (uriLower.contains(".ogg")) return "ogg";
        if (uriLower.contains(".opus")) return "opus";
        if (uriLower.contains(".wav")) return "wav";
        if (uriLower.contains(".aac")) return "aac";
        if (uriLower.contains(".webm")) return "webm";
        return "mp3";
    }

    /**
     * Copies stream into outFile, stripping non-standard leading ID3v2 tags from FLAC files
     * so Chromium WebView's FLAC demuxer can decode them cleanly.
     */
    private void copyAudioStreamClean(InputStream rawIn, FileOutputStream fos, boolean isFlac) throws Exception {
        BufferedInputStream bis = new BufferedInputStream(rawIn, 65536);
        byte[] buf = new byte[65536];

        if (isFlac) {
            bis.mark(16);
            byte[] hdr = new byte[10];
            int readHdr = bis.read(hdr);
            if (readHdr == 10 && hdr[0] == 'I' && hdr[1] == 'D' && hdr[2] == '3') {
                int tagSize = ((hdr[6] & 0x7F) << 21)
                    | ((hdr[7] & 0x7F) << 14)
                    | ((hdr[8] & 0x7F) << 7)
                    | (hdr[9] & 0x7F);
                int footer = (hdr[5] & 0x10) != 0 ? 10 : 0;
                long toSkip = (long) tagSize + footer;
                while (toSkip > 0) {
                    long skipped = bis.skip(toSkip);
                    if (skipped <= 0) {
                        if (bis.read() == -1) break;
                        toSkip--;
                    } else {
                        toSkip -= skipped;
                    }
                }
                // Advance past any zero padding up to 'fLaC' magic header (max 4KB)
                int scanned = 0;
                int prev0 = -1, prev1 = -1, prev2 = -1;
                boolean foundFlacMagic = false;
                ByteArrayOutputStream probeBuf = new ByteArrayOutputStream();
                while (scanned < 4096) {
                    int b = bis.read();
                    if (b == -1) break;
                    probeBuf.write(b);
                    scanned++;
                    if (prev0 == 'f' && prev1 == 'L' && prev2 == 'a' && b == 'C') {
                        fos.write(new byte[]{'f', 'L', 'a', 'C'});
                        foundFlacMagic = true;
                        break;
                    }
                    prev0 = prev1;
                    prev1 = prev2;
                    prev2 = b;
                }
                if (!foundFlacMagic) {
                    fos.write(probeBuf.toByteArray());
                }
            } else {
                bis.reset();
            }
        }

        int n;
        while ((n = bis.read(buf)) > 0) {
            fos.write(buf, 0, n);
        }
    }

    @PluginMethod
    public void prepareAudioUrl(PluginCall call) {
        String uriStr = call.getString("uri");
        String trackId = call.getString("trackId", "current");
        String formatLabel = call.getString("formatLabel", "");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("Missing uri");
            return;
        }
        playbackExecutor.execute(() -> {
            File tmpFile = null;
            try {
                Uri uri = Uri.parse(uriStr);
                String ext = resolveAudioExtension(formatLabel, uri);
                File cacheDir = new File(getContext().getCacheDir(), "sounder_audio");
                if (!cacheDir.exists()) cacheDir.mkdirs();

                String safeId = trackId.replaceAll("[^a-zA-Z0-9_-]", "_");
                File outFile = new File(cacheDir, "trk_" + safeId + "." + ext);

                // Clean old cached files if more than 10 exist (keep current track)
                File[] existing = cacheDir.listFiles();
                if (existing != null && existing.length > 10) {
                    for (File f : existing) {
                        if (!f.getName().contains(safeId)) {
                            f.delete();
                        }
                    }
                }

                if (!outFile.exists() || outFile.length() == 0) {
                    tmpFile = new File(cacheDir, "trk_" + safeId + "_" + System.nanoTime() + ".tmp");
                    try (InputStream is = getContext().getContentResolver().openInputStream(uri);
                         FileOutputStream fos = new FileOutputStream(tmpFile)) {
                        if (is == null) {
                            call.reject("Cannot open stream");
                            return;
                        }
                        copyAudioStreamClean(is, fos, "flac".equals(ext));
                        fos.flush();
                    }
                    if (outFile.exists()) outFile.delete();
                    if (!tmpFile.renameTo(outFile)) {
                        // Fallback if atomic rename fails across paths
                        try (InputStream fis = new java.io.FileInputStream(tmpFile);
                             FileOutputStream fos = new FileOutputStream(outFile)) {
                            byte[] buf = new byte[65536];
                            int n;
                            while ((n = fis.read(buf)) > 0) fos.write(buf, 0, n);
                        }
                        tmpFile.delete();
                    }
                    tmpFile = null;
                }

                String localUrl = getBridge().getLocalUrl() + "/_capacitor_file_" + outFile.getAbsolutePath();
                JSObject res = new JSObject();
                res.put("url", localUrl);
                res.put("ext", ext);
                call.resolve(res);
            } catch (Exception e) {
                if (tmpFile != null && tmpFile.exists()) {
                    tmpFile.delete();
                }
                call.reject("Failed to prepare audio: " + e.getMessage());
            }
        });
    }

    // -------------------------------------------------------------------------
    // Native Android MediaPlayer fallback (direct content:// playback for
    // 24-bit/high-res FLAC or any track WebView <audio> fails to decode)
    // -------------------------------------------------------------------------
    private void stopNativeProgressLoop() {
        if (nativeProgressRunnable != null) {
            mainHandler.removeCallbacks(nativeProgressRunnable);
            nativeProgressRunnable = null;
        }
    }

    private void startNativeProgressLoop(final long sessionId) {
        stopNativeProgressLoop();
        nativeProgressRunnable = new Runnable() {
            @Override
            public void run() {
                if (sessionId != nativePlaySessionId || nativePlayer == null || !nativePlayerPrepared) {
                    return;
                }
                try {
                    boolean playing = nativePlayer.isPlaying();
                    double curSec = Math.max(0, nativePlayer.getCurrentPosition() / 1000.0);
                    double durSec = Math.max(0, nativePlayer.getDuration() / 1000.0);
                    JSObject evt = new JSObject();
                    evt.put("currentTime", curSec);
                    evt.put("duration", durSec);
                    evt.put("isPlaying", playing);
                    notifyListeners("nativeAudioTime", evt);
                    if (playing) {
                        mainHandler.postDelayed(this, 250);
                    }
                } catch (Exception ignored) {}
            }
        };
        mainHandler.post(nativeProgressRunnable);
    }

    private void releaseNativePlayer() {
        nativePlaySessionId++;
        stopNativeProgressLoop();
        directPcmActive = false;
        directPcmPaused = false;
        directPcmSeekUs = -1L;

        AudioTrack trackToUnblock = directPcmTrack;
        if (trackToUnblock != null) {
            try {
                if (trackToUnblock.getPlayState() == AudioTrack.PLAYSTATE_PLAYING ||
                    trackToUnblock.getPlayState() == AudioTrack.PLAYSTATE_PAUSED) {
                    trackToUnblock.pause();
                    trackToUnblock.flush();
                }
            } catch (Exception ignored) {}
        }

        Thread worker = directPcmThread;
        directPcmThread = null;
        if (worker != null && worker != Thread.currentThread()) {
            try {
                worker.interrupt();
                worker.join(180);
            } catch (Exception ignored) {}
        }

        if (directPcmTrack != null) {
            try {
                directPcmTrack.release();
            } catch (Exception ignored) {}
            directPcmTrack = null;
        }
        clearPreferredUsbMixer(activeUsbMixerDevice);
        activeUsbMixerDevice = null;

        nativePlayerPrepared = false;
        if (nativePlayer != null) {
            try {
                if (nativePlayer.isPlaying()) {
                    nativePlayer.stop();
                }
            } catch (Exception ignored) {}
            try {
                nativePlayer.reset();
            } catch (Exception ignored) {}
            try {
                nativePlayer.release();
            } catch (Exception ignored) {}
            nativePlayer = null;
        }
    }

    private AudioDeviceInfo findPreferredOutputDevice() {
        ensureAudioFocusSetup();
        if (audioManager == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return null;
        AudioDeviceInfo[] outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
        AudioDeviceInfo usb = null;
        AudioDeviceInfo wired = null;
        AudioDeviceInfo bt = null;
        AudioDeviceInfo speaker = null;
        for (AudioDeviceInfo dev : outputs) {
            if (dev == null || !dev.isSink()) continue;
            int t = dev.getType();
            if (t == AudioDeviceInfo.TYPE_USB_DEVICE || t == AudioDeviceInfo.TYPE_USB_HEADSET || t == AudioDeviceInfo.TYPE_USB_ACCESSORY) {
                if (usb == null) usb = dev;
            } else if (t == AudioDeviceInfo.TYPE_WIRED_HEADSET || t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || t == AudioDeviceInfo.TYPE_AUX_LINE) {
                if (wired == null) wired = dev;
            } else if (t == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && t == AudioDeviceInfo.TYPE_BLE_HEADSET)) {
                if (bt == null) bt = dev;
            } else if (t == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                if (speaker == null) speaker = dev;
            }
        }
        if (usb != null) return usb;
        if (wired != null) return wired;
        if (bt != null) return bt;
        return speaker;
    }

    private String describeOutputRoute(AudioDeviceInfo dev) {
        if (dev == null) return "Phone DAC";
        int t = dev.getType();
        if (t == AudioDeviceInfo.TYPE_USB_DEVICE || t == AudioDeviceInfo.TYPE_USB_HEADSET || t == AudioDeviceInfo.TYPE_USB_ACCESSORY) {
            return "Direct USB";
        }
        if (t == AudioDeviceInfo.TYPE_WIRED_HEADSET || t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || t == AudioDeviceInfo.TYPE_AUX_LINE) {
            return "Wired Output";
        }
        if (t == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && t == AudioDeviceInfo.TYPE_BLE_HEADSET)) {
            return "Bluetooth";
        }
        return "Built-in DAC";
    }

    private boolean isUsbAudioDevice(AudioDeviceInfo dev) {
        if (dev == null) return false;
        int devType = dev.getType();
        return devType == AudioDeviceInfo.TYPE_USB_DEVICE || devType == AudioDeviceInfo.TYPE_USB_HEADSET;
    }

    private void clearPreferredUsbMixer(AudioDeviceInfo usbDevice) {
        if (usbDevice == null || Build.VERSION.SDK_INT < 34 || audioManager == null) return;
        try {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
            java.lang.reflect.Method clearMethod = AudioManager.class.getMethod(
                "clearPreferredMixerAttributes", AudioAttributes.class, AudioDeviceInfo.class
            );
            clearMethod.invoke(audioManager, attrs, usbDevice);
        } catch (Exception ignored) {}
    }

    /**
     * Read-only query: checks if an Android 14+ USB DAC exposes MIXER_BEHAVIOR_BIT_PERFECT
     * at the exact target sampleRateHz (never mutates AudioManager state).
     * Returns the preferred AudioFormat encoding constant if matched, or -1 if unavailable.
     */
    private int findSupportedBitPerfectUsbEncoding(AudioDeviceInfo usbDevice, int sampleRateHz, int channelCount, int preferredEncoding) {
        if (!isUsbAudioDevice(usbDevice) || Build.VERSION.SDK_INT < 34) return -1;
        ensureAudioFocusSetup();
        if (audioManager == null) return -1;
        try {
            Class<?> mixerAttrsClass = Class.forName("android.media.AudioMixerAttributes");
            int bitPerfectConst = mixerAttrsClass.getField("MIXER_BEHAVIOR_BIT_PERFECT").getInt(null);
            java.lang.reflect.Method getSupported = AudioManager.class.getMethod("getSupportedMixerAttributes", AudioDeviceInfo.class);
            @SuppressWarnings("unchecked")
            List<?> supported = (List<?>) getSupported.invoke(audioManager, usbDevice);
            if (supported == null || supported.isEmpty()) return -1;
            java.lang.reflect.Method getBehavior = mixerAttrsClass.getMethod("getMixerBehavior");
            java.lang.reflect.Method getFormat = mixerAttrsClass.getMethod("getFormat");

            int[] priority = new int[] {
                preferredEncoding,
                ENC_PCM_24BIT_PACKED,
                ENC_PCM_32BIT,
                ENC_PCM_FLOAT,
                ENC_PCM_16BIT,
            };

            for (int candidateEnc : priority) {
                for (Object attrs : supported) {
                    int behavior = (Integer) getBehavior.invoke(attrs);
                    if (behavior != bitPerfectConst) continue;
                    AudioFormat fmt = (AudioFormat) getFormat.invoke(attrs);
                    if (fmt == null) continue;
                    if (fmt.getSampleRate() != sampleRateHz) continue;
                    if (fmt.getChannelCount() > 0 && fmt.getChannelCount() != channelCount) continue;
                    if (fmt.getEncoding() == candidateEnc) {
                        return candidateEnc;
                    }
                }
            }
        } catch (Exception ignored) {}
        return -1;
    }

    /**
     * Strict exact-match activation of Android 14+ (API 34+) MIXER_BEHAVIOR_BIT_PERFECT on USB DACs.
     * Only activates if sampleRateHz, channelCount AND exact pcmEncoding match AudioTrack's format.
     */
    private boolean tryEnableBitPerfectUsbMixer(AudioDeviceInfo usbDevice, int sampleRateHz, int channelCount, int pcmEncoding) {
        if (!isUsbAudioDevice(usbDevice) || Build.VERSION.SDK_INT < 34) return false;
        ensureAudioFocusSetup();
        if (audioManager == null) return false;
        try {
            Class<?> mixerAttrsClass = Class.forName("android.media.AudioMixerAttributes");
            int bitPerfectConst = mixerAttrsClass.getField("MIXER_BEHAVIOR_BIT_PERFECT").getInt(null);
            java.lang.reflect.Method getSupported = AudioManager.class.getMethod("getSupportedMixerAttributes", AudioDeviceInfo.class);
            @SuppressWarnings("unchecked")
            List<?> supported = (List<?>) getSupported.invoke(audioManager, usbDevice);
            if (supported == null || supported.isEmpty()) return false;
            java.lang.reflect.Method getBehavior = mixerAttrsClass.getMethod("getMixerBehavior");
            java.lang.reflect.Method getFormat = mixerAttrsClass.getMethod("getFormat");

            for (Object attrs : supported) {
                int behavior = (Integer) getBehavior.invoke(attrs);
                if (behavior != bitPerfectConst) continue;
                AudioFormat fmt = (AudioFormat) getFormat.invoke(attrs);
                if (fmt == null) continue;
                if (fmt.getSampleRate() == sampleRateHz
                    && fmt.getEncoding() == pcmEncoding
                    && (fmt.getChannelCount() <= 0 || fmt.getChannelCount() == channelCount)) {
                    java.lang.reflect.Method setPref = AudioManager.class.getMethod("setPreferredMixerAttributes", mixerAttrsClass, AudioDeviceInfo.class);
                    Boolean ok = (Boolean) setPref.invoke(audioManager, attrs, usbDevice);
                    if (Boolean.TRUE.equals(ok)) {
                        activeUsbMixerDevice = usbDevice;
                        return true;
                    }
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    private int bytesPerSampleForEncoding(int encoding) {
        if (encoding == ENC_PCM_FLOAT || encoding == ENC_PCM_32BIT) return 4;
        if (encoding == ENC_PCM_24BIT_PACKED) return 3;
        return 2;
    }

    private boolean isAudioTrackEncodingSupported(int sampleRateHz, int channelCount, int pcmEncoding) {
        int chMask = channelCount == 1 ? AudioFormat.CHANNEL_OUT_MONO : AudioFormat.CHANNEL_OUT_STEREO;
        try {
            int minBuf = AudioTrack.getMinBufferSize(sampleRateHz, chMask, pcmEncoding);
            return minBuf > 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    private AudioTrack buildHiResAudioTrack(int sampleRateHz, int channelCount, int pcmEncoding, AudioDeviceInfo preferredDevice) {
        int chMask = channelCount == 1 ? AudioFormat.CHANNEL_OUT_MONO : AudioFormat.CHANNEL_OUT_STEREO;
        int minBuf = AudioTrack.getMinBufferSize(sampleRateHz, chMask, pcmEncoding);
        int bps = bytesPerSampleForEncoding(pcmEncoding);
        if (minBuf <= 0) {
            minBuf = Math.max(8192, (sampleRateHz * channelCount * bps) / 10);
        }
        int frameBytes = Math.max(1, channelCount * bps);
        int bufBytes = Math.max(minBuf * 3, 24576);
        bufBytes = (bufBytes / frameBytes) * frameBytes;
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
        AudioFormat fmt = new AudioFormat.Builder()
            .setSampleRate(sampleRateHz)
            .setChannelMask(chMask)
            .setEncoding(pcmEncoding)
            .build();
        AudioTrack track = new AudioTrack.Builder()
            .setAudioAttributes(attrs)
            .setAudioFormat(fmt)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setBufferSizeInBytes(bufBytes)
            .build();
        if (preferredDevice != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && preferredDevice.getType() != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
            try {
                track.setPreferredDevice(preferredDevice);
            } catch (Exception ignored) {}
        }
        try {
            track.setVolume(nativeVolume);
        } catch (Exception ignored) {}
        return track;
    }

    /**
     * Reads decoded PCM bytes safely in little-endian order, validates floats against un-normalized
     * integer corruption, soft-clamps float peaks to [-0.9998f, +0.9998f], and converts cleanly
     * into targetEncoding when AudioTrack/USB DAC uses 24-bit packed, 32-bit int, 16-bit, or float.
     * Returns bytes written (>= 0) or CORRUPT_FLOAT_SENTINEL (-999) if source float stream is invalid.
     */
    private int writeNormalizedPcm(
        AudioTrack track,
        byte[] rawIn,
        int sizeBytes,
        int sourceEncoding,
        int targetEncoding
    ) {
        if (track == null || sizeBytes <= 0) return 0;
        int inBps = bytesPerSampleForEncoding(sourceEncoding);
        int sampleCount = sizeBytes / inBps;
        if (sampleCount <= 0) return 0;

        // 1. Validate Float samples if source is ENC_PCM_FLOAT (guards buggy OEM decoders)
        float[] floatSamples = null;
        if (sourceEncoding == ENC_PCM_FLOAT) {
            floatSamples = new float[sampleCount];
            for (int i = 0; i < sampleCount; i++) {
                int p = i * 4;
                int bits = (rawIn[p] & 0xFF)
                    | ((rawIn[p + 1] & 0xFF) << 8)
                    | ((rawIn[p + 2] & 0xFF) << 16)
                    | ((rawIn[p + 3] & 0xFF) << 24);
                float v = Float.intBitsToFloat(bits);
                if (Float.isNaN(v) || Float.isInfinite(v) || Math.abs(v) > 8.0f) {
                    return CORRUPT_FLOAT_SENTINEL;
                }
                if (v > 0.9998f) v = 0.9998f;
                else if (v < -0.9998f) v = -0.9998f;
                floatSamples[i] = v;
            }
            if (targetEncoding == ENC_PCM_FLOAT) {
                int written = 0;
                while (written < sampleCount && directPcmActive) {
                    int n = track.write(floatSamples, written, sampleCount - written, AudioTrack.WRITE_BLOCKING);
                    if (n <= 0) break;
                    written += n;
                }
                return written * 4;
            }
        }

        // 2. Direct identical integer PCM pass-through (exact bit-for-bit!)
        if (sourceEncoding == targetEncoding) {
            ByteBuffer wrapped = ByteBuffer.wrap(rawIn, 0, sampleCount * inBps);
            int remaining = sampleCount * inBps;
            int totalWritten = 0;
            while (remaining > 0 && directPcmActive) {
                int n = track.write(wrapped, remaining, AudioTrack.WRITE_BLOCKING);
                if (n <= 0) break;
                totalWritten += n;
                remaining -= n;
            }
            return totalWritten;
        }

        // 3. Convert integer PCM -> intermediate normalized double/float -> targetEncoding
        if (floatSamples == null) {
            floatSamples = new float[sampleCount];
            if (sourceEncoding == ENC_PCM_16BIT) {
                for (int i = 0; i < sampleCount; i++) {
                    int p = i * 2;
                    short s16 = (short) ((rawIn[p] & 0xFF) | ((rawIn[p + 1] & 0xFF) << 8));
                    floatSamples[i] = s16 / 32768.0f;
                }
            } else if (sourceEncoding == ENC_PCM_24BIT_PACKED) {
                for (int i = 0; i < sampleCount; i++) {
                    int p = i * 3;
                    int s24 = (rawIn[p] & 0xFF) | ((rawIn[p + 1] & 0xFF) << 8) | (rawIn[p + 2] << 16);
                    floatSamples[i] = s24 / 8388608.0f;
                }
            } else if (sourceEncoding == ENC_PCM_32BIT) {
                for (int i = 0; i < sampleCount; i++) {
                    int p = i * 4;
                    int s32 = (rawIn[p] & 0xFF)
                        | ((rawIn[p + 1] & 0xFF) << 8)
                        | ((rawIn[p + 2] & 0xFF) << 16)
                        | (rawIn[p + 3] << 24);
                    floatSamples[i] = (float) (s32 / 2147483648.0);
                }
            }
        }

        if (targetEncoding == ENC_PCM_FLOAT) {
            int written = 0;
            while (written < sampleCount && directPcmActive) {
                int n = track.write(floatSamples, written, sampleCount - written, AudioTrack.WRITE_BLOCKING);
                if (n <= 0) break;
                written += n;
            }
            return written * 4;
        }

        int outBps = bytesPerSampleForEncoding(targetEncoding);
        byte[] outBytes = new byte[sampleCount * outBps];
        if (targetEncoding == ENC_PCM_24BIT_PACKED) {
            for (int i = 0; i < sampleCount; i++) {
                double c = Math.max(-1.0, Math.min(1.0, floatSamples[i]));
                long v = Math.round(c * 8388607.0);
                if (v > 8388607L) v = 8388607L;
                else if (v < -8388608L) v = -8388608L;
                int q = i * 3;
                outBytes[q] = (byte) (v & 0xFF);
                outBytes[q + 1] = (byte) ((v >> 8) & 0xFF);
                outBytes[q + 2] = (byte) ((v >> 16) & 0xFF);
            }
        } else if (targetEncoding == ENC_PCM_32BIT) {
            for (int i = 0; i < sampleCount; i++) {
                double c = Math.max(-1.0, Math.min(1.0, floatSamples[i]));
                long v = Math.round(c * 2147483647.0);
                if (v > 2147483647L) v = 2147483647L;
                else if (v < -2147483648L) v = -2147483648L;
                int q = i * 4;
                outBytes[q] = (byte) (v & 0xFF);
                outBytes[q + 1] = (byte) ((v >> 8) & 0xFF);
                outBytes[q + 2] = (byte) ((v >> 16) & 0xFF);
                outBytes[q + 3] = (byte) ((v >> 24) & 0xFF);
            }
        } else {
            for (int i = 0; i < sampleCount; i++) {
                double c = Math.max(-1.0, Math.min(1.0, floatSamples[i]));
                int v = (int) Math.round(c * 32767.0);
                if (v > 32767) v = 32767;
                else if (v < -32768) v = -32768;
                int q = i * 2;
                outBytes[q] = (byte) (v & 0xFF);
                outBytes[q + 1] = (byte) ((v >> 8) & 0xFF);
            }
        }

        ByteBuffer wrappedOut = ByteBuffer.wrap(outBytes);
        int remaining = outBytes.length;
        int totalWritten = 0;
        while (remaining > 0 && directPcmActive) {
            int n = track.write(wrappedOut, remaining, AudioTrack.WRITE_BLOCKING);
            if (n <= 0) break;
            totalWritten += n;
            remaining -= n;
        }
        return totalWritten;
    }

    private int chooseTargetAudioTrackEncoding(AudioDeviceInfo preferredOut, int sampleRateHz, int channelCount, int sourceEncoding, int sourceBitDepth) {
        int usbBitPerfectEnc = findSupportedBitPerfectUsbEncoding(preferredOut, sampleRateHz, channelCount, sourceEncoding);
        if (usbBitPerfectEnc > 0 && isAudioTrackEncodingSupported(sampleRateHz, channelCount, usbBitPerfectEnc)) {
            return usbBitPerfectEnc;
        }
        // For 24-bit+ Hi-Res on API 31+, prefer integer 24-bit packed / 32-bit if AudioTrack HAL supports it cleanly,
        // otherwise clean normalized Float PCM (or 16-bit PCM for 16-bit sources)
        if (sourceEncoding == ENC_PCM_24BIT_PACKED || sourceEncoding == ENC_PCM_32BIT) {
            if (Build.VERSION.SDK_INT >= 31 && isAudioTrackEncodingSupported(sampleRateHz, channelCount, sourceEncoding)) {
                return sourceEncoding;
            }
            if (isAudioTrackEncodingSupported(sampleRateHz, channelCount, ENC_PCM_FLOAT)) {
                return ENC_PCM_FLOAT;
            }
            return ENC_PCM_16BIT;
        }
        if (sourceEncoding == ENC_PCM_FLOAT) {
            if (Build.VERSION.SDK_INT >= 31 && sourceBitDepth >= 24 && isAudioTrackEncodingSupported(sampleRateHz, channelCount, ENC_PCM_24BIT_PACKED)) {
                return ENC_PCM_24BIT_PACKED;
            }
            if (isAudioTrackEncodingSupported(sampleRateHz, channelCount, ENC_PCM_FLOAT)) {
                return ENC_PCM_FLOAT;
            }
            return ENC_PCM_16BIT;
        }
        return ENC_PCM_16BIT;
    }

    private JSObject buildPipelinePayload(
        String source,
        String mode,
        int fidelityScore,
        String outputRoute,
        String deviceName,
        String formatLabel,
        int bitDepth,
        int sampleRateHz,
        int outputSampleRateHz,
        int bitrateKbps,
        int channels,
        String decoderName,
        boolean bitPerfect
    ) {
        JSObject info = new JSObject();
        int pcmRateKbps = Math.max(0, Math.round((sampleRateHz * bitDepth * channels) / 1000f));
        info.put("source", source);
        info.put("mode", mode);
        info.put("fidelityScore", fidelityScore);
        info.put("outputRoute", outputRoute);
        info.put("deviceName", deviceName != null ? deviceName : outputRoute);
        info.put("format", formatLabel != null && !formatLabel.isEmpty() ? formatLabel.toUpperCase(Locale.US) : "AUDIO");
        info.put("bitDepth", bitDepth);
        info.put("sampleRateHz", sampleRateHz);
        info.put("outputSampleRateHz", outputSampleRateHz);
        info.put("bitrateKbps", bitrateKbps);
        info.put("pcmDataRateKbps", pcmRateKbps);
        info.put("channels", channels == 1 ? "Mono" : (channels == 2 ? "Stereo" : channels + " ch"));
        info.put("channelCount", channels);
        info.put("decoderName", decoderName != null && !decoderName.isEmpty() ? decoderName : "android.media.AudioTrack");
        info.put("isBitPerfect", bitPerfect);
        return info;
    }

    private void emitPipelineUpdate(JSObject info) {
        notifyListeners("audioPipelineChanged", info);
    }

    private void startHiResDirectPcmPlayer(final Uri uri, final String ext, final double startSec, final long sessionId) {
        directPcmActive = true;
        directPcmPaused = false;
        directPcmSeekUs = startSec > 0.2 ? (long) (startSec * 1_000_000.0) : -1L;
        activeNativeUri = uri;
        activeFormatLabel = ext;

        Thread t = new Thread(() -> {
            MediaExtractor extractor = null;
            MediaCodec decoder = null;
            AudioTrack track = null;
            AudioDeviceInfo preferredOut = null;
            try {
                extractor = new MediaExtractor();
                extractor.setDataSource(getContext(), uri, null);
                int audioTrackIndex = -1;
                MediaFormat trackFormat = null;
                String mime = "";
                for (int i = 0; i < extractor.getTrackCount(); i++) {
                    MediaFormat f = extractor.getTrackFormat(i);
                    String m = f.getString(MediaFormat.KEY_MIME);
                    if (m != null && m.startsWith("audio/")) {
                        audioTrackIndex = i;
                        trackFormat = f;
                        mime = m;
                        break;
                    }
                }
                if (audioTrackIndex < 0 || trackFormat == null) {
                    throw new IllegalStateException("No audio track found");
                }
                extractor.selectTrack(audioTrackIndex);

                int[] headerSpecs = probeFastStreamHeader(uri, ext);
                int sampleRateHz = headerSpecs[0] > 0 ? headerSpecs[0]
                    : (trackFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? trackFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 44100);
                int channels = headerSpecs[2] > 0 ? headerSpecs[2]
                    : (trackFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? trackFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 2);
                int bitDepth = headerSpecs[1] > 0 ? headerSpecs[1] : 16;
                int bitrateKbps = 0;
                if (trackFormat.containsKey(MediaFormat.KEY_BIT_RATE)) {
                    bitrateKbps = Math.round(trackFormat.getInteger(MediaFormat.KEY_BIT_RATE) / 1000f);
                }
                long durationUs = trackFormat.containsKey(MediaFormat.KEY_DURATION) ? trackFormat.getLong(MediaFormat.KEY_DURATION) : 0L;
                directPcmDurationUs = Math.max(0L, durationUs);

                if (bitrateKbps <= 0 && durationUs > 0) {
                    try (android.os.ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(uri, "r")) {
                        if (pfd != null && pfd.getStatSize() > 0) {
                            bitrateKbps = Math.max(64, Math.round((pfd.getStatSize() * 8f) / (durationUs / 1_000_000f) / 1000f));
                        }
                    } catch (Exception ignored) {}
                }

                preferredOut = findPreferredOutputDevice();
                String outputRoute = describeOutputRoute(preferredOut);
                String deviceName = (preferredOut != null && preferredOut.getProductName() != null)
                    ? preferredOut.getProductName().toString()
                    : outputRoute;
                boolean isLossless = "flac".equals(ext) || "wav".equals(ext) || "alac".equals(ext) || "aiff".equals(ext);
                boolean isRawMime = "audio/raw".equalsIgnoreCase(mime);

                if (directPcmSeekUs > 0) {
                    extractor.seekTo(directPcmSeekUs, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
                    directPcmPosUs = directPcmSeekUs;
                    directPcmSeekUs = -1L;
                } else {
                    directPcmPosUs = 0L;
                }

                // PATH A: MediaExtractor already outputs uncompressed PCM ("audio/raw", used by AOSP FLACExtractor & WAVExtractor)
                if (isRawMime) {
                    int sourceEncoding;
                    if (trackFormat.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
                        sourceEncoding = trackFormat.getInteger(MediaFormat.KEY_PCM_ENCODING);
                    } else if ("wav".equals(ext) && bitDepth == 24) {
                        sourceEncoding = ENC_PCM_24BIT_PACKED;
                    } else if ("wav".equals(ext) && bitDepth == 32) {
                        sourceEncoding = ENC_PCM_32BIT;
                    } else {
                        sourceEncoding = ENC_PCM_16BIT;
                    }

                    int activeSampleRate = trackFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)
                        ? trackFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE) : sampleRateHz;
                    int activeChannels = trackFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)
                        ? trackFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : channels;

                    int targetEncoding = chooseTargetAudioTrackEncoding(preferredOut, activeSampleRate, activeChannels, sourceEncoding, bitDepth);
                    boolean usbBitPerfect = tryEnableBitPerfectUsbMixer(preferredOut, activeSampleRate, activeChannels, targetEncoding);

                    try {
                        track = buildHiResAudioTrack(activeSampleRate, activeChannels, targetEncoding, preferredOut);
                    } catch (Exception buildErr) {
                        clearPreferredUsbMixer(preferredOut);
                        usbBitPerfect = false;
                        targetEncoding = ENC_PCM_16BIT;
                        track = buildHiResAudioTrack(activeSampleRate, activeChannels, targetEncoding, preferredOut);
                    }
                    directPcmTrack = track;
                    track.play();

                    boolean untouchedRate = track.getSampleRate() == sampleRateHz;
                    boolean isBitPerfect = usbBitPerfect || (isLossless && untouchedRate && "Direct USB".equals(outputRoute));
                    int score = usbBitPerfect ? 100 : (isLossless && untouchedRate ? ("Direct USB".equals(outputRoute) ? 100 : 96) : (untouchedRate ? 92 : 84));
                    String decoderLabel = "flac".equals(ext) ? "FLAC Direct Extractor" : ("wav".equals(ext) ? "WAV PCM Direct" : "Raw PCM Extractor");

                    emitPipelineUpdate(buildPipelinePayload(
                        "Lossless Bridge",
                        isBitPerfect ? "Bit-Perfect" : (isLossless ? "Hi-Res Direct PCM" : "Direct PCM"),
                        score,
                        outputRoute,
                        deviceName,
                        ext,
                        bitDepth,
                        sampleRateHz,
                        track.getSampleRate(),
                        bitrateKbps,
                        channels,
                        decoderLabel,
                        isBitPerfect
                    ));

                    int maxInSize = trackFormat.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)
                        ? trackFormat.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE)
                        : 262144;
                    int cap = Math.max(262144, Math.min(2097152, maxInSize * 2));
                    ByteBuffer rawBuf = ByteBuffer.allocateDirect(cap).order(ByteOrder.LITTLE_ENDIAN);
                    byte[] rawCopy = new byte[cap];
                    long lastProgressNotifyMs = 0L;
                    boolean corruptFloatDetected = false;

                    while (directPcmActive && sessionId == nativePlaySessionId) {
                        if (directPcmPaused) {
                            if (track.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                                try { track.pause(); } catch (Exception ignored) {}
                            }
                            try { Thread.sleep(30); } catch (InterruptedException ie) { break; }
                            continue;
                        } else if (track.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) {
                            try { track.play(); } catch (Exception ignored) {}
                        }

                        long pendingSeek = directPcmSeekUs;
                        if (pendingSeek >= 0L) {
                            directPcmSeekUs = -1L;
                            extractor.seekTo(pendingSeek, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
                            try { track.pause(); track.flush(); track.play(); } catch (Exception ignored) {}
                            directPcmPosUs = pendingSeek;
                        }

                        rawBuf.clear();
                        int sampleSize = extractor.readSampleData(rawBuf, 0);
                        if (sampleSize < 0) {
                            break;
                        }
                        if (sampleSize > 0 && directPcmActive && sessionId == nativePlaySessionId) {
                            if (rawCopy.length < sampleSize) {
                                rawCopy = new byte[sampleSize];
                            }
                            rawBuf.position(0);
                            rawBuf.get(rawCopy, 0, sampleSize);
                            int written = writeNormalizedPcm(track, rawCopy, sampleSize, sourceEncoding, targetEncoding);
                            if (written == CORRUPT_FLOAT_SENTINEL) {
                                corruptFloatDetected = true;
                                break;
                            }
                            long ptsUs = extractor.getSampleTime();
                            if (ptsUs >= 0L) {
                                directPcmPosUs = ptsUs;
                            }
                        }
                        extractor.advance();

                        long nowMs = android.os.SystemClock.elapsedRealtime();
                        if (nowMs - lastProgressNotifyMs >= 250L && sessionId == nativePlaySessionId) {
                            lastProgressNotifyMs = nowMs;
                            JSObject evt = new JSObject();
                            evt.put("currentTime", Math.max(0.0, directPcmPosUs / 1_000_000.0));
                            evt.put("duration", Math.max(0.0, directPcmDurationUs / 1_000_000.0));
                            evt.put("isPlaying", !directPcmPaused);
                            notifyListeners("nativeAudioTime", evt);
                        }
                    }

                    if (corruptFloatDetected && directPcmActive && sessionId == nativePlaySessionId) {
                        throw new IllegalStateException("Corrupt float PCM from raw extractor, falling back safely");
                    }
                    if (directPcmActive && sessionId == nativePlaySessionId) {
                        directPcmActive = false;
                        if (track != null) {
                            try { track.stop(); } catch (Exception ignored) {}
                            try { Thread.sleep(120); } catch (InterruptedException ignored) {}
                        }
                        handleNativeTrackCompleted(sessionId);
                    }
                    return;
                }

                // PATH B: Encoded audio stream -> MediaCodec decode -> lazy AudioTrack creation strictly AFTER INFO_OUTPUT_FORMAT_CHANGED
                decoder = MediaCodec.createDecoderByType(mime);
                String decoderName = "";
                try { decoderName = decoder.getName(); } catch (Exception ignored) {}

                boolean requestedFloat = bitDepth >= 24 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N;
                if (requestedFloat) {
                    try {
                        trackFormat.setInteger(MediaFormat.KEY_PCM_ENCODING, ENC_PCM_FLOAT);
                        decoder.configure(trackFormat, null, null, 0);
                    } catch (Exception floatErr) {
                        requestedFloat = false;
                        try { decoder.release(); } catch (Exception ignored) {}
                        decoder = MediaCodec.createDecoderByType(mime);
                        decoder.configure(extractor.getTrackFormat(audioTrackIndex), null, null, 0);
                    }
                } else {
                    decoder.configure(trackFormat, null, null, 0);
                }
                decoder.start();

                int activeSampleRate = sampleRateHz;
                int activeChannels = channels;
                int sourceEncoding = -1;
                int targetEncoding = ENC_PCM_16BIT;
                byte[] pcmTmp = new byte[65536];

                MediaCodec.BufferInfo bufInfo = new MediaCodec.BufferInfo();
                boolean inputEOS = false;
                boolean outputEOS = false;
                boolean corruptFloatDetected = false;
                int emptyAfterInputEos = 0;
                long lastProgressNotifyMs = 0L;

                while (!outputEOS && directPcmActive && sessionId == nativePlaySessionId) {
                    if (directPcmPaused) {
                        if (track != null && track.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                            try { track.pause(); } catch (Exception ignored) {}
                        }
                        try { Thread.sleep(30); } catch (InterruptedException ie) { break; }
                        continue;
                    } else if (track != null && track.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) {
                        try { track.play(); } catch (Exception ignored) {}
                    }

                    long pendingSeek = directPcmSeekUs;
                    if (pendingSeek >= 0L) {
                        directPcmSeekUs = -1L;
                        extractor.seekTo(pendingSeek, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
                        decoder.flush();
                        if (track != null) {
                            try { track.pause(); track.flush(); track.play(); } catch (Exception ignored) {}
                        }
                        inputEOS = false;
                        outputEOS = false;
                        emptyAfterInputEos = 0;
                        directPcmPosUs = pendingSeek;
                    }

                    if (!inputEOS) {
                        int inIdx = decoder.dequeueInputBuffer(10000);
                        if (inIdx >= 0) {
                            ByteBuffer inBuf = decoder.getInputBuffer(inIdx);
                            if (inBuf != null) {
                                int sampleSize = extractor.readSampleData(inBuf, 0);
                                if (sampleSize < 0) {
                                    decoder.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                    inputEOS = true;
                                } else {
                                    long ptsUs = extractor.getSampleTime();
                                    decoder.queueInputBuffer(inIdx, 0, sampleSize, ptsUs, 0);
                                    extractor.advance();
                                }
                            }
                        }
                    }

                    int outIdx = decoder.dequeueOutputBuffer(bufInfo, 10000);
                    if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        MediaFormat newFmt = decoder.getOutputFormat();
                        int newSr = newFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? newFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : sampleRateHz;
                        int newCh = newFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? newFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : channels;
                        // Per Android MediaCodec spec: if KEY_PCM_ENCODING is absent, output is ALWAYS ENCODING_PCM_16BIT!
                        int newSrcEnc = newFmt.containsKey(MediaFormat.KEY_PCM_ENCODING) ? newFmt.getInteger(MediaFormat.KEY_PCM_ENCODING) : ENC_PCM_16BIT;

                        if (track == null || newSr != activeSampleRate || newCh != activeChannels || newSrcEnc != sourceEncoding) {
                            activeSampleRate = newSr;
                            activeChannels = newCh;
                            sourceEncoding = newSrcEnc;
                            targetEncoding = chooseTargetAudioTrackEncoding(preferredOut, activeSampleRate, activeChannels, sourceEncoding, bitDepth);
                            if (track != null) {
                                try { track.pause(); track.flush(); track.release(); } catch (Exception ignored) {}
                                clearPreferredUsbMixer(preferredOut);
                            }
                            boolean usbBp = tryEnableBitPerfectUsbMixer(preferredOut, activeSampleRate, activeChannels, targetEncoding);
                            try {
                                track = buildHiResAudioTrack(activeSampleRate, activeChannels, targetEncoding, preferredOut);
                            } catch (Exception buildErr) {
                                clearPreferredUsbMixer(preferredOut);
                                usbBp = false;
                                targetEncoding = ENC_PCM_16BIT;
                                track = buildHiResAudioTrack(activeSampleRate, activeChannels, targetEncoding, preferredOut);
                            }
                            directPcmTrack = track;
                            track.play();
                            boolean rateMatch = track.getSampleRate() == sampleRateHz;
                            boolean bpNow = usbBp || (isLossless && rateMatch && "Direct USB".equals(outputRoute));
                            int scoreNow = usbBp ? 100 : (isLossless && rateMatch ? ("Direct USB".equals(outputRoute) ? 100 : 96) : (rateMatch ? 92 : 84));
                            emitPipelineUpdate(buildPipelinePayload(
                                "Lossless Bridge",
                                bpNow ? "Bit-Perfect" : (isLossless ? "Hi-Res Direct PCM" : "Direct PCM"),
                                scoreNow,
                                outputRoute,
                                deviceName,
                                ext,
                                bitDepth,
                                sampleRateHz,
                                track.getSampleRate(),
                                bitrateKbps,
                                channels,
                                decoderName,
                                bpNow
                            ));
                        }
                    } else if (outIdx >= 0) {
                        emptyAfterInputEos = 0;
                        if (track == null) {
                            MediaFormat curFmt = decoder.getOutputFormat();
                            activeSampleRate = curFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? curFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : sampleRateHz;
                            activeChannels = curFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? curFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : channels;
                            sourceEncoding = curFmt.containsKey(MediaFormat.KEY_PCM_ENCODING) ? curFmt.getInteger(MediaFormat.KEY_PCM_ENCODING) : ENC_PCM_16BIT;
                            targetEncoding = chooseTargetAudioTrackEncoding(preferredOut, activeSampleRate, activeChannels, sourceEncoding, bitDepth);
                            boolean usbBp = tryEnableBitPerfectUsbMixer(preferredOut, activeSampleRate, activeChannels, targetEncoding);
                            try {
                                track = buildHiResAudioTrack(activeSampleRate, activeChannels, targetEncoding, preferredOut);
                            } catch (Exception buildErr) {
                                clearPreferredUsbMixer(preferredOut);
                                usbBp = false;
                                targetEncoding = ENC_PCM_16BIT;
                                track = buildHiResAudioTrack(activeSampleRate, activeChannels, targetEncoding, preferredOut);
                            }
                            directPcmTrack = track;
                            track.play();
                            boolean rateMatch = track.getSampleRate() == sampleRateHz;
                            boolean bpNow = usbBp || (isLossless && rateMatch && "Direct USB".equals(outputRoute));
                            int scoreNow = usbBp ? 100 : (isLossless && rateMatch ? ("Direct USB".equals(outputRoute) ? 100 : 96) : (rateMatch ? 92 : 84));
                            emitPipelineUpdate(buildPipelinePayload(
                                "Lossless Bridge",
                                bpNow ? "Bit-Perfect" : (isLossless ? "Hi-Res Direct PCM" : "Direct PCM"),
                                scoreNow,
                                outputRoute,
                                deviceName,
                                ext,
                                bitDepth,
                                sampleRateHz,
                                track.getSampleRate(),
                                bitrateKbps,
                                channels,
                                decoderName,
                                bpNow
                            ));
                        }

                        if (bufInfo.size > 0 && directPcmActive && sessionId == nativePlaySessionId) {
                            ByteBuffer outBuf = decoder.getOutputBuffer(outIdx);
                            if (outBuf != null) {
                                if (pcmTmp.length < bufInfo.size) {
                                    pcmTmp = new byte[bufInfo.size];
                                }
                                outBuf.position(bufInfo.offset);
                                outBuf.limit(bufInfo.offset + bufInfo.size);
                                outBuf.get(pcmTmp, 0, bufInfo.size);
                                int written = writeNormalizedPcm(track, pcmTmp, bufInfo.size, sourceEncoding, targetEncoding);
                                if (written == CORRUPT_FLOAT_SENTINEL) {
                                    corruptFloatDetected = true;
                                }
                            }
                            if (bufInfo.presentationTimeUs > 0) {
                                directPcmPosUs = bufInfo.presentationTimeUs;
                            }
                        }
                        decoder.releaseOutputBuffer(outIdx, false);
                        if (corruptFloatDetected) {
                            break;
                        }
                        if ((bufInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                            outputEOS = true;
                        }
                    } else if (inputEOS && outIdx == MediaCodec.INFO_TRY_AGAIN_LATER) {
                        // Guard against OEM MediaCodec decoders that stop yielding buffers at EOF without setting OUTPUT EOS flag
                        emptyAfterInputEos++;
                        if (emptyAfterInputEos >= 25) {
                            outputEOS = true;
                        }
                    }

                    long nowMs = android.os.SystemClock.elapsedRealtime();
                    if (nowMs - lastProgressNotifyMs >= 250L && sessionId == nativePlaySessionId) {
                        lastProgressNotifyMs = nowMs;
                        JSObject evt = new JSObject();
                        evt.put("currentTime", Math.max(0.0, directPcmPosUs / 1_000_000.0));
                        evt.put("duration", Math.max(0.0, directPcmDurationUs / 1_000_000.0));
                        evt.put("isPlaying", !directPcmPaused);
                        notifyListeners("nativeAudioTime", evt);
                    }
                }

                if (corruptFloatDetected && directPcmActive && sessionId == nativePlaySessionId) {
                    throw new IllegalStateException("Corrupt float PCM detected from decoder, falling back safely");
                }
                if ((outputEOS || inputEOS) && directPcmActive && sessionId == nativePlaySessionId) {
                    directPcmActive = false;
                    if (track != null) {
                        try { track.stop(); } catch (Exception ignored) {}
                        try { Thread.sleep(120); } catch (InterruptedException ignored) {}
                    }
                    handleNativeTrackCompleted(sessionId);
                }
            } catch (Exception pcmErr) {
                if (sessionId == nativePlaySessionId && directPcmActive) {
                    boolean nearEof = directPcmDurationUs > 2_000_000L
                        && directPcmPosUs >= directPcmDurationUs - 1_500_000L;
                    directPcmActive = false;
                    if (nearEof) {
                        handleNativeTrackCompleted(sessionId);
                    } else {
                        final double resumeSec = Math.max(startSec, directPcmPosUs / 1_000_000.0);
                        mainHandler.post(() -> {
                            if (sessionId == nativePlaySessionId) {
                                startMediaPlayerFallback(uri, ext, resumeSec, sessionId);
                            }
                        });
                    }
                }
            } finally {
                if (track != null) {
                    try {
                        if (track.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                            track.pause();
                            track.flush();
                        }
                    } catch (Exception ignored) {}
                    try { track.release(); } catch (Exception ignored) {}
                    if (directPcmTrack == track) directPcmTrack = null;
                }
                clearPreferredUsbMixer(preferredOut);
                if (activeUsbMixerDevice == preferredOut) activeUsbMixerDevice = null;
                if (decoder != null) {
                    try { decoder.stop(); } catch (Exception ignored) {}
                    try { decoder.release(); } catch (Exception ignored) {}
                }
                if (extractor != null) {
                    try { extractor.release(); } catch (Exception ignored) {}
                }
            }
        }, "sounder-hires-pcm");
        t.setPriority(Thread.MAX_PRIORITY - 1);
        directPcmThread = t;
        t.start();
    }

    private void startMediaPlayerFallback(Uri uri, String ext, double startSec, final long sessionId) {
        try {
            MediaPlayer mp = new MediaPlayer();
            mp.setWakeMode(getContext(), PowerManager.PARTIAL_WAKE_LOCK);
            mp.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            );
            mp.setVolume(nativeVolume, nativeVolume);
            mp.setDataSource(getContext(), uri);
            mp.setOnPreparedListener(player -> {
                if (sessionId != nativePlaySessionId) {
                    try { player.release(); } catch (Exception ignored) {}
                    return;
                }
                nativePlayerPrepared = true;
                if (startSec > 0.2) {
                    try {
                        player.seekTo((int) (startSec * 1000.0));
                    } catch (Exception ignored) {}
                }
                acquirePlaybackWakeLock();
                player.start();
                startNativeProgressLoop(sessionId);

                int[] headerSpecs = probeFastStreamHeader(uri, ext);
                AudioDeviceInfo dev = findPreferredOutputDevice();
                String route = describeOutputRoute(dev);
                emitPipelineUpdate(buildPipelinePayload(
                    "Android MediaPlayer",
                    "Native Compatibility",
                    86,
                    route,
                    dev != null && dev.getProductName() != null ? dev.getProductName().toString() : route,
                    ext,
                    headerSpecs[1] > 0 ? headerSpecs[1] : 16,
                    headerSpecs[0] > 0 ? headerSpecs[0] : 48000,
                    48000,
                    0,
                    headerSpecs[2] > 0 ? headerSpecs[2] : 2,
                    "android.media.MediaPlayer",
                    false
                ));
            });
            mp.setOnCompletionListener(player -> {
                if (sessionId != nativePlaySessionId) return;
                stopNativeProgressLoop();
                handleNativeTrackCompleted(sessionId);
            });
            mp.setOnErrorListener((player, what, extra) -> {
                if (sessionId != nativePlaySessionId) return true;
                stopNativeProgressLoop();
                boolean nearEof = false;
                try {
                    int durMs = player.getDuration();
                    int posMs = player.getCurrentPosition();
                    nearEof = durMs > 2000 && posMs >= durMs - 2000;
                } catch (Exception ignored) {}
                if (nearEof) {
                    handleNativeTrackCompleted(sessionId);
                    return true;
                }
                JSObject err = new JSObject();
                err.put("what", what);
                err.put("extra", extra);
                notifyListeners("nativeAudioError", err);
                return true;
            });
            nativePlayer = mp;
            mp.prepareAsync();
        } catch (Exception e) {
            releaseNativePlayer();
            JSObject err = new JSObject();
            err.put("what", -1);
            err.put("extra", -1);
            notifyListeners("nativeAudioError", err);
        }
    }

    @PluginMethod
    public void nativeAudioPlay(PluginCall call) {
        String uriStr = call.getString("uri");
        double startSec = call.getDouble("startSec", 0.0);
        double volume = call.getDouble("volume", 0.8);
        boolean preferDirectPcm = Boolean.TRUE.equals(call.getBoolean("preferDirectPcm", false));
        String formatLabel = call.getString("formatLabel", "");
        String trackIdArg = call.getString("trackId", "");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("Missing uri");
            return;
        }
        nativeVolume = (float) Math.max(0.0, Math.min(1.0, volume));
        nativePreferDirectPcm = preferDirectPcm;
        Uri uri = Uri.parse(uriStr);
        String ext = resolveAudioExtension(formatLabel, uri);

        synchronized (queueLock) {
            if (trackIdArg != null && !trackIdArg.isEmpty()) {
                activeNativeTrackId = trackIdArg;
            }
            for (int i = 0; i < nativeQueue.size(); i++) {
                NativeQueueItem it = nativeQueue.get(i);
                if ((trackIdArg != null && !trackIdArg.isEmpty() && trackIdArg.equals(it.id))
                    || uriStr.equals(it.uri)) {
                    nativeQueueIndex = i;
                    activeNativeTrackId = it.id;
                    break;
                }
            }
        }

        mainHandler.post(() -> {
            releaseNativePlayer();
            acquirePlaybackWakeLock();
            requestAudioFocusInternal();
            SounderPlaybackService.syncPlaybackState(getContext(), lastBuiltNotification, true);
            final long sessionId = ++nativePlaySessionId;
            activeNativeUri = uri;
            activeFormatLabel = ext;
            if (preferDirectPcm) {
                startHiResDirectPcmPlayer(uri, ext, startSec, sessionId);
            } else {
                startMediaPlayerFallback(uri, ext, startSec, sessionId);
            }
            JSObject res = new JSObject();
            res.put("started", true);
            res.put("directPcm", preferDirectPcm);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void getAudioPipelineStatus(PluginCall call) {
        String uriStr = call.getString("uri", "");
        String formatLabel = call.getString("formatLabel", "");
        boolean hiResDirectMode = Boolean.TRUE.equals(call.getBoolean("hiResDirectMode", true));
        playbackExecutor.execute(() -> {
            Uri uri = (uriStr != null && !uriStr.isEmpty()) ? Uri.parse(uriStr) : activeNativeUri;
            String ext = resolveAudioExtension(
                (formatLabel != null && !formatLabel.isEmpty()) ? formatLabel : activeFormatLabel,
                uri != null ? uri : Uri.parse("file:///track.mp3")
            );
            AudioDeviceInfo dev = findPreferredOutputDevice();
            String route = describeOutputRoute(dev);
            String deviceName = (dev != null && dev.getProductName() != null)
                ? dev.getProductName().toString()
                : route;

            int sampleRateHz = ("flac".equals(ext) || "wav".equals(ext)) ? 48000 : 44100;
            int bitDepth = 16;
            int channels = 2;
            int bitrateKbps = 0;
            String decoderName = directPcmActive ? "c2.android." + ext + ".decoder" : "Chromium WebAudio";

            if (uri != null) {
                int[] hdr = probeFastStreamHeader(uri, ext);
                if (hdr[0] > 0) sampleRateHz = hdr[0];
                if (hdr[1] > 0) bitDepth = hdr[1];
                if (hdr[2] > 0) channels = hdr[2];
                MediaExtractor probeEx = new MediaExtractor();
                try {
                    probeEx.setDataSource(getContext(), uri, null);
                    for (int i = 0; i < probeEx.getTrackCount(); i++) {
                        MediaFormat f = probeEx.getTrackFormat(i);
                        String m = f.getString(MediaFormat.KEY_MIME);
                        if (m != null && m.startsWith("audio/")) {
                            if (hdr[0] <= 0 && f.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                                sampleRateHz = f.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                            }
                            if (hdr[2] <= 0 && f.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                                channels = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                            }
                            if (f.containsKey(MediaFormat.KEY_BIT_RATE)) {
                                bitrateKbps = Math.round(f.getInteger(MediaFormat.KEY_BIT_RATE) / 1000f);
                            }
                            if (!hiResDirectMode && !directPcmActive) {
                                decoderName = "Chromium WebAudio";
                            } else if ("audio/raw".equalsIgnoreCase(m)) {
                                decoderName = "flac".equals(ext)
                                    ? "FLAC Direct Extractor"
                                    : ("wav".equals(ext) ? "WAV PCM Direct" : "Raw PCM Extractor");
                            } else {
                                try {
                                    MediaCodec c = MediaCodec.createDecoderByType(m);
                                    decoderName = c.getName();
                                    c.release();
                                } catch (Exception ignored) {}
                            }
                            break;
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    try { probeEx.release(); } catch (Exception ignored) {}
                }
            }

            AudioTrack curTrack = directPcmTrack;
            int outSr = curTrack != null ? curTrack.getSampleRate() : (hiResDirectMode ? sampleRateHz : 48000);
            boolean isLossless = "flac".equals(ext) || "wav".equals(ext);
            boolean isDirect = directPcmActive || (hiResDirectMode && uri != null);
            boolean usbBp = isDirect && findSupportedBitPerfectUsbEncoding(
                dev, sampleRateHz, channels, bitDepth >= 24 ? ENC_PCM_24BIT_PACKED : ENC_PCM_16BIT
            ) > 0;
            boolean bitPerfect = usbBp || (isDirect && isLossless && outSr == sampleRateHz && "Direct USB".equals(route));
            int score = bitPerfect ? 100 : (isDirect && isLossless ? 96 : (isDirect ? 90 : 76));
            String mode = bitPerfect ? "Bit-Perfect" : (isDirect ? (isLossless ? "Hi-Res Direct PCM" : "Direct PCM") : "WebAudio Mixer");
            String source = isDirect ? "Lossless Bridge" : "WebView AudioContext";

            call.resolve(buildPipelinePayload(
                source,
                mode,
                score,
                route,
                deviceName,
                ext,
                bitDepth,
                sampleRateHz,
                outSr,
                bitrateKbps,
                channels,
                decoderName,
                bitPerfect
            ));
        });
    }

    @PluginMethod
    public void nativeAudioPause(PluginCall call) {
        directPcmPaused = true;
        if (directPcmTrack != null) {
            try {
                if (directPcmTrack.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                    directPcmTrack.pause();
                }
            } catch (Exception ignored) {}
        }
        mainHandler.post(() -> {
            stopNativeProgressLoop();
            if (nativePlayer != null && nativePlayerPrepared) {
                try {
                    if (nativePlayer.isPlaying()) nativePlayer.pause();
                } catch (Exception ignored) {}
            }
            scheduleReleasePlaybackWakeLock(15_000L);
            SounderPlaybackService.syncPlaybackState(getContext(), lastBuiltNotification, false);
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeAudioResume(PluginCall call) {
        directPcmPaused = false;
        if (directPcmTrack != null) {
            try {
                if (directPcmTrack.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) {
                    directPcmTrack.play();
                }
            } catch (Exception ignored) {}
        }
        mainHandler.post(() -> {
            acquirePlaybackWakeLock();
            requestAudioFocusInternal();
            SounderPlaybackService.syncPlaybackState(getContext(), lastBuiltNotification, true);
            if (nativePlayer != null && nativePlayerPrepared) {
                try {
                    if (!nativePlayer.isPlaying()) nativePlayer.start();
                    startNativeProgressLoop(nativePlaySessionId);
                } catch (Exception ignored) {}
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeAudioSeek(PluginCall call) {
        double sec = call.getDouble("sec", 0.0);
        if (directPcmActive) {
            directPcmSeekUs = Math.max(0L, (long) (sec * 1_000_000.0));
            directPcmPosUs = directPcmSeekUs;
            JSObject evt = new JSObject();
            evt.put("currentTime", Math.max(0.0, sec));
            evt.put("duration", Math.max(0.0, directPcmDurationUs / 1_000_000.0));
            evt.put("isPlaying", !directPcmPaused);
            notifyListeners("nativeAudioTime", evt);
        }
        mainHandler.post(() -> {
            if (nativePlayer != null && nativePlayerPrepared) {
                try {
                    nativePlayer.seekTo((int) Math.max(0, sec * 1000.0));
                    JSObject evt = new JSObject();
                    evt.put("currentTime", Math.max(0, sec));
                    evt.put("duration", Math.max(0, nativePlayer.getDuration() / 1000.0));
                    evt.put("isPlaying", nativePlayer.isPlaying());
                    notifyListeners("nativeAudioTime", evt);
                } catch (Exception ignored) {}
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeAudioStop(PluginCall call) {
        mainHandler.post(() -> {
            releaseNativePlayer();
            scheduleReleasePlaybackWakeLock(15_000L);
            SounderPlaybackService.syncPlaybackState(getContext(), lastBuiltNotification, false);
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeAudioSetVolume(PluginCall call) {
        double volume = call.getDouble("volume", 0.8);
        nativeVolume = (float) Math.max(0.0, Math.min(1.0, volume));
        if (directPcmTrack != null) {
            try {
                directPcmTrack.setVolume(nativeVolume);
            } catch (Exception ignored) {}
        }
        mainHandler.post(() -> {
            if (nativePlayer != null) {
                try {
                    nativePlayer.setVolume(nativeVolume, nativeVolume);
                } catch (Exception ignored) {}
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void shareImage(PluginCall call) {
        String dataUrl = call.getString("dataUrl");
        String filename = call.getString("filename", "sounder-card.png");
        String title = call.getString("title", "Compartilhar Card · Sounder Music");
        String text = call.getString("text", "");

        if (dataUrl == null || dataUrl.isEmpty()) {
            call.reject("Missing image dataUrl");
            return;
        }

        playbackExecutor.execute(() -> {
            try {
                String base64Part = dataUrl;
                int commaIdx = dataUrl.indexOf(',');
                if (commaIdx >= 0) {
                    base64Part = dataUrl.substring(commaIdx + 1);
                }
                byte[] imageBytes = Base64.decode(base64Part, Base64.DEFAULT);
                String safeName = filename.replaceAll("[^a-zA-Z0-9._-]", "_");
                if (!safeName.toLowerCase(Locale.US).endsWith(".png")) {
                    safeName = safeName + ".png";
                }

                File outFile = new File(getContext().getCacheDir(), safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(imageBytes);
                    fos.flush();
                }

                Uri contentUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    outFile
                );

                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                shareIntent.setType("image/png");
                shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                if (text != null && !text.isEmpty()) {
                    shareIntent.putExtra(Intent.EXTRA_TEXT, text);
                }
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                shareIntent.setClipData(ClipData.newRawUri(title, contentUri));

                Intent chooser = Intent.createChooser(shareIntent, title);
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);

                mainHandler.post(() -> {
                    try {
                        Activity activity = getActivity();
                        if (activity != null) {
                            activity.startActivity(chooser);
                        } else {
                            getContext().startActivity(chooser);
                        }
                        JSObject res = new JSObject();
                        res.put("shared", true);
                        call.resolve(res);
                    } catch (Exception ex) {
                        call.reject("Share sheet failed: " + ex.getMessage());
                    }
                });
            } catch (Exception e) {
                call.reject("Failed to share image: " + e.getMessage());
            }
        });
    }

    private void buildAndSyncNotification(
        String title,
        String artist,
        String album,
        Bitmap coverBitmap,
        boolean isPlaying,
        double durationSec,
        double positionSec
    ) {
        String safeTitle = (title != null && !title.isEmpty()) ? title : "Sounder Music";
        String safeArtist = (artist != null && !artist.isEmpty()) ? artist : "Artista desconhecido";
        String safeAlbum = album != null ? album : "";
        long durationMs = durationSec > 0 ? Math.round(durationSec * 1000.0) : 0L;
        long positionMs = positionSec >= 0 ? Math.round(positionSec * 1000.0) : PlaybackState.PLAYBACK_POSITION_UNKNOWN;

        // Always keep Android Home Screen Widget synced (even if notifications are not granted)
        try {
            SounderWidgetProvider.updateAllWidgets(getContext(), safeTitle, safeArtist, isPlaying, coverBitmap);
        } catch (Exception ignored) {}

        if (mediaSession != null) {
            MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, safeTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, safeArtist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, safeAlbum);
            if (durationMs > 0) {
                metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            }
            if (coverBitmap != null) {
                metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, coverBitmap);
            }
            mediaSession.setMetadata(metaBuilder.build());

            PlaybackState state = new PlaybackState.Builder()
                .setActions(
                    PlaybackState.ACTION_PLAY |
                    PlaybackState.ACTION_PAUSE |
                    PlaybackState.ACTION_PLAY_PAUSE |
                    PlaybackState.ACTION_SKIP_TO_NEXT |
                    PlaybackState.ACTION_SKIP_TO_PREVIOUS
                )
                .setState(
                    isPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                    positionMs,
                    isPlaying ? 1.0f : 0.0f
                )
                .build();
            mediaSession.setPlaybackState(state);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                Activity activity = getActivity();
                if (activity != null && !notificationPermissionRequested) {
                    notificationPermissionRequested = true;
                    try {
                        ActivityCompat.requestPermissions(
                            activity,
                            new String[]{Manifest.permission.POST_NOTIFICATIONS},
                            4092
                        );
                    } catch (Exception ignored) {}
                }
            }
        }

        Intent openAppIntent = getContext().getPackageManager()
            .getLaunchIntentForPackage(getContext().getPackageName());
        PendingIntent contentIntent = PendingIntent.getActivity(
            getContext(),
            0,
            openAppIntent != null ? openAppIntent : new Intent(),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent prevPi = PendingIntent.getBroadcast(
            getContext(), 1, new Intent(ACTION_PREV).setPackage(getContext().getPackageName()),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        PendingIntent playPausePi = PendingIntent.getBroadcast(
            getContext(), 2, new Intent(ACTION_PLAY_PAUSE).setPackage(getContext().getPackageName()),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        PendingIntent nextPi = PendingIntent.getBroadcast(
            getContext(), 3, new Intent(ACTION_NEXT).setPackage(getContext().getPackageName()),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(getContext(), CHANNEL_ID)
            : new Notification.Builder(getContext());

        builder.setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(safeTitle)
            .setContentText(safeArtist)
            .setSubText(safeAlbum)
            .setContentIntent(contentIntent)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_previous, "Anterior", prevPi
            ).build())
            .addAction(new Notification.Action.Builder(
                isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                isPlaying ? "Pausar" : "Tocar",
                playPausePi
            ).build())
            .addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_next, "Próxima", nextPi
            ).build())
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(mediaSession != null ? mediaSession.getSessionToken() : null)
                .setShowActionsInCompactView(0, 1, 2));

        if (coverBitmap != null) {
            builder.setLargeIcon(coverBitmap);
        }

        Notification built = builder.build();
        lastBuiltNotification = built;

        if (isPlaying) {
            acquirePlaybackWakeLock();
        } else {
            scheduleReleasePlaybackWakeLock(15_000L);
        }
        SounderPlaybackService.syncPlaybackState(getContext(), built, isPlaying);
    }

    @PluginMethod
    public void updateMediaNotification(PluginCall call) {
        String title = call.getString("title", "Sounder Music");
        String artist = call.getString("artist", "Artista desconhecido");
        String album = call.getString("album", "");
        String coverDataUrl = call.getString("coverDataUrl", "");
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));
        double durationSec = call.getDouble("durationSec", 0.0);
        double positionSec = call.getDouble("positionSec", -1.0);

        Bitmap coverBitmap = null;
        if (coverDataUrl != null && coverDataUrl.startsWith("data:image")) {
            try {
                int comma = coverDataUrl.indexOf(',');
                if (comma > 0) {
                    byte[] decoded = Base64.decode(coverDataUrl.substring(comma + 1), Base64.DEFAULT);
                    coverBitmap = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
                }
            } catch (Exception ignored) {}
        } else if (coverDataUrl != null && coverDataUrl.contains("/_capacitor_file_/")) {
            // Covers saved as files by the scanner (served to the WebView via _capacitor_file_)
            try {
                String path = Uri.decode(coverDataUrl.substring(coverDataUrl.indexOf("/_capacitor_file_/") + "/_capacitor_file_".length()));
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeFile(path, bounds);
                int sample = 1;
                while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 512) sample *= 2;
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                coverBitmap = BitmapFactory.decodeFile(path, opts);
            } catch (Exception ignored) {}
        }

        buildAndSyncNotification(title, artist, album, coverBitmap, isPlaying, durationSec, positionSec);
        call.resolve();
    }

    @PluginMethod
    public void getFirstInstallTime(PluginCall call) {
        try {
            PackageManager pm = getContext().getPackageManager();
            String pkg = getContext().getPackageName();
            long firstInstallTime = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0)).firstInstallTime
                : pm.getPackageInfo(pkg, 0).firstInstallTime;
            JSObject ret = new JSObject();
            ret.put("firstInstallTime", firstInstallTime);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to read firstInstallTime: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getDeviceId(PluginCall call) {
        try {
            String androidId = Settings.Secure.getString(
                getContext().getContentResolver(),
                Settings.Secure.ANDROID_ID
            );
            if (androidId == null || androidId.trim().isEmpty()) {
                androidId = getContext().getPackageName() + ":" + Build.MODEL + ":" + Build.BRAND;
            }
            java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(("SOUNDER-DEV:" + androidId.trim()).getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (int i = 0; i < 4 && i < hash.length; i++) {
                hex.append(String.format(Locale.US, "%02X", hash[i]));
            }
            String raw = hex.toString();
            String formatted = "SND-" + raw.substring(0, 4) + "-" + raw.substring(4, 8);
            JSObject ret = new JSObject();
            ret.put("deviceId", formatted);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to compute deviceId: " + e.getMessage());
        }
    }
}
