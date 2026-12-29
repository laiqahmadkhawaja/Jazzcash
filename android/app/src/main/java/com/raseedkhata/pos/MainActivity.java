package com.raseedkhata.pos;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public class MainActivity extends AppCompatActivity {

    private static final int PORT = 18082;
    private static final int REQ_PERMISSIONS = 1001;
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final String BASE_URL = "http://127.0.0.1:" + PORT + "/";
    private static final String OTA_VERSION_URL = "https://github.com/laiqahmadkhawaja/Jazzcash/releases/download/latest/version.json";
    private static final String OTA_ZIP_URL = "https://github.com/laiqahmadkhawaja/Jazzcash/releases/download/latest/www-update.zip";
    private static final String OTA_APK_URL = "https://github.com/laiqahmadkhawaja/Jazzcash/releases/download/latest/app-release.apk";

    private WebView webView;
    private int bioFailCount = 0;
    private static final int MAX_BIO_FAILS = 5;
    private LinearLayout loadingLayout;
    private TextView loadingText;
    private Process phpProcess;
    private PermissionRequest pendingWebPermissionRequest;
    private ValueCallback<Uri[]> fileUploadCallback;
    private ActivityResultLauncher<Intent> fileChooserLauncher;
    private final StringBuilder phpLog = new StringBuilder();
    private volatile boolean webPageLoaded = false;
    private JSONObject pendingSharedFile = null;
    private File pendingApkInstall = null;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        fileChooserLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (fileUploadCallback != null) {
                        Uri[] results = WebChromeClient.FileChooserParams.parseResult(result.getResultCode(), result.getData());
                        fileUploadCallback.onReceiveValue(results);
                        fileUploadCallback = null;
                    }
                }
        );

        FrameLayout root = new FrameLayout(this);

        webView = new WebView(this);
        webView.setVisibility(View.GONE);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri == null) return false;
                String url = uri.toString();
                if (url.startsWith(BASE_URL)) {
                    return false;
                }
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                    startActivity(intent);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Cannot open link: " + uri.getScheme(), Toast.LENGTH_SHORT).show();
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && url.startsWith(BASE_URL)) {
                    webPageLoaded = true;
                    if (pendingSharedFile != null) {
                        JSONObject payload = pendingSharedFile;
                        pendingSharedFile = null;
                        deliverSharedFileToWebView(payload);
                    }
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    showErrorScreen("WebView Error: " + error.getDescription() + "\nURL: " + request.getUrl());
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean needsCamera = false;
                    for (String res : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                            needsCamera = true;
                            break;
                        }
                    }
                    if (needsCamera && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        pendingWebPermissionRequest = request;
                        ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.CAMERA}, REQ_PERMISSIONS);
                    } else {
                        request.grant(request.getResources());
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (fileUploadCallback != null) {
                    fileUploadCallback.onReceiveValue(null);
                }
                fileUploadCallback = filePathCallback;
                Intent intent;
                try {
                    intent = fileChooserParams != null ? fileChooserParams.createIntent() : new Intent(Intent.ACTION_GET_CONTENT);
                    if (intent.getAction() == null) {
                        intent.setAction(Intent.ACTION_GET_CONTENT);
                    }
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                } catch (Exception e) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                }
                fileChooserLauncher.launch(Intent.createChooser(intent, "Select File"));
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                boolean isDelete = message != null && message.toLowerCase().contains("delete");
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle(isDelete ? "Confirm Delete" : getString(R.string.app_name))
                        .setMessage(message)
                        .setPositiveButton(isDelete ? "Delete" : "Confirm", (d, w) -> result.confirm())
                        .setNegativeButton("Cancel", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle(getString(R.string.app_name))
                        .setMessage(message)
                        .setPositiveButton("OK", (d, w) -> result.confirm())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }
        });

        webView.addJavascriptInterface(new AndroidBridge(), "RaseedAndroid");

        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            String filename = URLUtil.guessFileName(url, contentDisposition, mimetype);
            if (!filename.endsWith(".db") && url.contains("backup_db")) {
                filename = "raseed_khata_backup.db";
            }
            String finalName = filename;
            String cookies = CookieManager.getInstance().getCookie(url);
            new Thread(() -> saveFileToDownloads(url, cookies, finalName, mimetype)).start();
        });
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        // Branded Raseed Khata Loading Overlay
        loadingLayout = new LinearLayout(this);
        loadingLayout.setOrientation(LinearLayout.VERTICAL);
        loadingLayout.setGravity(Gravity.CENTER);
        loadingLayout.setBackgroundColor(0xFF0E3325);
        loadingLayout.setPadding(48, 48, 48, 48);

        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(0xFF134632);
        badgeBg.setCornerRadius(44f);
        badgeBg.setStroke(3, 0xFFF5B82E);

        TextView badgeIcon = new TextView(this);
        badgeIcon.setText("RK");
        badgeIcon.setTextColor(0xFFF5B82E);
        badgeIcon.setTextSize(28f);
        badgeIcon.setTypeface(Typeface.DEFAULT_BOLD);
        badgeIcon.setGravity(Gravity.CENTER);
        badgeIcon.setBackground(badgeBg);
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(160, 160);
        badgeLp.bottomMargin = 28;
        loadingLayout.addView(badgeIcon, badgeLp);

        TextView titleView = new TextView(this);
        titleView.setText("Raseed Khata");
        titleView.setTextColor(0xFFFFFFFF);
        titleView.setTextSize(26f);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setGravity(Gravity.CENTER);
        loadingLayout.addView(titleView);

        TextView subView = new TextView(this);
        subView.setText("POS · Wallets · Udhaar · 58mm Print");
        subView.setTextColor(0xB3FFFFFF);
        subView.setTextSize(13f);
        subView.setGravity(Gravity.CENTER);
        subView.setPadding(0, 8, 0, 36);
        loadingLayout.addView(subView);

        ProgressBar pb = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        pb.setIndeterminate(true);
        pb.setIndeterminateTintList(ColorStateList.valueOf(0xFFF5B82E));
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(360, LinearLayout.LayoutParams.WRAP_CONTENT);
        loadingLayout.addView(pb, pbLp);

        loadingText = new TextView(this);
        loadingText.setText("Starting Raseed Khata...");
        loadingText.setTextColor(0xD9FFFFFF);
        loadingText.setGravity(Gravity.CENTER);
        loadingText.setPadding(16, 20, 16, 0);
        loadingText.setTextSize(13.5f);
        loadingLayout.addView(loadingText);

        root.addView(loadingLayout, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(root);
        setupBackNavigation();
        requestRuntimePermissions();
        handleIncomingIntent(getIntent());
        new Thread(this::bootOfflineServer).start();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    @SuppressWarnings("deprecation")
    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action)) return;

        Uri streamUri;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        } else {
            streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (streamUri == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0) {
            streamUri = intent.getClipData().getItemAt(0).getUri();
        }
        if (streamUri == null) return;

        final Uri finalUri = streamUri;
        final String fallbackType = intent.getType();
        intent.setAction(null);

        new Thread(() -> {
            try {
                String mimeType = getContentResolver().getType(finalUri);
                if (mimeType == null || mimeType.isEmpty()) {
                    mimeType = fallbackType != null ? fallbackType : "image/jpeg";
                }
                String ext = ".jpg";
                if (mimeType.contains("pdf")) {
                    ext = ".pdf";
                } else if (mimeType.contains("png")) {
                    ext = ".png";
                } else if (mimeType.contains("webp")) {
                    ext = ".webp";
                }

                File cacheDir = new File(getFilesDir(), "www/shared_cache");
                if (!cacheDir.exists()) cacheDir.mkdirs();

                File[] oldFiles = cacheDir.listFiles();
                if (oldFiles != null) {
                    long cutoff = System.currentTimeMillis() - 3600_000L;
                    for (File f : oldFiles) {
                        if (f.lastModified() < cutoff) f.delete();
                    }
                }

                String fileName = "shared_" + System.currentTimeMillis() + ext;
                File outFile = new File(cacheDir, fileName);
                try (InputStream in = getContentResolver().openInputStream(finalUri);
                     OutputStream out = new FileOutputStream(outFile)) {
                    if (in == null) return;
                    copyStream(in, out);
                }

                JSONObject payload = new JSONObject();
                payload.put("url", BASE_URL + "shared_cache/" + fileName);
                payload.put("mime", mimeType);
                payload.put("name", fileName);
                payload.put("isPdf", mimeType.contains("pdf"));
                if (!mimeType.contains("pdf")) {
                    Bitmap bmp = BitmapFactory.decodeFile(outFile.getAbsolutePath());
                    if (bmp != null) {
                        payload.put("ocrText", runOcrOnBitmap(bmp));
                        bmp.recycle();
                    }
                }

                runOnUiThread(() -> {
                    if (webPageLoaded && webView != null && webView.getVisibility() == View.VISIBLE) {
                        deliverSharedFileToWebView(payload);
                    } else {
                        pendingSharedFile = payload;
                    }
                });
            } catch (Exception e) {
                appendLog("Share intent error: " + e.getMessage());
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Could not load shared file: " + e.getMessage(), Toast.LENGTH_LONG).show());
            }
        }).start();
    }

    private void deliverSharedFileToWebView(JSONObject payload) {
        if (webView == null || payload == null) return;
        String js = "window.__pendingSharedFile = " + payload.toString() + ";"
                + "if (typeof window.handleAndroidSharedFile === 'function') {"
                + "  window.handleAndroidSharedFile(window.__pendingSharedFile);"
                + "  window.__pendingSharedFile = null;"
                + "}";
        webView.evaluateJavascript(js, null);
    }

    private String runOcrOnBitmap(Bitmap bmp) {
        try {
            InputImage image = InputImage.fromBitmap(bmp, 0);
            Text result = Tasks.await(TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).process(image));
            return result != null && result.getText() != null ? result.getText() : "";
        } catch (Exception e) {
            appendLog("MLKit OCR error: " + e.getMessage());
            return "";
        }
    }

    private void requestRuntimePermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, new String[]{
                        Manifest.permission.BLUETOOTH_CONNECT,
                        Manifest.permission.BLUETOOTH_SCAN
                }, REQ_PERMISSIONS);
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_PERMISSIONS && pendingWebPermissionRequest != null) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                pendingWebPermissionRequest.grant(pendingWebPermissionRequest.getResources());
            } else {
                pendingWebPermissionRequest.deny();
            }
            pendingWebPermissionRequest = null;
        }
    }

    private void setStatus(String text) {
        runOnUiThread(() -> {
            if (loadingText != null) loadingText.setText(text);
        });
    }

    private void appendLog(String line) {
        synchronized (phpLog) {
            if (phpLog.length() > 4000) {
                phpLog.delete(0, phpLog.length() - 2000);
            }
            phpLog.append(line).append("\n");
        }
    }

    private void showErrorScreen(String msg) {
        runOnUiThread(() -> {
            String exitInfo = "";
            if (phpProcess != null) {
                try {
                    exitInfo = "\nPHP Exit Code: " + phpProcess.exitValue();
                } catch (IllegalThreadStateException e) {
                    exitInfo = "\nPHP Process: still running";
                }
            }
            String logs;
            synchronized (phpLog) {
                logs = phpLog.toString();
            }
            String fullMsg = msg + exitInfo + "\n\n--- PHP Logs ---\n" + logs;

            loadingLayout.removeAllViews();
            loadingLayout.setBackgroundColor(0xFFF8FAFC);
            loadingLayout.setVisibility(View.VISIBLE);
            webView.setVisibility(View.GONE);

            ScrollView sv = new ScrollView(this);
            TextView tv = new TextView(this);
            tv.setText(fullMsg);
            tv.setPadding(32, 48, 32, 32);
            tv.setTextSize(13f);
            tv.setTextIsSelectable(true);
            sv.addView(tv);
            loadingLayout.addView(sv, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.MATCH_PARENT));
        });
    }

    private void checkAndApplyOtaUpdate(File wwwDir) {
        try {
            String localCommit = "";
            File localVerFile = new File(wwwDir, "ota_version.json");
            if (localVerFile.exists()) {
                try (FileInputStream fis = new FileInputStream(localVerFile)) {
                    byte[] data = readAllBytes(fis);
                    JSONObject obj = new JSONObject(new String(data, StandardCharsets.UTF_8));
                    localCommit = obj.optString("commit", "");
                }
            }

            HttpURLConnection conn = (HttpURLConnection) new URL(OTA_VERSION_URL).openConnection();
            conn.setConnectTimeout(2500);
            conn.setReadTimeout(2500);
            conn.setInstanceFollowRedirects(true);
            if (conn.getResponseCode() != 200) {
                conn.disconnect();
                return;
            }

            String remoteJson;
            try (InputStream is = conn.getInputStream()) {
                remoteJson = new String(readAllBytes(is), StandardCharsets.UTF_8);
            }
            conn.disconnect();

            JSONObject remoteObj = new JSONObject(remoteJson);
            long remoteVersionCode = remoteObj.optLong("versionCode", 0);
            long currentVersionCode = 1;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    currentVersionCode = getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
                } else {
                    currentVersionCode = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
                }
            } catch (PackageManager.NameNotFoundException ignored) {}

            SharedPreferences prefs = getSharedPreferences("raseed_khata_prefs", MODE_PRIVATE);
            long lastPromptedApk = prefs.getLong("prompted_apk_version", -1);
            if (remoteVersionCode > currentVersionCode && remoteVersionCode != lastPromptedApk) {
                prefs.edit().putLong("prompted_apk_version", remoteVersionCode).apply();
                downloadAndPromptApkUpdate(remoteVersionCode);
            }

            String remoteCommit = remoteObj.optString("commit", "");
            if (remoteCommit.isEmpty() || remoteCommit.equals(localCommit)) {
                return;
            }

            setStatus("Downloading Update (" + remoteCommit.substring(0, Math.min(7, remoteCommit.length())) + ")...");

            HttpURLConnection zipConn = (HttpURLConnection) new URL(OTA_ZIP_URL).openConnection();
            zipConn.setConnectTimeout(5000);
            zipConn.setReadTimeout(20000);
            zipConn.setInstanceFollowRedirects(true);
            if (zipConn.getResponseCode() != 200) {
                zipConn.disconnect();
                return;
            }

            String canonicalDest = wwwDir.getCanonicalPath() + File.separator;
            try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(zipConn.getInputStream()))) {
                ZipEntry entry;
                byte[] buf = new byte[8192];
                while ((entry = zis.getNextEntry()) != null) {
                    File outFile = new File(wwwDir, entry.getName());
                    if (!outFile.getCanonicalPath().startsWith(canonicalDest)) {
                        continue;
                    }
                    if (entry.isDirectory()) {
                        outFile.mkdirs();
                    } else {
                        File parent = outFile.getParentFile();
                        if (parent != null && !parent.exists()) parent.mkdirs();
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            int len;
                            while ((len = zis.read(buf)) > 0) {
                                fos.write(buf, 0, len);
                            }
                        }
                    }
                    zis.closeEntry();
                }
            }
            zipConn.disconnect();
            appendLog("OTA updated to " + remoteCommit);
        } catch (Exception e) {
            appendLog("OTA skipped (offline or unavailable): " + e.getMessage());
        }
    }

    private void downloadAndPromptApkUpdate(long remoteVersionCode) {
        new Thread(() -> {
            try {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Downloading new app update (v" + remoteVersionCode + ")...", Toast.LENGTH_SHORT).show());
                HttpURLConnection apkConn = (HttpURLConnection) new URL(OTA_APK_URL).openConnection();
                apkConn.setConnectTimeout(8000);
                apkConn.setReadTimeout(60000);
                apkConn.setInstanceFollowRedirects(true);
                if (apkConn.getResponseCode() != 200) {
                    apkConn.disconnect();
                    return;
                }
                File apkFile = new File(getCacheDir(), "update.apk");
                try (InputStream in = new BufferedInputStream(apkConn.getInputStream());
                     FileOutputStream out = new FileOutputStream(apkFile)) {
                    copyStream(in, out);
                }
                apkConn.disconnect();

                runOnUiThread(() -> launchApkInstaller(apkFile));
            } catch (Exception e) {
                appendLog("APK update download failed: " + e.getMessage());
            }
        }).start();
    }

    private void launchApkInstaller(File apkFile) {
        try {
            if (apkFile == null || !apkFile.exists()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                pendingApkInstall = apkFile;
                Toast.makeText(this, "Allow 'Install unknown apps' for Raseed Khata to finish update", Toast.LENGTH_LONG).show();
                Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                startActivity(permIntent);
                return;
            }
            Uri apkUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", apkFile);
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(installIntent);
        } catch (Exception e) {
            appendLog("APK install prompt error: " + e.getMessage());
        }
    }

    private void notifyBiometricResult(boolean ok, String message) {
        runOnUiThread(() -> {
            if (webView != null) {
                String js = "if(window.onAndroidBiometricResult){window.onAndroidBiometricResult("
                        + (ok ? "true" : "false") + "," + JSONObject.quote(message != null ? message : "") + ");}";
                webView.evaluateJavascript(js, null);
            }
        });
    }

    public class AndroidBridge {
        @JavascriptInterface
        public boolean canUseBiometric() {
            int res = BiometricManager.from(MainActivity.this).canAuthenticate(
                    BiometricManager.Authenticators.BIOMETRIC_STRONG
                            | BiometricManager.Authenticators.BIOMETRIC_WEAK
            );
            return res == BiometricManager.BIOMETRIC_SUCCESS;
        }

        @JavascriptInterface
        public int getBiometricFailCount() {
            return bioFailCount;
        }

        @JavascriptInterface
        public void resetBiometricFailCount() {
            bioFailCount = 0;
        }

        @JavascriptInterface
        public void promptBiometricUnlock() {
            runOnUiThread(() -> {
                if (bioFailCount >= MAX_BIO_FAILS) {
                    notifyBiometricResult(false, "Fingerprint disabled after 5 failed tries. Use PIN.");
                    return;
                }
                if (!canUseBiometric()) {
                    notifyBiometricResult(false, "Biometric not available");
                    return;
                }
                final BiometricPrompt[] promptHolder = new BiometricPrompt[1];
                BiometricPrompt prompt = new BiometricPrompt(
                        MainActivity.this,
                        ContextCompat.getMainExecutor(MainActivity.this),
                        new BiometricPrompt.AuthenticationCallback() {
                            @Override
                            public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                                bioFailCount = 0;
                                notifyBiometricResult(true, "");
                            }

                            @Override
                            public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                                notifyBiometricResult(false, errString.toString());
                            }

                            @Override
                            public void onAuthenticationFailed() {
                                bioFailCount++;
                                if (bioFailCount >= MAX_BIO_FAILS) {
                                    if (promptHolder[0] != null) {
                                        promptHolder[0].cancelAuthentication();
                                    }
                                    notifyBiometricResult(false, "Fingerprint disabled after 5 failed tries. Use PIN.");
                                }
                            }
                        }
                );
                promptHolder[0] = prompt;
                BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                        .setTitle("Unlock " + getString(R.string.app_name))
                        .setSubtitle("Use your fingerprint or cancel to enter PIN")
                        .setNegativeButtonText("Use PIN")
                        .build();
                prompt.authenticate(info);
            });
        }
        @JavascriptInterface
        public String getPairedPrinters() {
            JSONArray arr = new JSONArray();
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                        ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                    return "[]";
                }
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                if (adapter == null) return "[]";
                Set<BluetoothDevice> devices = adapter.getBondedDevices();
                if (devices != null) {
                    for (BluetoothDevice d : devices) {
                        JSONObject o = new JSONObject();
                        o.put("name", d.getName() != null ? d.getName() : "Bluetooth Printer");
                        o.put("mac", d.getAddress());
                        arr.put(o);
                    }
                }
            } catch (Exception e) {
                appendLog("BT list error: " + e.getMessage());
            }
            return arr.toString();
        }

        @JavascriptInterface
        public boolean printEscPos(String macAddress, String base64Commands) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                        ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                    return false;
                }
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                if (adapter == null || macAddress == null || macAddress.isEmpty()) return false;
                BluetoothDevice device = adapter.getRemoteDevice(macAddress);
                byte[] bytes = Base64.decode(base64Commands, Base64.DEFAULT);
                try (BluetoothSocket socket = device.createRfcommSocketToServiceRecord(SPP_UUID)) {
                    adapter.cancelDiscovery();
                    socket.connect();
                    OutputStream os = socket.getOutputStream();
                    os.write(bytes);
                    os.flush();
                    Thread.sleep(350);
                    return true;
                }
            } catch (Exception e) {
                appendLog("BT print error: " + e.getMessage());
                return false;
            }
        }

        @JavascriptInterface
        public void printWebView() {
            runOnUiThread(() -> printCurrentPage());
        }

        @JavascriptInterface
        public void ocrImage(String requestId, String base64DataUrl) {
            new Thread(() -> {
                String extracted = "";
                try {
                    String b64 = base64DataUrl;
                    int comma = b64.indexOf(',');
                    if (comma >= 0) b64 = b64.substring(comma + 1);
                    byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                    Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    if (bmp != null) {
                        extracted = runOcrOnBitmap(bmp);
                        bmp.recycle();
                    }
                } catch (Exception e) {
                    appendLog("OCR error: " + e.getMessage());
                }
                final String finalExtracted = extracted;
                runOnUiThread(() -> {
                    if (webView != null) {
                        String js = "if (typeof window.onRaseedOcrResult === 'function') {"
                                + "window.onRaseedOcrResult(" + JSONObject.quote(requestId) + "," + JSONObject.quote(finalExtracted) + ");"
                                + "}";
                        webView.evaluateJavascript(js, null);
                    }
                });
            }).start();
        }

        @JavascriptInterface
        public void exportSqliteBackup() {
            new Thread(() -> {
                checkpointDatabase();
                File dbFile = new File(getFilesDir(), "raseed_khata.db");
                if (!dbFile.exists()) {
                    notifyBackupResult(false, "Database file not found");
                    return;
                }
                String ts = new java.text.SimpleDateFormat("yyyyMMdd_HHmmss", java.util.Locale.US).format(new java.util.Date());
                String filename = "raseed_khata_backup_" + ts + ".db";
                try (InputStream in = new FileInputStream(dbFile)) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                        values.put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream");
                        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (uri == null) throw new IOException("MediaStore returned null URI");
                        try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                            if (out == null) throw new IOException("Failed to open output stream");
                            copyStream(in, out);
                        }
                    } else {
                        File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                        if (!dir.exists()) dir.mkdirs();
                        try (OutputStream out = new FileOutputStream(new File(dir, filename))) {
                            copyStream(in, out);
                        }
                    }
                    notifyBackupResult(true, "Backup saved to Downloads/" + filename);
                } catch (Exception e) {
                    notifyBackupResult(false, "Backup error: " + e.getMessage());
                }
            }).start();
        }

        @JavascriptInterface
        public void syncAutoBackup() {
            new Thread(MainActivity.this::syncExternalBackup).start();
        }

        @JavascriptInterface
        public boolean hasAutoBackupPermission() {
            return hasExternalBackupPermission();
        }

        @JavascriptInterface
        public void requestAutoBackupPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    try {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    } catch (Exception e) {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                        startActivity(intent);
                    }
                } else {
                    ActivityCompat.requestPermissions(MainActivity.this, new String[]{
                            Manifest.permission.READ_EXTERNAL_STORAGE,
                            Manifest.permission.WRITE_EXTERNAL_STORAGE
                    }, REQ_PERMISSIONS);
                }
            });
        }
    }

    private boolean hasExternalBackupPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private File getExternalBackupFile() {
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS), "RaseedKhata");
        return new File(dir, "raseed_khata_auto.db");
    }

    private void checkpointDatabase() {
        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(BASE_URL + "api.php?action=checkpoint_db").openConnection();
            conn.setConnectTimeout(1000);
            conn.setReadTimeout(2000);
            conn.getResponseCode();
            conn.disconnect();
        } catch (Exception ignored) {}
    }

    private void restoreExternalBackupIfNeeded(File dbFile) {
        try {
            SharedPreferences prefs = getSharedPreferences("raseed_khata_prefs", MODE_PRIVATE);
            if (dbFile.exists() && dbFile.length() > 0) {
                prefs.edit().putBoolean("needs_ext_restore_check", false).apply();
                return;
            }
            if (!hasExternalBackupPermission()) {
                prefs.edit().putBoolean("needs_ext_restore_check", true).apply();
                return;
            }
            prefs.edit().putBoolean("needs_ext_restore_check", false).apply();
            File extBackup = getExternalBackupFile();
            if (!extBackup.exists() || extBackup.length() < 100) return;
            try (InputStream in = new FileInputStream(extBackup);
                 OutputStream out = new FileOutputStream(dbFile)) {
                copyStream(in, out);
            }
            appendLog("Restored DB from " + extBackup.getAbsolutePath());
            runOnUiThread(() -> Toast.makeText(MainActivity.this, "Previous database restored automatically!", Toast.LENGTH_LONG).show());
        } catch (Exception e) {
            appendLog("Auto-restore error: " + e.getMessage());
        }
    }

    private synchronized void syncExternalBackup() {
        try {
            SharedPreferences prefs = getSharedPreferences("raseed_khata_prefs", MODE_PRIVATE);
            if (prefs.getBoolean("needs_ext_restore_check", false)) return;
            if (!hasExternalBackupPermission()) return;
            checkpointDatabase();
            File dbFile = new File(getFilesDir(), "raseed_khata.db");
            if (!dbFile.exists() || dbFile.length() < 100) return;
            File extFile = getExternalBackupFile();
            File dir = extFile.getParentFile();
            if (dir != null && !dir.exists()) dir.mkdirs();
            File tmpFile = new File(dir, "raseed_khata_auto.db.tmp");
            try (InputStream in = new FileInputStream(dbFile);
                 OutputStream out = new FileOutputStream(tmpFile)) {
                copyStream(in, out);
            }
            if (extFile.exists()) extFile.delete();
            tmpFile.renameTo(extFile);
        } catch (Exception e) {
            appendLog("Auto-backup sync error: " + e.getMessage());
        }
    }

    private void notifyBackupResult(boolean ok, String message) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
    }

    private void saveFileToDownloads(String fileUrl, String cookies, String filename, String mimetype) {
        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(fileUrl).openConnection();
            if (cookies != null && !cookies.isEmpty()) conn.setRequestProperty("Cookie", cookies);
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(30000);
            if (conn.getResponseCode() != 200) {
                conn.disconnect();
                return;
            }
            try (InputStream in = conn.getInputStream()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimetype != null ? mimetype : "application/octet-stream");
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                            copyStream(in, out);
                        }
                    }
                } else {
                    File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    if (!dir.exists()) dir.mkdirs();
                    try (OutputStream out = new FileOutputStream(new File(dir, filename))) {
                        copyStream(in, out);
                    }
                }
            }
            conn.disconnect();
            runOnUiThread(() -> Toast.makeText(this, "Saved to Downloads: " + filename, Toast.LENGTH_LONG).show());
        } catch (Exception e) {
            runOnUiThread(() -> Toast.makeText(this, "Download error: " + e.getMessage(), Toast.LENGTH_LONG).show());
        }
    }

    private void copyStream(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[8192];
        int len;
        while ((len = in.read(buf)) > 0) out.write(buf, 0, len);
    }

    private byte[] readAllBytes(InputStream is) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int len;
        while ((len = is.read(buf)) > 0) baos.write(buf, 0, len);
        return baos.toByteArray();
    }

    private void bootOfflineServer() {
        try {
            File wwwDir = new File(getFilesDir(), "www");
            File dbFile = new File(getFilesDir(), "raseed_khata.db");
            File tmpDir = getCacheDir();

            SharedPreferences prefs = getSharedPreferences("raseed_khata_prefs", MODE_PRIVATE);
            long currentVersion = 1;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    currentVersion = getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
                } else {
                    currentVersion = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
                }
            } catch (PackageManager.NameNotFoundException ignored) {}
            long extractedVersion = prefs.getLong("extracted_version", -1);

            if (!wwwDir.exists() || extractedVersion != currentVersion) {
                copyAssetFolder(getAssets(), "www", wwwDir);
                prefs.edit().putLong("extracted_version", currentVersion).apply();
            }

            checkAndApplyOtaUpdate(wwwDir);
            restoreExternalBackupIfNeeded(dbFile);
            setStatus("Loading Raseed Khata...");

            File phpBin = new File(getApplicationInfo().nativeLibraryDir, "libphp_cli.so");
            if (!phpBin.exists()) {
                showErrorScreen("PHP binary missing in APK!");
                return;
            }
            phpBin.setExecutable(true);

            ProcessBuilder pb = new ProcessBuilder(
                    phpBin.getAbsolutePath(),
                    "-d", "session.save_path=" + tmpDir.getAbsolutePath(),
                    "-d", "sys_temp_dir=" + tmpDir.getAbsolutePath(),
                    "-d", "upload_max_filesize=64M",
                    "-d", "post_max_size=64M",
                    "-d", "display_errors=1",
                    "-S", "127.0.0.1:" + PORT,
                    "-t", wwwDir.getAbsolutePath()
            );
            Map<String, String> env = pb.environment();
            env.put("APP_DB_DRIVER", "sqlite");
            env.put("APP_SQLITE_PATH", dbFile.getAbsolutePath());
            env.put("TMPDIR", tmpDir.getAbsolutePath());
            pb.redirectErrorStream(true);

            phpProcess = pb.start();

            new Thread(() -> {
                try (BufferedReader br = new BufferedReader(new InputStreamReader(phpProcess.getInputStream()))) {
                    String line;
                    while ((line = br.readLine()) != null) appendLog(line);
                } catch (IOException ignored) {}
            }).start();

            if (waitForPort("127.0.0.1", PORT, 10000)) {
                runOnUiThread(() -> {
                    loadingLayout.setVisibility(View.GONE);
                    webView.setVisibility(View.VISIBLE);
                    webView.loadUrl(BASE_URL);
                });
            } else {
                showErrorScreen("Failed to start local PHP server on port " + PORT);
            }
        } catch (Exception e) {
            showErrorScreen("Startup error: " + e.getMessage());
        }
    }

    private boolean waitForPort(String host, int port, int timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            try (Socket s = new Socket()) {
                s.connect(new InetSocketAddress(host, port), 200);
                return true;
            } catch (IOException ignored) {
                try { Thread.sleep(150); } catch (InterruptedException ie) { return false; }
            }
        }
        return false;
    }

    private void copyAssetFolder(AssetManager assets, String assetPath, File destDir) throws IOException {
        String[] list = assets.list(assetPath);
        if (list == null || list.length == 0) {
            copyAssetFile(assets, assetPath, destDir);
            return;
        }
        if (!destDir.exists() && !destDir.mkdirs()) {
            throw new IOException("Failed to create directory: " + destDir);
        }
        for (String name : list) {
            copyAssetFolder(assets, assetPath + "/" + name, new File(destDir, name));
        }
    }

    private void copyAssetFile(AssetManager assets, String assetPath, File destFile) throws IOException {
        File parent = destFile.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        try (InputStream in = assets.open(assetPath); OutputStream out = new FileOutputStream(destFile)) {
            byte[] buf = new byte[8192];
            int len;
            while ((len = in.read(buf)) > 0) out.write(buf, 0, len);
        }
    }

    public void printCurrentPage() {
        PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        if (printManager != null && webView != null) {
            PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter("RaseedKhata-Receipt");
            printManager.print("RaseedKhata-Receipt", adapter, new PrintAttributes.Builder().build());
        }
    }

    private void setupBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webView.getVisibility() == View.VISIBLE) {
                    webView.evaluateJavascript(
                            "(function(){ return (typeof window.handleAndroidBackPress === 'function') ? window.handleAndroidBackPress() : false; })();",
                            result -> {
                                if ("true".equals(result)) {
                                    return;
                                }
                                if (webView.canGoBack()) {
                                    webView.goBack();
                                } else {
                                    setEnabled(false);
                                    getOnBackPressedDispatcher().onBackPressed();
                                }
                            }
                    );
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pendingApkInstall != null && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls())) {
            File toInstall = pendingApkInstall;
            pendingApkInstall = null;
            launchApkInstaller(toInstall);
        }
        SharedPreferences prefs = getSharedPreferences("raseed_khata_prefs", MODE_PRIVATE);
        if (prefs.getBoolean("needs_ext_restore_check", false) && hasExternalBackupPermission()) {
            prefs.edit().putBoolean("needs_ext_restore_check", false).apply();
            new Thread(() -> {
                try {
                    File extBackup = getExternalBackupFile();
                    if (extBackup.exists() && extBackup.length() >= 100) {
                        checkpointDatabase();
                        File dbFile = new File(getFilesDir(), "raseed_khata.db");
                        new File(getFilesDir(), "raseed_khata.db-wal").delete();
                        new File(getFilesDir(), "raseed_khata.db-shm").delete();
                        try (InputStream in = new FileInputStream(extBackup);
                             OutputStream out = new FileOutputStream(dbFile)) {
                            copyStream(in, out);
                        }
                        runOnUiThread(() -> {
                            Toast.makeText(MainActivity.this, "Previous database restored automatically!", Toast.LENGTH_LONG).show();
                            if (webView != null) webView.reload();
                        });
                    }
                } catch (Exception e) {
                    appendLog("Delayed auto-restore error: " + e.getMessage());
                }
            }).start();
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        new Thread(this::syncExternalBackup).start();
    }

    @Override
    protected void onDestroy() {
        syncExternalBackup();
        if (phpProcess != null) {
            phpProcess.destroy();
            phpProcess = null;
        }
        super.onDestroy();
    }
}
