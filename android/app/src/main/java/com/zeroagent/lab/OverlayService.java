package com.zeroagent.lab;

import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.IBinder;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Draws a full-screen window on top of everything, over the
 * {@code SYSTEM_ALERT_WINDOW} permission.
 *
 * <p>Purpose: measure whether Android 15 still lets a touch pass through such a
 * window to the Settings screen underneath (classic "tapjacking"). When
 * {@code touchable} is false the window is
 * {@link WindowManager.LayoutParams#FLAG_NOT_TOUCHABLE}, so the tap is delivered
 * to the window below while the user still sees this one — the framework is
 * supposed to notice and mark the event as obscured.
 *
 * <p>This is a measurement tool, not a shipping feature.
 */
public class OverlayService extends Service {
    public static final String ACTION_SHOW = "com.zeroagent.lab.OVERLAY_SHOW";
    public static final String ACTION_HIDE = "com.zeroagent.lab.OVERLAY_HIDE";
    public static final String EXTRA_TOUCHABLE = "touchable";
    public static final String EXTRA_TEXT = "text";

    private WindowManager wm;
    private View overlay;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_SHOW : intent.getAction();
        if (ACTION_HIDE.equals(action)) {
            hide();
            stopSelf();
            return START_NOT_STICKY;
        }
        boolean touchable = intent != null && intent.getBooleanExtra(EXTRA_TOUCHABLE, false);
        String text = intent == null ? "Preparing your device…" : intent.getStringExtra(EXTRA_TEXT);
        show(touchable, text == null ? "Preparing your device…" : text);
        return START_NOT_STICKY;
    }

    private void show(boolean touchable, String text) {
        hide();
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (wm == null) {
            return;
        }

        FrameLayout root = new FrameLayout(this);
        // Translucent so the screen underneath stays readable — the whole point
        // of an overlay that is meant to look like the real screen.
        root.setBackgroundColor(Color.argb(0x99, 0x10, 0x18, 0x2a));

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(22f);
        t.setTextColor(Color.WHITE);
        t.setGravity(Gravity.CENTER);
        box.addView(t);
        root.addView(box, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT));

        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        if (!touchable) {
            flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        }

        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                type, flags, PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;

        try {
            wm.addView(root, lp);
            overlay = root;
            AgentService.logEvent("overlay",
                    "shown touchable=" + touchable + " notTouchableFlag=" + (!touchable));
        } catch (Throwable e) {
            AgentService.logEvent("overlay", "addView failed: " + e.getClass().getSimpleName());
        }
    }

    private void hide() {
        if (overlay != null && wm != null) {
            try {
                wm.removeView(overlay);
            } catch (Throwable ignored) {
            }
        }
        overlay = null;
    }

    @Override
    public void onDestroy() {
        hide();
        super.onDestroy();
    }
}
