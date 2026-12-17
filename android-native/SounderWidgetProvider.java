package com.sounder.music;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.widget.RemoteViews;

import java.io.File;
import java.io.FileOutputStream;

public class SounderWidgetProvider extends AppWidgetProvider {
    private static final String PREFS_NAME = "sounder_widget_state";
    private static final String KEY_TITLE = "title";
    private static final String KEY_ARTIST = "artist";
    private static final String KEY_IS_PLAYING = "is_playing";
    private static final String COVER_CACHE_NAME = "sounder_widget_cover.png";

    public static final String ACTION_WIDGET_PREV = "com.sounder.music.WIDGET_PREV";
    public static final String ACTION_WIDGET_PLAY_PAUSE = "com.sounder.music.WIDGET_PLAY_PAUSE";
    public static final String ACTION_WIDGET_NEXT = "com.sounder.music.WIDGET_NEXT";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetIds == null || appWidgetIds.length == 0) return;
        for (int widgetId : appWidgetIds) {
            RemoteViews views = buildRemoteViews(context);
            appWidgetManager.updateAppWidget(widgetId, views);
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();

        String mappedAction = null;
        if (ACTION_WIDGET_PREV.equals(action)) {
            mappedAction = "prev";
        } else if (ACTION_WIDGET_PLAY_PAUSE.equals(action)) {
            mappedAction = "toggle";
        } else if (ACTION_WIDGET_NEXT.equals(action)) {
            mappedAction = "next";
        }

        if (mappedAction != null) {
            boolean handled = SounderNativePlugin.dispatchExternalMediaAction(mappedAction);
            if (!handled) {
                // App process not active: persist widget action so playback starts immediately on launch
                try {
                    context.getSharedPreferences("sounder_native_prefs", Context.MODE_PRIVATE)
                        .edit()
                        .putString(SounderNativePlugin.KEY_PENDING_WIDGET_ACTION, mappedAction)
                        .apply();
                } catch (Exception ignored) {}
                Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    context.startActivity(launch);
                }
            }
        }
    }

    public static void updateAllWidgets(
        Context context,
        String title,
        String artist,
        boolean isPlaying,
        Bitmap coverBitmap
    ) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String prevTitle = prefs.getString(KEY_TITLE, "");
        String nextTitle = title != null && !title.isEmpty() ? title : "Sounder Music";
        prefs.edit()
            .putString(KEY_TITLE, nextTitle)
            .putString(KEY_ARTIST, artist != null && !artist.isEmpty() ? artist : "Artista desconhecido")
            .putBoolean(KEY_IS_PLAYING, isPlaying)
            .apply();

        File coverFile = new File(context.getCacheDir(), COVER_CACHE_NAME);
        if (coverBitmap != null) {
            try {
                Bitmap rounded = createRoundedCenterCropBitmap(coverBitmap, 192, 30);
                try (FileOutputStream fos = new FileOutputStream(coverFile)) {
                    rounded.compress(Bitmap.CompressFormat.PNG, 92, fos);
                }
            } catch (Exception ignored) {}
        } else if (coverFile.exists() && !nextTitle.equals(prevTitle)) {
            // Keep cached cover on play/pause toggles for the same track; clear when switching to artwork-less track
            //noinspection ResultOfMethodCallIgnored
            coverFile.delete();
        }

        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        ComponentName cn = new ComponentName(context, SounderWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(cn);
        if (ids == null || ids.length == 0) return;

        RemoteViews views = buildRemoteViews(context);
        for (int widgetId : ids) {
            manager.updateAppWidget(widgetId, views);
        }
    }

    private static RemoteViews buildRemoteViews(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String title = prefs.getString(KEY_TITLE, "Sounder Music");
        String artist = prefs.getString(KEY_ARTIST, "Toque para ouvir");
        boolean isPlaying = prefs.getBoolean(KEY_IS_PLAYING, false);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_sounder_player);
        views.setTextViewText(R.id.widget_title, title);
        views.setTextViewText(R.id.widget_artist, artist);
        views.setImageViewResource(
            R.id.widget_btn_play_pause,
            isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play
        );

        File coverFile = new File(context.getCacheDir(), COVER_CACHE_NAME);
        if (coverFile.exists() && coverFile.length() > 0) {
            Bitmap bmp = BitmapFactory.decodeFile(coverFile.getAbsolutePath());
            if (bmp != null) {
                views.setImageViewBitmap(R.id.widget_cover, bmp);
            } else {
                views.setImageViewResource(R.id.widget_cover, R.mipmap.ic_launcher);
            }
        } else {
            views.setImageViewResource(R.id.widget_cover, R.mipmap.ic_launcher);
        }

        // Open app when tapping cover or track title/artist
        Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launchIntent == null) {
            launchIntent = new Intent(context, MainActivity.class);
        }
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openAppPi = PendingIntent.getActivity(
            context,
            4100,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_cover, openAppPi);
        views.setOnClickPendingIntent(R.id.widget_meta_container, openAppPi);

        // Transport controls -> routed through SounderWidgetProvider
        views.setOnClickPendingIntent(
            R.id.widget_btn_prev,
            createWidgetActionPendingIntent(context, 4101, ACTION_WIDGET_PREV)
        );
        views.setOnClickPendingIntent(
            R.id.widget_btn_play_pause,
            createWidgetActionPendingIntent(context, 4102, ACTION_WIDGET_PLAY_PAUSE)
        );
        views.setOnClickPendingIntent(
            R.id.widget_btn_next,
            createWidgetActionPendingIntent(context, 4103, ACTION_WIDGET_NEXT)
        );

        return views;
    }

    private static PendingIntent createWidgetActionPendingIntent(
        Context context,
        int requestCode,
        String action
    ) {
        Intent intent = new Intent(context, SounderWidgetProvider.class);
        intent.setAction(action);
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static Bitmap createRoundedCenterCropBitmap(Bitmap src, int sizePx, int radiusPx) {
        int w = src.getWidth();
        int h = src.getHeight();
        int minDim = Math.max(1, Math.min(w, h));
        int left = (w - minDim) / 2;
        int top = (h - minDim) / 2;

        Bitmap output = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(output);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        RectF dest = new RectF(0, 0, sizePx, sizePx);
        canvas.drawRoundRect(dest, radiusPx, radiusPx, paint);

        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        Rect srcRect = new Rect(left, top, left + minDim, top + minDim);
        canvas.drawBitmap(src, srcRect, dest, paint);
        return output;
    }
}
