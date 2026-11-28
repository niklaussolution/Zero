package com.zeroagent.lab;

import android.Manifest;
import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;

/** Streams live microphone audio as raw PCM16 mono 16 kHz frames. */
public class AudioStreamer {
    public interface Sink {
        void onPcm(byte[] pcm);

        void onError(String message);
    }

    public static final int SAMPLE_RATE = 16000;

    private final Context context;
    private final Sink sink;
    private AudioRecord record;
    private Thread worker;
    private volatile boolean running;

    public AudioStreamer(Context context, Sink sink) {
        this.context = context.getApplicationContext();
        this.sink = sink;
    }

    public boolean isRunning() {
        return running;
    }

    public synchronized void start() {
        stop();
        if (!Util.has(context, Manifest.permission.RECORD_AUDIO)) {
            sink.onError("microphone permission not granted");
            return;
        }
        try {
            int min = AudioRecord.getMinBufferSize(SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            int bufferSize = Math.max(min * 2, 8192);
            record = new AudioRecord(MediaRecorder.AudioSource.MIC, SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufferSize);
            if (record.getState() != AudioRecord.STATE_INITIALIZED) {
                sink.onError("AudioRecord init failed");
                stop();
                return;
            }
            running = true;
            record.startRecording();
            worker = new Thread(() -> {
                byte[] buffer = new byte[3200]; // 100 ms
                while (running) {
                    int read = record.read(buffer, 0, buffer.length);
                    if (read > 0) {
                        byte[] out = new byte[read];
                        System.arraycopy(buffer, 0, out, 0, read);
                        sink.onPcm(out);
                    }
                }
            }, "zero-audio");
            worker.start();
        } catch (Throwable t) {
            running = false;
            sink.onError("audio start failed: " + t.getMessage());
            stop();
        }
    }

    public synchronized void stop() {
        running = false;
        if (worker != null) {
            try {
                worker.join(500);
            } catch (InterruptedException ignored) {
            }
            worker = null;
        }
        if (record != null) {
            try {
                if (record.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                    record.stop();
                }
            } catch (Throwable ignored) {
            }
            try {
                record.release();
            } catch (Throwable ignored) {
            }
            record = null;
        }
    }
}
