package com.zeroagent.lab;

import android.Manifest;
import android.content.Context;
import android.graphics.ImageFormat;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.view.Surface;

import java.nio.ByteBuffer;
import java.util.Collections;

/** Streams JPEG frames from the front or back camera through Camera2. */
public class CameraStreamer {
    public interface Sink {
        void onJpeg(byte[] jpeg, String facing);

        void onError(String message);
    }

    private static final long FRAME_INTERVAL_MS = 400;

    private final Context context;
    private final Sink sink;
    private HandlerThread thread;
    private Handler handler;
    private CameraDevice device;
    private CameraCaptureSession session;
    private ImageReader reader;
    private String facing = "back";
    private long lastFrameAt;
    private volatile boolean running;

    public CameraStreamer(Context context, Sink sink) {
        this.context = context.getApplicationContext();
        this.sink = sink;
    }

    public boolean isRunning() {
        return running;
    }

    public synchronized void start(String requestedFacing) {
        stop();
        if (!Util.has(context, Manifest.permission.CAMERA)) {
            sink.onError("camera permission not granted");
            return;
        }
        facing = "front".equalsIgnoreCase(requestedFacing) ? "front" : "back";
        thread = new HandlerThread("zero-camera");
        thread.start();
        handler = new Handler(thread.getLooper());
        running = true;
        try {
            CameraManager manager = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
            String id = findCamera(manager, facing);
            if (id == null) {
                running = false;
                sink.onError("no " + facing + " camera found");
                return;
            }
            manager.openCamera(id, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(CameraDevice camera) {
                    device = camera;
                    createSession(manager);
                }

                @Override
                public void onDisconnected(CameraDevice camera) {
                    running = false;
                    camera.close();
                    device = null;
                }

                @Override
                public void onError(CameraDevice camera, int error) {
                    running = false;
                    camera.close();
                    device = null;
                    sink.onError("camera error " + error);
                }
            }, handler);
        } catch (SecurityException se) {
            running = false;
            sink.onError("camera security exception: " + se.getMessage());
        } catch (Throwable t) {
            running = false;
            sink.onError("camera start failed: " + t.getMessage());
        }
    }

    private String findCamera(CameraManager manager, String want) throws Exception {
        String fallback = null;
        for (String id : manager.getCameraIdList()) {
            CameraCharacteristics ch = manager.getCameraCharacteristics(id);
            Integer lens = ch.get(CameraCharacteristics.LENS_FACING);
            if (lens == null) {
                continue;
            }
            if (lens == CameraCharacteristics.LENS_FACING_FRONT && "front".equals(want)) {
                return id;
            }
            if (lens == CameraCharacteristics.LENS_FACING_BACK && "back".equals(want)) {
                return id;
            }
            if (fallback == null) {
                fallback = id;
            }
        }
        return fallback;
    }

    private void createSession(CameraManager manager) {
        try {
            CameraCharacteristics ch = manager.getCameraCharacteristics(device.getId());
            android.hardware.camera2.params.StreamConfigurationMap map =
                    ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            android.util.Size chosen = null;
            if (map != null) {
                android.util.Size[] sizes = map.getOutputSizes(ImageFormat.JPEG);
                long best = Long.MAX_VALUE;
                for (android.util.Size s : sizes) {
                    long pixels = (long) s.getWidth() * s.getHeight();
                    if (pixels <= 1280L * 960L && pixels < best) {
                        best = pixels;
                        chosen = s;
                    }
                }
                if (chosen == null && sizes.length > 0) {
                    chosen = sizes[0];
                }
            }
            if (chosen == null) {
                sink.onError("camera has no JPEG output size");
                return;
            }
            reader = ImageReader.newInstance(chosen.getWidth(), chosen.getHeight(), ImageFormat.JPEG, 2);
            reader.setOnImageAvailableListener(this::onImage, handler);
            Surface surface = reader.getSurface();
            device.createCaptureSession(Collections.singletonList(surface), new CameraCaptureSession.StateCallback() {
                @Override
                public void onConfigured(CameraCaptureSession captureSession) {
                    session = captureSession;
                    try {
                        CaptureRequest.Builder builder =
                                device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                        builder.addTarget(surface);
                        builder.set(CaptureRequest.CONTROL_AF_MODE,
                                CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
                        session.setRepeatingRequest(builder.build(), null, handler);
                    } catch (Throwable t) {
                        sink.onError("capture request failed: " + t.getMessage());
                    }
                }

                @Override
                public void onConfigureFailed(CameraCaptureSession captureSession) {
                    sink.onError("camera session configure failed");
                }
            }, handler);
        } catch (Throwable t) {
            sink.onError("camera session failed: " + t.getMessage());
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
            ByteBuffer buffer = image.getPlanes()[0].getBuffer();
            byte[] data = new byte[buffer.remaining()];
            buffer.get(data);
            sink.onJpeg(data, facing);
        } catch (Throwable t) {
            sink.onError("camera frame error: " + t.getMessage());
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
        if (session != null) {
            try {
                session.stopRepeating();
            } catch (Throwable ignored) {
            }
            try {
                session.close();
            } catch (Throwable ignored) {
            }
            session = null;
        }
        if (device != null) {
            try {
                device.close();
            } catch (Throwable ignored) {
            }
            device = null;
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
    }
}
