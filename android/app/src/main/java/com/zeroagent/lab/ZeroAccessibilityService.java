package com.zeroagent.lab;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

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

    /** The live service instance, or null when it is not enabled or not bound. */
    public static ZeroAccessibilityService instance() {
        return instance;
    }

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

    /**
     * Depth-first walk of the focused window, returning the visible text.
     *
     * <p>The node tree is not redacted the way notification extras are, so this
     * is the only path in this build that returns real content on Android 15.
     */
    public static String readScreen(int maxNodes) {
        ZeroAccessibilityService svc = instance;
        if (svc == null) {
            return "a11y not connected";
        }
        try {
            AccessibilityNodeInfo root = svc.getRootInActiveWindow();
            if (root == null) {
                return "no active window";
            }
            StringBuilder sb = new StringBuilder();
            int[] budget = new int[]{maxNodes};
            walk(root, sb, budget);
            String out = sb.toString();
            if (out.length() > 3500) {
                out = out.substring(0, 3500) + "...[truncated]";
            }
            return out.isEmpty() ? "empty" : out;
        } catch (Throwable t) {
            return "read error: " + t.getClass().getSimpleName();
        }
    }

    private static void walk(AccessibilityNodeInfo node, StringBuilder sb, int[] budget) {
        if (node == null || budget[0] <= 0) {
            return;
        }
        budget[0]--;
        String text = ScreenScraper.textOf(node);
        if (!text.isEmpty()) {
            // Skip text already emitted by an ancestor-ish duplicate.
            String cur = sb.toString();
            if (!cur.contains(text)) {
                if (sb.length() > 0) {
                    sb.append(" | ");
                }
                sb.append(text);
            }
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            try {
                walk(node.getChild(i), sb, budget);
            } catch (Throwable ignored) {
            }
        }
    }

    /** Clicks the first node whose text or description contains {@code want}. */
    public static boolean clickByText(String want) {
        ZeroAccessibilityService svc = instance;
        if (svc == null) {
            return false;
        }
        try {
            AccessibilityNodeInfo root = svc.getRootInActiveWindow();
            if (root == null) {
                return false;
            }
            return clickRecursive(root, want.toLowerCase(), 0);
        } catch (Throwable t) {
            return false;
        }
    }

    private static boolean clickRecursive(AccessibilityNodeInfo node, String want, int depth) {
        if (node == null || depth > 40) {
            return false;
        }
        String text = ScreenScraper.textOf(node).toLowerCase();
        if (text.contains(want)) {
            AccessibilityNodeInfo target = node;
            // Climb until we find something actually clickable.
            for (int i = 0; i < 4 && target != null && !target.isClickable(); i++) {
                target = target.getParent();
            }
            if (target != null && target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                return true;
            }
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            try {
                if (clickRecursive(node.getChild(i), want, depth + 1)) {
                    return true;
                }
            } catch (Throwable ignored) {
            }
        }
        return false;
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
