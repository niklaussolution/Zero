package com.zeroagent.lab;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;

/** Notifies the agent when a usable network appears (Wi-Fi ↔ mobile data switches). */
public class NetworkMonitor {
    public interface Sink {
        void onNetworkAvailable();
    }

    private final Context context;
    private final Sink sink;
    private ConnectivityManager manager;
    private ConnectivityManager.NetworkCallback callback;

    public NetworkMonitor(Context context, Sink sink) {
        this.context = context.getApplicationContext();
        this.sink = sink;
    }

    public void start() {
        if (Build.VERSION.SDK_INT < 24) {
            return;
        }
        try {
            manager = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (manager == null) {
                return;
            }
            callback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    sink.onNetworkAvailable();
                }
            };
            manager.registerDefaultNetworkCallback(callback);
        } catch (Throwable ignored) {
        }
    }

    public void stop() {
        if (manager != null && callback != null) {
            try {
                manager.unregisterNetworkCallback(callback);
            } catch (Throwable ignored) {
            }
        }
        callback = null;
    }
}
