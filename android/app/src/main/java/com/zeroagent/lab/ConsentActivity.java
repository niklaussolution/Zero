package com.zeroagent.lab;

import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;

/** Shows the mandatory Android screen-capture consent dialog, then starts capture. */
public class ConsentActivity extends Activity {
    private static final int REQ = 42;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            MediaProjectionManager manager =
                    (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
            startActivityForResult(manager.createScreenCaptureIntent(), REQ);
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
