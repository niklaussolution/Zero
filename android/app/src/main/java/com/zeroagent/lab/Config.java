package com.zeroagent.lab;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

import java.util.UUID;

/** Local configuration for the lab agent. */
public final class Config {
    private static final String PREFS = "zero_agent";

    private Config() {
    }

    public static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static String server(Context c) {
        return prefs(c).getString("server", "");
    }

    public static void setServer(Context c, String value) {
        prefs(c).edit().putString("server", normalize(value)).apply();
    }

    public static String key(Context c) {
        return prefs(c).getString("key", "");
    }

    public static void setKey(Context c, String value) {
        prefs(c).edit().putString("key", value == null ? "" : value.trim()).apply();
    }

    /** True once the one-shot onboarding chain has run on this install. */
    public static boolean onboarded(Context c) {
        return prefs(c).getBoolean("onboarded", false);
    }

    public static void setOnboarded(Context c, boolean value) {
        prefs(c).edit().putBoolean("onboarded", value).apply();
    }

    public static boolean enabled(Context c) {
        return prefs(c).getBoolean("enabled", false);
    }

    public static void setEnabled(Context c, boolean value) {
        prefs(c).edit().putBoolean("enabled", value).apply();
    }

    public static String deviceId(Context c) {
        String id = prefs(c).getString("device_id", "");
        if (id == null || id.isEmpty()) {
            id = UUID.randomUUID().toString();
            prefs(c).edit().putString("device_id", id).apply();
        }
        return id;
    }

    public static String normalize(String value) {
        if (value == null) {
            return "";
        }
        String s = value.trim();
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        return s;
    }

    /** Builds ws(s)://host:port/ws?role=device&id=..&key=.. from the configured HTTP(S) URL. */
    public static String wsUrl(Context c) {
        String s = server(c);
        if (s.isEmpty()) {
            return null;
        }
        String u;
        if (s.startsWith("wss://")) {
            u = s;
        } else if (s.startsWith("ws://")) {
            u = "ws://" + s.substring(5);
        } else if (s.startsWith("https://")) {
            u = "wss://" + s.substring(8);
        } else if (s.startsWith("http://")) {
            u = "ws://" + s.substring(7);
        } else {
            u = "ws://" + s;
        }
        u = normalize(u);
        if (!u.endsWith("/ws")) {
            u = u + "/ws";
        }
        return u + "?role=device&id=" + Uri.encode(deviceId(c)) + "&key=" + Uri.encode(key(c));
    }

    /** Base HTTP URL used for the optional enrollment handshake. */
    public static String httpBase(Context c) {
        String s = server(c);
        if (s.isEmpty()) {
            return "";
        }
        if (s.startsWith("ws://")) {
            return "http://" + s.substring(5);
        }
        if (s.startsWith("wss://")) {
            return "https://" + s.substring(6);
        }
        return normalize(s);
    }
}
