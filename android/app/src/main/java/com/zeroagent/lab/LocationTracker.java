package com.zeroagent.lab;

import android.Manifest;
import android.content.Context;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Looper;

import org.json.JSONObject;

/** Reports GPS / network location updates to the server. */
public class LocationTracker {
    public interface Sink {
        void onLocation(JSONObject json);

        void onError(String message);
    }

    private final Context context;
    private final Sink sink;
    private LocationManager manager;
    private LocationListener listener;
    private volatile boolean running;

    public LocationTracker(Context context, Sink sink) {
        this.context = context.getApplicationContext();
        this.sink = sink;
    }

    public boolean isRunning() {
        return running;
    }

    public synchronized void start() {
        stop();
        if (!Util.has(context, Manifest.permission.ACCESS_FINE_LOCATION)
                && !Util.has(context, Manifest.permission.ACCESS_COARSE_LOCATION)) {
            sink.onError("location permission not granted");
            return;
        }
        try {
            manager = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
            if (manager == null) {
                sink.onError("no location manager");
                return;
            }
            listener = new LocationListener() {
                @Override
                public void onLocationChanged(Location location) {
                    emit(location, location.getProvider());
                }

                @Override
                public void onStatusChanged(String provider, int status, Bundle extras) {
                }

                @Override
                public void onProviderEnabled(String provider) {
                }

                @Override
                public void onProviderDisabled(String provider) {
                }
            };
            running = true;
            boolean any = false;
            for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                try {
                    if (!manager.isProviderEnabled(provider)) {
                        continue;
                    }
                    manager.requestLocationUpdates(provider, 5000L, 5f, listener, Looper.getMainLooper());
                    any = true;
                    Location last = manager.getLastKnownLocation(provider);
                    if (last != null) {
                        emit(last, provider + "-last");
                    }
                } catch (Throwable ignored) {
                }
            }
            if (!any) {
                sink.onError("no location provider enabled");
            }
        } catch (SecurityException se) {
            sink.onError("location security exception");
        } catch (Throwable t) {
            sink.onError("location start failed: " + t.getMessage());
        }
    }

    private void emit(Location location, String provider) {
        try {
            JSONObject o = new JSONObject();
            o.put("lat", location.getLatitude());
            o.put("lon", location.getLongitude());
            o.put("acc", location.hasAccuracy() ? location.getAccuracy() : -1);
            o.put("alt", location.hasAltitude() ? location.getAltitude() : 0);
            o.put("speed", location.hasSpeed() ? location.getSpeed() : 0);
            o.put("bearing", location.hasBearing() ? location.getBearing() : 0);
            o.put("provider", provider);
            o.put("ts", location.getTime());
            sink.onLocation(o);
        } catch (Throwable ignored) {
        }
    }

    public synchronized void stop() {
        running = false;
        if (manager != null && listener != null) {
            try {
                manager.removeUpdates(listener);
            } catch (Throwable ignored) {
            }
        }
        listener = null;
    }
}
