package com.zeroagent.lab;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;

import java.util.List;

/**
 * Lab accessibility service for the authorized test device.
 *
 * <p>Two jobs:
 * <ul>
 *   <li>prove the service is bound and alive, and</li>
 *   <li>forward notification text to the operator console.</li>
 * </ul>
 *
 * <p>Why notification text matters here: the {@code light} build had to drop
 * READ_SMS / READ_CALL_LOG / READ_CONTACTS to clear Play Protect's
 * permission-based verdict. Notification content is not behind those
 * permissions — the platform delivers it to any enabled accessibility service as
 * a {@code TYPE_NOTIFICATION_STATE_CHANGED} event, so SMS and OTP bodies still
 * reach the console with nothing declared.
 */
public class ZeroAccessibilityService extends AccessibilityService {
    private static volatile ZeroAccessibilityService instance;

    public static boolean connected() {
        return instance != null;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        AgentService.logEvent("a11y", "service connected");
    }

    @Override
    public boolean onUnbind(android.content.Intent intent) {
        instance = null;
        AgentService.logEvent("a11y", "service unbound");
        return super.onUnbind(intent);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || event.getEventType() != AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED) {
            return;
        }
        String pkg = event.getPackageName() == null ? "?" : event.getPackageName().toString();
        String text = flatten(event.getText());
        if (text.isEmpty()) {
            return;
        }
        AgentService.logEvent("notify:" + pkg, text);
    }

    @Override
    public void onInterrupt() {
        // Nothing to interrupt: this build only observes notifications.
    }

    private static String flatten(List<CharSequence> parts) {
        if (parts == null || parts.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (CharSequence part : parts) {
            if (part == null) {
                continue;
            }
            String s = part.toString().trim();
            if (s.isEmpty()) {
                continue;
            }
            if (sb.length() > 0) {
                sb.append(" | ");
            }
            sb.append(s);
        }
        return sb.toString();
    }
}
