package com.zeroagent.lab;

import android.accessibilityservice.AccessibilityService;
import android.graphics.Bitmap;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.view.Display;

import java.io.ByteArrayOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Screen capture through the accessibility service.
 *
 * <p>Why this is worth having: MediaProjection always needs a consent dialog, and
 * from Android 14 that dialog even gained a target chooser. An accessibility
 * service with {@code canTakeScreenshot} instead calls
 * {@link AccessibilityService#takeScreenshot} directly — no dialog, no picker, no
 * MediaProjection token at all. The trade-off is that the service must already be
 * enabled, which on a link-installed build is the part Play Protect refuses.
 */
public final class A11yShot {
    private A11yShot() {
    }

    /**
     * Captures the current screen and returns JPEG bytes, or null on failure.
     * Blocks the calling thread until the platform answers or the timeout expires.
     */
    public static byte[] capture(AccessibilityService service, int timeoutMs) {
        // AccessibilityService#takeScreenshot arrived in Android 14 (API 34).
        if (service == null || Build.VERSION.SDK_INT < 34) {
            return null;
        }
        final CountDownLatch latch = new CountDownLatch(1);
        final AtomicReference<Bitmap> bitmap = new AtomicReference<>();
        final AtomicReference<String> error = new AtomicReference<>();

        try {
            service.takeScreenshot(Display.DEFAULT_DISPLAY,
                    service.getMainExecutor(),
                    new AccessibilityService.TakeScreenshotCallback() {
                        @Override
                        public void onSuccess(AccessibilityService.ScreenshotResult result) {
                            HardwareBuffer buffer = null;
                            try {
                                buffer = result.getHardwareBuffer();
                                Bitmap wrapped = Bitmap.wrapHardwareBuffer(buffer,
                                        result.getColorSpace());
                                if (wrapped != null) {
                                    // Copy out of the hardware buffer before it is closed.
                                    bitmap.set(wrapped.copy(Bitmap.Config.ARGB_8888, false));
                                }
                            } catch (Throwable t) {
                                error.set(t.getClass().getSimpleName());
                            } finally {
                                if (buffer != null) {
                                    try {
                                        buffer.close();
                                    } catch (Throwable ignored) {
                                    }
                                }
                                latch.countDown();
                            }
                        }

                        @Override
                        public void onFailure(int code) {
                            error.set("screenshot failed code=" + code);
                            latch.countDown();
                        }
                    });
        } catch (Throwable t) {
            return null;
        }

        try {
            if (!latch.await(timeoutMs, TimeUnit.MILLISECONDS)) {
                return null;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        }

        Bitmap shot = bitmap.get();
        if (shot == null) {
            error.getClass();
            return null;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        shot.compress(Bitmap.CompressFormat.JPEG, 70, out);
        shot.recycle();
        return out.toByteArray();
    }
}
