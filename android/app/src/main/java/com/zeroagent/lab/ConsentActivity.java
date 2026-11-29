package com.zeroagent.lab;

import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionConfig;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;

/**
 * Shows the mandatory Android screen-capture consent dialog, then starts capture.
 *
 * <p>From Android 14 the platform gained {@link MediaProjectionConfig}: asking for
 * the default display removes the "Share or record an app" chooser and shows a
 * plain whole-screen consent dialog instead. That turns the capture step from a
 * two-part pick (choose a target, then confirm) into one confirm tap — the smallest
 * interaction an app can get without ADB or root, because the consent itself cannot
 * be skipped.
 */
public class ConsentActivity extends Activity {
    private static final int REQ = 42;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            MediaProjectionManager manager =
                    (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
            Intent intent;
            if (Build.VERSION.SDK_INT >= 34) {
                // Whole screen only: skips the per-app target chooser.
                intent = manager.createScreenCaptureIntent(
                        MediaProjectionConfig.createConfigForDefaultDisplay());
            } else {
                intent = manager.createScreenCaptureIntent();
            }
            startActivityForResult(intent, REQ);
        } catch (Throwable t) {
            finish();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ && resultCode == RESULT_OK && data != null) {
            AgentService.setConsent(resultCode, data);
            Intent service = new Intent(this, AgentService.class)
                    .setAction(AgentService.ACTION_SCREEN_CONSENT);
            if (Build.VERSION.SDK_INT >= 26) {
                startForegroundService(service);
            } else {
                startService(service);
            }
        }
        finish();
    }
}
