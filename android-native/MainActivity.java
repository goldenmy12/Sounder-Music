package com.sounder.music;

import android.graphics.Color;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String RESUME_TAG = "SounderResume";
    private long stoppedAt = 0L;
    private long startedAt = 0L;
    private long measuredStart = -1L;
    private long visualRequestId = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SounderNativePlugin.class);
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (ctrl != null) {
            ctrl.setAppearanceLightStatusBars(false);
            ctrl.setAppearanceLightNavigationBars(false);
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        startedAt = SystemClock.uptimeMillis();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Measures how long the page takes to have a frame ready after the app comes back
        // (unlocking the phone showed a black screen for seconds).
        final WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        // Once per return from the background: a resume after the shade or Recents is not one
        if (webView == null || stoppedAt == 0L || startedAt == measuredStart) return;
        measuredStart = startedAt;
        final long stoppedFor = startedAt - stoppedAt;
        final long since = startedAt;
        final long id = ++visualRequestId;
        try {
            webView.postVisualStateCallback(id, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long requestId) {
                    Log.i(RESUME_TAG, "content ready " + (SystemClock.uptimeMillis() - since) + " ms after start (stopped "
                        + (stoppedFor / 1000) + " s, playing " + SounderPlaybackService.isPlayingNow() + ")");
                }
            });
        } catch (Exception ignored) {}
    }

    @Override
    public void onPause() {
        super.onPause();
        if (SounderPlaybackService.isPlayingNow() && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().onResume();
            getBridge().getWebView().resumeTimers();
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        stoppedAt = SystemClock.uptimeMillis();
        if (SounderPlaybackService.isPlayingNow() && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().onResume();
            getBridge().getWebView().resumeTimers();
        }
    }
}
