package com.zeroagent.lab;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;

import org.json.JSONObject;

/** Small shared helpers. */
public final class Util {
    private Util() {
    }

    public static String deviceLabel() {
        String man = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
        String model = Build.MODEL == null ? "" : Build.MODEL;
        if (model.toLowerCase().startsWith(man.toLowerCase())) {
            return model;
        }
        return (man + " " + model).trim();
    }

    public static boolean has(Context c, String permission) {
        return c.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    public static JSONObject permissions(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("camera", has(c, Manifest.permission.CAMERA));
            o.put("mic", has(c, Manifest.permission.RECORD_AUDIO));
            o.put("location", has(c, Manifest.permission.ACCESS_FINE_LOCATION));
            o.put("sms", has(c, Manifest.permission.READ_SMS));
            o.put("contacts", has(c, Manifest.permission.READ_CONTACTS));
            o.put("calls", has(c, Manifest.permission.READ_CALL_LOG));
            if (Build.VERSION.SDK_INT >= 30) {
                o.put("storage", Environment.isExternalStorageManager());
            } else {
                o.put("storage", has(c, Manifest.permission.READ_EXTERNAL_STORAGE));
            }
        } catch (Exception ignored) {
        }
        return o;
    }

    public static int battery(Context c) {
        try {
            BatteryManager bm = (BatteryManager) c.getSystemService(Context.BATTERY_SERVICE);
            return bm == null ? -1 : bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        } catch (Throwable t) {
            return -1;
        }
    }

    public static String escapeSingleQuotes(String value) {
        if (value == null) {
            return "";
        }
        return value.replace("'", "'\\''");
    }

    public static String humanBytes(long bytes) {
        if (bytes < 1024) {
            return bytes + " B";
        }
        double kb = bytes / 1024.0;
        if (kb < 1024) {
            return String.format("%.1f KB", kb);
        }
        double mb = kb / 1024.0;
        if (mb < 1024) {
            return String.format("%.1f MB", mb);
        }
        return String.format("%.2f GB", mb / 1024.0);
    }
}
