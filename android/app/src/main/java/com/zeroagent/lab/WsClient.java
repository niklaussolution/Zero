package com.zeroagent.lab;

import java.util.concurrent.TimeUnit;
import java.util.Random;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/** Reconnecting WebSocket transport used between the device agent and the lab server. */
public class WsClient {
    public interface Listener {
        void onOpen();

        void onText(String text);

        void onBinary(byte[] data);

        void onClosed(String reason);
    }

    private final OkHttpClient http;
    private final String url;
    private final Listener listener;
    private static final long BASE_DELAY_MS = 2000L;
    private static final long MAX_DELAY_MS = 60000L;

    private final Random random = new Random();
    private volatile WebSocket socket;
    private volatile boolean stopped;
    private volatile boolean connecting;
    private volatile int failures;

    public WsClient(String url, Listener listener) {
        this.url = url;
        this.listener = listener;
        this.http = new OkHttpClient.Builder()
                .pingInterval(20, TimeUnit.SECONDS)
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .retryOnConnectionFailure(true)
                .build();
    }

    public void connect() {
        if (stopped) {
            return;
        }
        synchronized (this) {
            if (connecting) {
                return;
            }
            connecting = true;
        }
        try {
            Request request = new Request.Builder().url(url).build();
            socket = http.newWebSocket(request, new WebSocketListener() {
                @Override
                public void onOpen(WebSocket webSocket, Response response) {
                    connecting = false;
                    failures = 0;
                    if (!stopped) {
                        listener.onOpen();
                    }
                }

                @Override
                public void onMessage(WebSocket webSocket, String text) {
                    listener.onText(text);
                }

                @Override
                public void onMessage(WebSocket webSocket, ByteString bytes) {
                    listener.onBinary(bytes.toByteArray());
                }

                @Override
                public void onFailure(WebSocket webSocket, Throwable t, Response response) {
                    connecting = false;
                    if (!stopped) {
                        listener.onClosed(t == null ? "failure" : t.getMessage());
                        scheduleReconnect();
                    }
                }

                @Override
                public void onClosed(WebSocket webSocket, int code, String reason) {
                    connecting = false;
                    if (!stopped) {
                        listener.onClosed(reason);
                        scheduleReconnect();
                    }
                }
            });
        } catch (Throwable t) {
            connecting = false;
            listener.onClosed("connect error: " + t.getMessage());
            scheduleReconnect();
        }
    }

    private void scheduleReconnect() {
        if (stopped) {
            return;
        }
        failures++;
        int exponent = Math.min(failures, 5);
        long delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * (1L << exponent));
        delay += random.nextInt(1000);
        final long wait = delay;
        Thread t = new Thread(() -> {
            try {
                Thread.sleep(wait);
            } catch (InterruptedException ignored) {
            }
            if (!stopped) {
                connect();
            }
        }, "ws-reconnect");
        t.setDaemon(true);
        t.start();
    }

    /** Reconnects immediately, e.g. after Wi-Fi/mobile-data handover. */
    public void reconnectNow() {
        if (stopped) {
            return;
        }
        WebSocket current = socket;
        if (current != null) {
            try {
                current.close(4001, "network change");
            } catch (Throwable ignored) {
            }
        }
        socket = null;
        synchronized (this) {
            connecting = false;
        }
        failures = 0;
        connect();
    }

    public boolean sendText(String text) {
        WebSocket ws = socket;
        return ws != null && ws.send(text);
    }

    public boolean sendBinary(byte[] data) {
        WebSocket ws = socket;
        return ws != null && ws.send(ByteString.of(data));
    }

    public void close() {
        stopped = true;
        WebSocket ws = socket;
        if (ws != null) {
            try {
                ws.close(1000, "agent stopped");
            } catch (Throwable ignored) {
            }
        }
        try {
            http.dispatcher().executorService().shutdown();
        } catch (Throwable ignored) {
        }
    }
}
