const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// 1. Generate PNG launcher icons & adaptive foreground from public/icon.svg
const rawSvg = fs.readFileSync('public/icon.svg', 'utf8');
const paddedSvg = rawSvg.replace('viewBox="0 0 512 512"', 'viewBox="-85 -85 682 682"');
fs.writeFileSync('/tmp/icon-fg.svg', paddedSvg, 'utf8');

const densities = [
  ['mdpi', 48, 108],
  ['hdpi', 72, 162],
  ['xhdpi', 96, 216],
  ['xxhdpi', 144, 324],
  ['xxxhdpi', 192, 432],
];

for (const [density, size, fgSize] of densities) {
  const dir = path.join('android', 'app', 'src', 'main', 'res', `mipmap-${density}`);
  if (fs.existsSync(dir)) {
    execSync(`rsvg-convert -w ${size} -h ${size} public/icon.svg -o "${path.join(dir, 'ic_launcher.png')}"`);
    execSync(`rsvg-convert -w ${size} -h ${size} public/icon.svg -o "${path.join(dir, 'ic_launcher_round.png')}"`);
    execSync(`rsvg-convert -w ${fgSize} -h ${fgSize} /tmp/icon-fg.svg -o "${path.join(dir, 'ic_launcher_foreground.png')}"`);
  }
}

// 2. Replace default adaptive icon resources cleanly (avoid duplicate XML errors)
for (const sub of ['drawable', 'drawable-v24']) {
  for (const fname of ['ic_launcher_background.xml', 'ic_launcher_foreground.xml']) {
    const existing = path.join('android', 'app', 'src', 'main', 'res', sub, fname);
    if (fs.existsSync(existing)) fs.unlinkSync(existing);
  }
}

const bgPath = path.join('android', 'app', 'src', 'main', 'res', 'values', 'ic_launcher_background.xml');
fs.mkdirSync(path.dirname(bgPath), { recursive: true });
fs.writeFileSync(
  bgPath,
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0f766e</color>\n</resources>\n',
  'utf8'
);

const anydpiDir = path.join('android', 'app', 'src', 'main', 'res', 'mipmap-anydpi-v26');
fs.mkdirSync(anydpiDir, { recursive: true });
const adaptiveXml = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
  '    <background android:drawable="@color/ic_launcher_background"/>',
  '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>',
  '</adaptive-icon>',
  '',
].join('\n');
fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf8');
fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf8');

// 3. Inject CAMERA, RECORD_AUDIO, and POST_NOTIFICATIONS permissions in AndroidManifest.xml
const manifestPath = path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
const neededPerms = [
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
  '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />',
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
].filter((p) => !manifest.includes(p));

if (neededPerms.length > 0) {
  manifest = manifest.replace('</manifest>', `    ${neededPerms.join('\n    ')}\n</manifest>`);
  fs.writeFileSync(manifestPath, manifest, 'utf8');
}

// 4. Request runtime CAMERA + RECORD_AUDIO permissions & wire Print/Download JS bridge in MainActivity
const mainActPath = path.join('android', 'app', 'src', 'main', 'java', 'in', 'expiryclock', 'app', 'MainActivity.java');
fs.mkdirSync(path.dirname(mainActPath), { recursive: true });
fs.writeFileSync(
  mainActPath,
  [
    'package in.expiryclock.app;',
    '',
    'import android.Manifest;',
    'import android.app.DownloadManager;',
    'import android.content.ContentValues;',
    'import android.content.Context;',
    'import android.content.pm.PackageManager;',
    'import android.media.MediaScannerConnection;',
    'import android.net.Uri;',
    'import android.os.Build;',
    'import android.os.Bundle;',
    'import android.os.Environment;',
    'import android.print.PrintAttributes;',
    'import android.print.PrintManager;',
    'import android.provider.MediaStore;',
    'import android.util.Base64;',
    'import android.webkit.DownloadListener;',
    'import android.webkit.JavascriptInterface;',
    'import android.webkit.URLUtil;',
    'import android.webkit.WebView;',
    'import android.widget.Toast;',
    'import com.getcapacitor.BridgeActivity;',
    'import java.io.File;',
    'import java.io.FileOutputStream;',
    'import java.io.OutputStream;',
    'import java.util.ArrayList;',
    'import java.util.List;',
    '',
    'public class MainActivity extends BridgeActivity {',
    '    @Override',
    '    public void onCreate(Bundle savedInstanceState) {',
    '        super.onCreate(savedInstanceState);',
    '        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {',
    '            List<String> req = new ArrayList<>();',
    '            if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {',
    '                req.add(Manifest.permission.CAMERA);',
    '            }',
    '            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {',
    '                req.add(Manifest.permission.RECORD_AUDIO);',
    '            }',
    '            if (!req.isEmpty()) {',
    '                requestPermissions(req.toArray(new String[0]), 1001);',
    '            }',
    '        }',
    '',
    '        WebView webView = getBridge() != null ? getBridge().getWebView() : null;',
    '        if (webView != null) {',
    '            webView.addJavascriptInterface(new ShelfGuardBridge(), "ShelfGuardAndroid");',
    '            webView.setDownloadListener(new DownloadListener() {',
    '                @Override',
    '                public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimeType, long contentLength) {',
    '                    if (url != null && url.startsWith("http")) {',
    '                        try {',
    '                            String fname = URLUtil.guessFileName(url, contentDisposition, mimeType);',
    '                            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));',
    '                            request.setMimeType(mimeType);',
    '                            request.addRequestHeader("User-Agent", userAgent);',
    '                            request.setTitle(fname);',
    '                            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);',
    '                            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fname);',
    '                            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);',
    '                            if (dm != null) dm.enqueue(request);',
    '                            Toast.makeText(MainActivity.this, "Downloading " + fname + "...", Toast.LENGTH_SHORT).show();',
    '                        } catch (Exception ignored) {}',
    '                    }',
    '                }',
    '            });',
    '        }',
    '    }',
    '',
    '    public class ShelfGuardBridge {',
    '        @JavascriptInterface',
    '        public boolean saveBase64File(final String filename, final String mimeType, final String base64Data) {',
    '            try {',
    '                String clean = base64Data;',
    '                int comma = clean.indexOf(",");',
    '                if (comma >= 0) clean = clean.substring(comma + 1);',
    '                byte[] data = Base64.decode(clean, Base64.DEFAULT);',
    '                String safeName = (filename == null || filename.trim().isEmpty()) ? ("expiryclock-" + System.currentTimeMillis()) : filename.replaceAll("[^a-zA-Z0-9._-]", "_");',
    '                String mime = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;',
    '',
    '                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {',
    '                    ContentValues values = new ContentValues();',
    '                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);',
    '                    values.put(MediaStore.Downloads.MIME_TYPE, mime);',
    '                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/ExpiryClock");',
    '                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);',
    '                    if (uri == null) return false;',
    '                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {',
    '                        if (out == null) return false;',
    '                        out.write(data);',
    '                    }',
    '                } else {',
    '                    File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);',
    '                    if (!dir.exists()) dir.mkdirs();',
    '                    File outFile = new File(dir, safeName);',
    '                    try (FileOutputStream fos = new FileOutputStream(outFile)) {',
    '                        fos.write(data);',
    '                    }',
    '                    MediaScannerConnection.scanFile(MainActivity.this, new String[]{outFile.getAbsolutePath()}, new String[]{mime}, null);',
    '                }',
    '',
    '                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Saved to Downloads: " + safeName, Toast.LENGTH_LONG).show());',
    '                return true;',
    '            } catch (Exception e) {',
    '                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Save failed: " + e.getMessage(), Toast.LENGTH_LONG).show());',
    '                return false;',
    '            }',
    '        }',
    '',
    '        @JavascriptInterface',
    '        public void printCurrentPage() {',
    '            runOnUiThread(() -> {',
    '                try {',
    '                    WebView wv = getBridge() != null ? getBridge().getWebView() : null;',
    '                    if (wv == null) return;',
    '                    PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);',
    '                    if (pm != null) {',
    '                        pm.print("ExpiryClock Sticker", wv.createPrintDocumentAdapter("ExpiryClock Sticker"), new PrintAttributes.Builder().build());',
    '                    }',
    '                } catch (Exception e) {',
    '                    Toast.makeText(MainActivity.this, "Print unavailable: " + e.getMessage(), Toast.LENGTH_SHORT).show();',
    '                }',
    '            });',
    '        }',
    '    }',
    '}',
    '',
  ].join('\n'),
  'utf8'
);

console.log('Android Capacitor configuration complete.');
