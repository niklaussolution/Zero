package com.zeroagent.lab;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.concurrent.TimeUnit;

/** Runs shell commands, optionally through su (root). */
public final class Shell {
    private static volatile Boolean rootCache;

    private Shell() {
    }

    public static boolean isRoot() {
        Boolean cached = rootCache;
        if (cached != null) {
            return cached;
        }
        String out;
        try {
            out = run("id", true, 8);
        } catch (Throwable t) {
            out = "";
        }
        boolean ok = out != null && out.contains("uid=0");
        rootCache = ok;
        return ok;
    }

    public static String runSh(String command) {
        return run(command, false, 20);
    }

    public static String runRoot(String command) {
        return run(command, true, 25);
    }

    public static String run(String command, boolean asRoot, int timeoutSeconds) {
        Process process = null;
        try {
            ProcessBuilder pb = asRoot
                    ? new ProcessBuilder("su", "-c", command)
                    : new ProcessBuilder("sh", "-c", command);
            pb.redirectErrorStream(true);
            process = pb.start();
            final Process p = process;
            Thread watchdog = new Thread(() -> {
                try {
                    if (!p.waitFor(timeoutSeconds, TimeUnit.SECONDS)) {
                        p.destroy();
                    }
                } catch (Throwable ignored) {
                }
            });
            watchdog.setDaemon(true);
            watchdog.start();
            InputStream in = process.getInputStream();
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                bos.write(buf, 0, n);
            }
            process.waitFor();
            return bos.toString("UTF-8");
        } catch (Throwable t) {
            return "error: " + t.getMessage();
        } finally {
            if (process != null) {
                try {
                    process.destroy();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    public static String quote(String value) {
        return "'" + Util.escapeSingleQuotes(value) + "'";
    }
}
