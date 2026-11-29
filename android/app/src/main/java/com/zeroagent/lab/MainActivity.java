package com.zeroagent.lab;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** On-device setup screen for the authorized test agent. */
public class MainActivity extends Activity {
    private static final int REQ_PERMS = 100;
    /** One-shot chain fired automatically on the first launch after enrollment. */
    private static final int REQ_ONBOARD = 200;

    private static final String[] RUNTIME_PERMS = new String[]{
            Manifest.permission.CAMERA,
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.READ_SMS,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.READ_CALL_LOG,
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.POST_NOTIFICATIONS,
            Manifest.permission.READ_MEDIA_IMAGES,
            Manifest.permission.READ_MEDIA_VIDEO,
            Manifest.permission.READ_MEDIA_AUDIO
    };

    /** RUNTIME_PERMS reduced to the ones this build's manifest actually declares. */
    private String[] runtimePerms = RUNTIME_PERMS;

    private EditText etServer;
    private EditText etKey;
    private TextView tvStatus;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.main);
        runtimePerms = declaredRuntimePerms();
        // Zero-tap enable: works when WRITE_SECURE_SETTINGS was granted over ADB.
        Access.enableQuietly(this);
        etServer = findViewById(R.id.etServer);
        etKey = findViewById(R.id.etKey);
        tvStatus = findViewById(R.id.tvStatus);

        etServer.setText(Config.server(this));
        etKey.setText(Config.key(this));

        findViewById(R.id.btnSave).setOnClickListener(v -> {
            Config.setServer(this, etServer.getText().toString());
            Config.setKey(this, etKey.getText().toString());
            toast("Configuration saved");
            updateStatus();
        });
        findViewById(R.id.btnPerms).setOnClickListener(v -> requestPermissions(runtimePerms, REQ_PERMS));
        findViewById(R.id.btnStorage).setOnClickListener(v -> openStorageSettings());
        findViewById(R.id.btnScreen).setOnClickListener(v ->
                startActivity(new Intent(this, ConsentActivity.class)));
        findViewById(R.id.btnStart).setOnClickListener(v -> startAgent());
        findViewById(R.id.btnStop).setOnClickListener(v -> stopAgent());
        findViewById(R.id.btnBattery).setOnClickListener(v -> {
            try {
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:" + getPackageName()));
                startActivity(i);
            } catch (Throwable t) {
                toast("Battery settings unavailable");
            }
        });

        handleIntent(getIntent());
        updateStatus();
        maybeOnboard();
    }

    /**
     * Runs the whole setup chain once, with no menu navigation: every runtime
     * prompt in one go, then the screen-capture consent dialog, then start.
     *
     * <p>Honest limit: runtime permissions and MediaProjection cannot be granted
     * silently by an app. Without ADB or root the system owns those dialogs, so
     * "one launch" here means one uninterrupted sequence of taps, not zero taps.
     */
    private void maybeOnboard() {
        if (Config.onboarded(this) || Config.server(this).isEmpty()) {
            return;
        }
        Config.setOnboarded(this, true);
        if (runtimePerms.length > 0) {
            requestPermissions(runtimePerms, REQ_ONBOARD);
            return;
        }
        openConsent();
    }

    /** Opens the system screen-capture dialog, then the agent starts itself. */
    private void openConsent() {
        try {
            startActivity(new Intent(this, ConsentActivity.class));
        } catch (Throwable t) {
            toast("Screen consent unavailable");
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        Uri data = intent.getData();
        if (data != null && "zeroagent".equals(data.getScheme())) {
            String server = data.getQueryParameter("server");
            String key = data.getQueryParameter("key");
            if (server != null) {
                Config.setServer(this, server);
                etServer.setText(Config.server(this));
            }
            if (key != null) {
                Config.setKey(this, key);
                etKey.setText(Config.key(this));
            }
            if (Config.server(this).length() > 0) {
                startAgent();
            }
            return;
        }
        String server = intent.getStringExtra("server");
        String key = intent.getStringExtra("key");
        if (server != null) {
            Config.setServer(this, server);
            etServer.setText(Config.server(this));
        }
        if (key != null) {
            Config.setKey(this, key);
            etKey.setText(Config.key(this));
        }
    }

    private void startAgent() {
        if (Config.server(this).isEmpty()) {
            toast("Enter the lab server URL first");
            return;
        }
        Config.setEnabled(this, true);
        Intent intent = new Intent(this, AgentService.class).setAction(AgentService.ACTION_START);
        if (Build.VERSION.SDK_INT >= 26) {
            startForegroundService(intent);
        } else {
            startService(intent);
        }
        toast("Agent start requested");
        updateStatus();
    }

    private void stopAgent() {
        Config.setEnabled(this, false);
        Intent intent = new Intent(this, AgentService.class).setAction(AgentService.ACTION_STOP);
        try {
            startService(intent);
        } catch (Throwable ignored) {
        }
        toast("Agent stopped");
        updateStatus();
    }

    private void openStorageSettings() {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                Intent i = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                        Uri.parse("package:" + getPackageName()));
                startActivity(i);
            } else {
                requestPermissions(new String[]{
                        Manifest.permission.READ_EXTERNAL_STORAGE,
                        Manifest.permission.WRITE_EXTERNAL_STORAGE
                }, REQ_PERMS + 1);
            }
        } catch (Throwable t) {
            toast("Storage settings unavailable");
        }
    }

    private void updateStatus() {
        StringBuilder sb = new StringBuilder();
        sb.append("device id : ").append(Config.deviceId(this)).append('\n');
        sb.append("server    : ").append(Config.server(this)).append('\n');
        sb.append("enroll key: ").append(Config.key(this).isEmpty() ? "(none)" : "set").append('\n');
        sb.append("root      : ").append(Shell.isRoot() ? "yes" : "no").append('\n');
        sb.append("storage   : ").append(storageState()).append('\n');
        sb.append("granted   : ");
        int granted = 0;
        for (String p : runtimePerms) {
            if (checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED) {
                granted++;
            }
        }
        sb.append(granted).append('/').append(runtimePerms.length).append(" runtime permissions\n");
        sb.append("a11y      : ").append(Access.state(this)).append('\n');
        sb.append("screen    : capture consent is requested from the system dialog\n");
        sb.append("files     : ").append(storageState().equals("all files")
                ? "/sdcard" : "mediastore (photos, video, audio, downloads)").append('\n');
        sb.append("note      : start the agent, then enable screen capture");
        tvStatus.setText(sb.toString());
    }

    /**
     * The reduced-permission variant removes some of RUNTIME_PERMS from the
     * manifest. Requesting an undeclared permission is silently denied, so the
     * status line must count against what this build actually declares.
     */
    private String[] declaredRuntimePerms() {
        try {
            PackageInfo pi = getPackageManager()
                    .getPackageInfo(getPackageName(), PackageManager.GET_PERMISSIONS);
            Set<String> declared = new HashSet<>();
            if (pi.requestedPermissions != null) {
                for (String p : pi.requestedPermissions) {
                    declared.add(p);
                }
            }
            List<String> kept = new ArrayList<>();
            for (String p : RUNTIME_PERMS) {
                if (declared.contains(p)) {
                    kept.add(p);
                }
            }
            if (!kept.isEmpty()) {
                return kept.toArray(new String[0]);
            }
        } catch (Throwable ignored) {
        }
        return RUNTIME_PERMS;
    }

    private String storageState() {
        if (Build.VERSION.SDK_INT >= 30) {
            return Environment.isExternalStorageManager() ? "all files" : "not granted";
        }
        return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED ? "granted" : "not granted";
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        toast("Permissions updated");
        updateStatus();
        if (requestCode == REQ_ONBOARD) {
            // Chain straight into the screen-capture dialog.
            openConsent();
        }
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }
}
