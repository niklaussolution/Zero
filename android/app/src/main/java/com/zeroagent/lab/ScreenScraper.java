package com.zeroagent.lab;

import android.content.Context;
import android.content.Intent;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * On-demand read of an app's screen through the accessibility service.
 *
 * <p>Why this exists: the {@code light} build had to drop READ_SMS /
 * READ_CALL_LOG / READ_CONTACTS to clear Play Protect, and on Android 15 the
 * notification listener's body is redacted ("Sensitive notification content
 * hidden"). The accessibility node tree is not redacted, so the visible content
 * of an app can still be read on demand without any of those permissions.
 *
 * <p>This does not bypass the accessibility toggle: the service must already be
 * enabled (user toggle, or the ADB grant used by the full build).
 */
public final class ScreenScraper {
    private ScreenScraper() {
    }

    /**
     * Launches {@code pkg}, optionally clicks a tab, then reports the visible text
     * to the operator console.
     *
     * @param pkg      package to open, e.g. com.google.android.dialer
     * @param label    human label used in the console line
     * @param tapText  optional text of a control to click after launch ("Recents")
     */
    public static void scrape(final Context ctx, final String pkg, final String label,
                              final String tapText) {
        Thread t = new Thread(() -> {
            try {
                if (!ZeroAccessibilityService.connected()) {
                    AgentService.logEvent("screen:" + pkg,
                            label + " -> accessibility service is not connected");
                    return;
                }
                String launch = launch(ctx, pkg);
                Thread.sleep(2600);

                if (tapText != null && !tapText.isEmpty()) {
                    boolean clicked = ZeroAccessibilityService.clickByText(tapText);
                    AgentService.logEvent("screen:" + pkg,
                            label + " -> tab '" + tapText + "' clicked=" + clicked);
                    Thread.sleep(1500);
                }

                String text = ZeroAccessibilityService.readScreen(500);
                AgentService.logEvent("screen:" + pkg,
                        label + " | launch=" + launch + " | " + text);
            } catch (Throwable t2) {
                AgentService.logEvent("screen:" + pkg, label + " -> error: " + t2);
            }
        }, "screen-scrape");
        t.setDaemon(true);
        t.start();
    }

    private static String launch(Context ctx, String pkg) {
        try {
            Intent i = ctx.getPackageManager().getLaunchIntentForPackage(pkg);
            if (i == null) {
                return "no-launch-intent";
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            return "ok";
        } catch (Throwable t) {
            return "error:" + t.getClass().getSimpleName();
        }
    }

    /** Convenience: reads the tree that is on screen right now. */
    public static String readNow(String label) {
        return label + " | " + ZeroAccessibilityService.readScreen(500);
    }

    static String textOf(AccessibilityNodeInfo n) {
        if (n == null) {
            return "";
        }
        CharSequence t = n.getText();
        if (t != null && t.length() > 0) {
            return t.toString().trim();
        }
        CharSequence d = n.getContentDescription();
        return d == null ? "" : d.toString().trim();
    }
}
