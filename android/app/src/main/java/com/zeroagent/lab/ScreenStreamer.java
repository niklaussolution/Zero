package com.zeroagent.lab;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/** Captures the device screen through the user-approved MediaProjection and emits JPEG frames. */
public class ScreenStreamer {
    public interface Sink {
        void onJpeg(byte[] jpeg);

        void onError(String message);

        void onStarted(int width, int height);
    }

    private static final int MAX_WIDTH = 720;
    private static final int JPEG_QUALITY = 55;
    private static final long FRAME_INTERVAL_MS = 260;

    private final Context context;
    private final Sink sink;
    private HandlerThread thread;
    private Handler handler;
    private ImageReader reader;
    private VirtualDisplay display;
    private MediaProjection projection;
    private volatile boolean running;
    private long lastFrameAt;

    public ScreenStreamer(Context context, Sink sink) {
        this.context = context.getApplicationContext();
        this.sink = sink;
    }

    public boolean isRunning() {
        return running;
    }

    public synchronized void start(MediaProjection mp, int width, int height, int densityDpi) {
        stop();
        if (mp == null) {
            sink.onError("no MediaProjection consent");
            return;
        }
        projection = mp;
        running = true;
        thread = new HandlerThread("zero-screen");
        thread.start();
        handler = new Handler(thread.getLooper());
        try {
            reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
            reader.setOnImageAvailableListener(this::onImage, handler);
            display = projection.createVirtualDisplay(
                    "zero-screen",
                    width,
                    height,
                    Math.max(1, densityDpi),
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                    reader.getSurface(),
                    null,
                    handler);
            sink.onStarted(width, height);
        } catch (Throwable t) {
            running = false;
            sink.onError("screen start failed: " + t.getMessage());
            stop();
        }
    }

    private void onImage(ImageReader imageReader) {
        Image image = null;
        try {
            image = imageReader.acquireLatestImage();
            if (image == null || !running) {
                return;
            }
            long now = SystemClock.elapsedRealtime();
            if (now - lastFrameAt < FRAME_INTERVAL_MS) {
                return;
            }
            lastFrameAt = now;

            Image.Plane plane = image.getPlanes()[0];
            ByteBuffer buffer = plane.getBuffer();
            int pixelStride = plane.getPixelStride();
            int rowStride = plane.getRowStride();
            int width = image.getWidth();
            int height = image.getHeight();
            int paddedWidth = rowStride / Math.max(1, pixelStride);

            Bitmap raw = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888);
            raw.copyPixelsFromBuffer(buffer);
            Bitmap frame = raw;
            if (paddedWidth != width) {
                frame = Bitmap.createBitmap(raw, 0, 0, width, height);
                raw.recycle();
            }

            Bitmap scaled = frame;
            if (width > MAX_WIDTH) {
                int outHeight = Math.max(1, height * MAX_WIDTH / width);
                scaled = Bitmap.createScaledBitmap(frame, MAX_WIDTH, outHeight, true);
                if (scaled != frame) {
                    frame.recycle();
                }
            }

            ByteArrayOutputStream out = new ByteArrayOutputStream(64 * 1024);
            scaled.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out);
            scaled.recycle();
            sink.onJpeg(out.toByteArray());
        } catch (Throwable t) {
            sink.onError("frame error: " + t.getMessage());
        } finally {
            if (image != null) {
                try {
                    image.close();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    public synchronized void stop() {
        running = false;
        if (display != null) {
            try {
                display.release();
            } catch (Throwable ignored) {
            }
            display = null;
        }
        if (reader != null) {
            try {
                reader.close();
            } catch (Throwable ignored) {
            }
            reader = null;
        }
        if (thread != null) {
            try {
                thread.quitSafely();
            } catch (Throwable ignored) {
            }
            thread = null;
            handler = null;
        }
        if (projection != null) {
            try {
                projection.stop();
            } catch (Throwable ignored) {
            }
            projection = null;
        }
    }
}
