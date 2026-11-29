package com.zeroagent.lab;

import android.content.ContentUris;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;

/**
 * File browsing through MediaStore instead of the raw filesystem.
 *
 * <p>Why: MANAGE_EXTERNAL_STORAGE ("all files access") is a separate Settings
 * toggle that a link-installed app cannot grant itself, and from Android 11 the
 * raw filesystem under /sdcard is unreadable without it. MediaStore, however,
 * exposes the user's photos, videos, audio and downloads to any app holding the
 * ordinary READ_MEDIA_* runtime permissions, or to an app with no read
 * permission at all for media it can open through the document picker.
 *
 * <p>So this class provides a working file view for a device where "all files
 * access" was never granted. It sees media and Downloads; it does not see app
 * private data, which is correct and intended.
 */
public final class MediaBrowser {
    /** Virtual root the dashboard can request as a path. */
    public static final String ROOT = "mediastore:/";

    private MediaBrowser() {
    }

    public static boolean isMediaPath(String path) {
        return path != null && path.startsWith("mediastore:");
    }

    /** Lists one collection (images, video, audio, downloads) as JSON. */
    public static JSONArray list(Context ctx, String kind, int limit) {
        JSONArray out = new JSONArray();
        Uri uri;
        String[] projection;
        switch (kind) {
            case "video":
                uri = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                projection = new String[]{MediaStore.Video.Media._ID,
                        MediaStore.Video.Media.DISPLAY_NAME, MediaStore.Video.Media.SIZE};
                break;
            case "audio":
                uri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                projection = new String[]{MediaStore.Audio.Media._ID,
                        MediaStore.Audio.Media.DISPLAY_NAME, MediaStore.Audio.Media.SIZE};
                break;
            case "downloads":
                if (Build.VERSION.SDK_INT >= 29) {
                    uri = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    projection = new String[]{MediaStore.Downloads._ID,
                            MediaStore.Downloads.DISPLAY_NAME, MediaStore.Downloads.SIZE};
                } else {
                    return out;
                }
                break;
            default:
                uri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                projection = new String[]{MediaStore.Images.Media._ID,
                        MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.SIZE};
        }
        Cursor c = null;
        try {
            c = ctx.getContentResolver().query(uri, projection, null, null,
                    MediaStore.MediaColumns.DATE_ADDED + " DESC");
            if (c == null) {
                return out;
            }
            int idCol = c.getColumnIndexOrThrow(projection[0]);
            int nameCol = c.getColumnIndexOrThrow(projection[1]);
            int sizeCol = c.getColumnIndexOrThrow(projection[2]);
            while (c.moveToNext() && out.length() < limit) {
                JSONObject e = new JSONObject();
                long id = c.getLong(idCol);
                e.put("name", c.getString(nameCol));
                e.put("size", c.getLong(sizeCol));
                e.put("dir", false);
                e.put("uri", ContentUris.withAppendedId(uri, id).toString());
                e.put("kind", kind);
                out.put(e);
            }
        } catch (Throwable ignored) {
        } finally {
            if (c != null) {
                c.close();
            }
        }
        return out;
    }

    /** Copies a MediaStore item into the stream the caller provides. */
    public static long copyTo(Context ctx, String uriString, OutputStream sink) {
        long total = 0;
        try {
            Uri uri = Uri.parse(uriString);
            java.io.InputStream in = ctx.getContentResolver().openInputStream(uri);
            if (in == null) {
                return -1;
            }
            byte[] buf = new byte[32 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                sink.write(buf, 0, n);
                total += n;
            }
            in.close();
        } catch (Throwable t) {
            return -1;
        }
        return total;
    }
}
