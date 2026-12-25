package io.github.notesvault;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * Files that a page hands out: they are fetched first, and then the user chooses where to keep them. No permission for
 * the device's storage is needed that way.
 */
final class Downloads {
    static final int REQUEST = 3;
    private static final int PIECE = 768 * 1024; // a multiple of 3, so that the pieces fit together in Base64
    private static final int POLL_MS = 100;
    private static final int PATIENCE_MS = 60_000;

    private final Activity activity;
    private final ExecutorService background;
    private final Handler ui = new Handler(Looper.getMainLooper());
    /** Fetched, and waiting for its place */
    private File file;

    Downloads(Activity activity, ExecutorService background, Bundle state) {
        this.activity = activity;
        this.background = background;
        String waiting = state == null ? null : state.getString("download");
        if (waiting != null) file = new File(waiting);
    }

    void save(Bundle state) {
        if (file != null) state.putString("download", file.getPath());
    }

    /** From the server, with the user's session. */
    void fromServer(String url, String disposition, String type) {
        toast(R.string.download_wait);
        String cookies = CookieManager.getInstance().getCookie(url);
        background.execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(PATIENCE_MS);
                connection.setReadTimeout(PATIENCE_MS);
                connection.setInstanceFollowRedirects(false);
                if (cookies != null) connection.setRequestProperty("Cookie", cookies);
                if (connection.getResponseCode() != 200) throw new IOException("HTTP " + connection.getResponseCode());
                File target = target();
                try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(target)) {
                    copy(in, out);
                }
                String kind = type != null ? type : connection.getContentType();
                String said = disposition != null ? disposition : connection.getHeaderField("Content-Disposition");
                ui.post(() -> choose(target, nameOf(url, said, kind)));
            } catch (IOException e) {
                ui.post(() -> toast(R.string.download_failed));
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    /** The name of a file at an address of the server: there it is a part of the query. */
    private static String nameOf(String url, String disposition, String type) {
        String path = Uri.parse(url).getQueryParameter("path");
        if (disposition == null && path != null) return path.substring(path.lastIndexOf('/') + 1);
        return URLUtil.guessFileName(url, disposition, type);
    }

    /**
     * Made in the page itself, like an exported PDF. The page is asked for it piece by piece: an object that it could
     * call would be open to every web page shown inside a note, too.
     */
    void fromPage(WebView web, String url, String type) {
        toast(R.string.download_wait);
        String read = "(function(){var d=window.__notesVaultBlob={state:0,parts:[]};"
                + "fetch(" + JSONObject.quote(url) + ").then(function(r){return r.blob()}).then(async function(b){"
                + "for(var i=0;i<b.size;i+=" + PIECE + "){d.parts.push(await new Promise(function(ok,no){var r=new FileReader();"
                + "r.onload=function(){ok(r.result.slice(r.result.indexOf(',')+1))};r.onerror=no;r.readAsDataURL(b.slice(i,i+" + PIECE + "))}))}"
                + "d.state=1}).catch(function(){d.state=2});return window.notesVaultFileName||''})()";
        web.evaluateJavascript(read, name -> {
            String given = text(name);
            String extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
            wait(web, given.isEmpty() ? "download" + (extension == null ? "" : "." + extension) : given, System.currentTimeMillis());
        });
    }

    private void wait(WebView web, String name, long since) {
        web.evaluateJavascript("(function(d){return d?d.state==1?d.parts.length:d.state==2?-1:-2:-1})(window.__notesVaultBlob)", answer -> {
            int parts = Integer.parseInt(answer);
            if (parts >= 0) {
                File target = target();
                pull(web, name, target, 0, parts);
            } else if (parts == -2 && System.currentTimeMillis() - since < PATIENCE_MS) {
                ui.postDelayed(() -> wait(web, name, since), POLL_MS);
            } else {
                toast(R.string.download_failed);
            }
        });
    }

    private void pull(WebView web, String name, File target, int at, int parts) {
        if (at == parts) {
            web.evaluateJavascript("delete window.__notesVaultBlob;0", null);
            // After the last piece is written.
            background.execute(() -> ui.post(() -> choose(target, name)));
            return;
        }
        web.evaluateJavascript("window.__notesVaultBlob.parts[" + at + "]", piece -> {
            background.execute(() -> {
                try (OutputStream out = new FileOutputStream(target, true)) {
                    out.write(Base64.decode(text(piece), Base64.DEFAULT));
                    ui.post(() -> pull(web, name, target, at + 1, parts));
                } catch (IOException | IllegalArgumentException e) {
                    ui.post(() -> toast(R.string.download_failed));
                }
            });
        });
    }

    private void choose(File ready, String name) {
        if (activity.isDestroyed()) return;
        if (file != null && !file.equals(ready)) delete(file);
        file = ready;
        if (!ready.exists()) {
            toast(R.string.download_failed);
            return;
        }
        int dot = name.lastIndexOf('.');
        String type = dot < 0 ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(java.util.Locale.ROOT));
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type == null ? "application/octet-stream" : type)
                .putExtra(Intent.EXTRA_TITLE, name);
        try {
            activity.startActivityForResult(intent, REQUEST);
        } catch (android.content.ActivityNotFoundException e) {
            toast(R.string.no_app);
        }
    }

    void chosen(Uri place) {
        File ready = file;
        file = null;
        if (ready == null) return;
        if (place == null) {
            delete(ready);
            return;
        }
        background.execute(() -> {
            int message = R.string.download_done;
            try (InputStream in = new FileInputStream(ready); OutputStream out = activity.getContentResolver().openOutputStream(place)) {
                if (out == null) throw new IOException("No place");
                copy(in, out);
            } catch (IOException | SecurityException e) {
                message = R.string.download_failed;
            }
            delete(ready);
            int said = message;
            ui.post(() -> toast(said));
        });
    }

    private File target() {
        File folder = new File(activity.getCacheDir(), "downloads");
        folder.mkdirs();
        File target = new File(folder, Long.toString(System.nanoTime()));
        try {
            target.createNewFile();
        } catch (IOException e) {
            // Said when it is written to.
        }
        return target;
    }

    private static void delete(File file) {
        if (!file.delete()) file.deleteOnExit();
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[65536];
        for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
    }

    /** The text in an answer of a page, which comes as JSON. */
    static String text(String json) {
        try {
            Object value = new JSONTokener(json).nextValue();
            return value instanceof String ? (String) value : "";
        } catch (JSONException e) {
            return "";
        }
    }

    private void toast(int message) {
        Toast.makeText(activity, message, Toast.LENGTH_SHORT).show();
    }
}
