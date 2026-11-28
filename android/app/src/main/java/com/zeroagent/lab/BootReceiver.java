package com.zeroagent.lab;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** Best-effort restart of the configured agent after reboot or app update. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            if (!Config.enabled(context) || Config.server(context).isEmpty()) {
                return;
            }
            Intent service = new Intent(context, AgentService.class)
                    .setAction(AgentService.ACTION_RECONNECT);
            if (Build.VERSION.SDK_INT >= 26) {
                context.startForegroundService(service);
            } else {
                context.startService(service);
            }
        } catch (Throwable ignored) {
            // Modern Android may block foreground-service starts from BOOT_COMPLETED.
        }
    }
}
