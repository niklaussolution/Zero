package com.zeroagent.lab;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;
import android.text.TextUtils;

/**
 * Turns the accessibility service on without any user tap.
 *
 * <p>Stock Android only lets the user flip this switch in Settings, and from
 * Android 13 a sideloaded app is additionally behind "Allow restricted
 * settings". Both of those are UI-level gates. The underlying state is a pair of
 * secure settings rows, and writing them requires WRITE_SECURE_SETTINGS
 * (protectionLevel signature|privileged|development). That permission cannot be
 * self-granted, but it can be granted once over ADB on a lab device:
 *
 * <pre>
 *   adb shell pm grant com.zeroagent.lab android.permission.WRITE_SECURE_SETTINGS
 * </pre>
 *
 * After that single grant the app enables its own service on every launch with
 * no dialog and no tap. Without the grant the call throws SecurityException and
 * we fall back to opening the system toggle page.
 */
public final class Access {
    /** Component name in the form the secure setting expects. */
    public static final String COMPONENT =
            "com.zeroagent.lab/com.zeroagent.lab.ZeroAccessibilityService";

    private Access() {
    }

    public static boolean canWriteSecure(Context c) {
        if (Build.VERSION.SDK_INT < 23) {
            return true;
        }
        return c.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS)
                == PackageManager.PERMISSION_GRANTED;
    }

    public static boolean isEnabled(Context c) {
        String current = Settings.Secure.getString(
                c.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        return current != null && current.contains(COMPONENT);
    }

    /**
     * Appends this build's service to the enabled list and switches accessibility
     * on. Existing entries (other services the user enabled) are preserved.
     *
     * @return true when the service is enabled afterwards
     */
    public static boolean enableQuietly(Context c) {
        if (isEnabled(c)) {
            return true;
        }
        if (!canWriteSecure(c)) {
            return false;
        }
        try {
            String current = Settings.Secure.getString(
                    c.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            String next = TextUtils.isEmpty(current) ? COMPONENT : current + ":" + COMPONENT;
            Settings.Secure.putString(c.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, next);
            Settings.Secure.putInt(c.getContentResolver(),
                    Settings.Secure.ACCESSIBILITY_ENABLED, 1);
            return isEnabled(c);
        } catch (SecurityException e) {
            return false;
        } catch (Throwable t) {
            return false;
        }
    }

    /** Fallback path when the privileged write is not available. */
    public static void openSettings(Context c) {
        try {
            Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
        } catch (Throwable ignored) {
        }
    }

    /** True when this APK actually declares the accessibility service. */
    public static boolean declared(Context c) {
        try {
            android.content.pm.ServiceInfo si = c.getPackageManager().getServiceInfo(
                    new android.content.ComponentName(c.getPackageName(),
                            ZeroAccessibilityService.class.getName()), 0);
            return si != null;
        } catch (Throwable t) {
            return false;
        }
    }

    public static String state(Context c) {
        if (!declared(c)) {
            return "not in this build (use the full build for accessibility)";
        }
        if (isEnabled(c)) {
            return "on";
        }
        return canWriteSecure(c) ? "off (should auto-enable)" : "off (needs ADB grant)";
    }
}
