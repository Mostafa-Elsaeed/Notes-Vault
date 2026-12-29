package io.github.notesvault;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.IDN;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.cert.CertificateException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.SSLPeerUnverifiedException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Finds a Quanta server and signs in to it. Everything here waits for the network. */
final class ServerClient {
    enum Kind { ADDRESS, UNREACHABLE, CERTIFICATE, NOT_NOTES_VAULT, CREDENTIALS, LOCKED, NOT_ALLOWED, SERVER }

    static final class Problem extends Exception {
        final Kind kind;

        Problem(Kind kind, String detail) {
            super(detail);
            this.kind = kind;
        }
    }

    static final class Server {
        /** Like https://notes.example.com, without a slash at the end */
        final String origin;
        final boolean needsSetup;

        Server(String origin, boolean needsSetup) {
            this.origin = origin;
            this.needsSetup = needsSetup;
        }

        boolean isEncrypted() {
            return origin.startsWith("https:");
        }
    }

    static final class Fetched {
        final JSONArray list;
        /** The session, when the server has renewed it */
        final List<String> cookies;

        Fetched(JSONArray list, List<String> cookies) {
            this.list = list;
            this.cookies = cookies;
        }
    }

    private static final class Answer {
        int status;
        String body = "";
        String location;
        final List<String> cookies = new ArrayList<>();
    }

    private static final int CONNECT_MS = 8_000;
    private static final int READ_MS = 20_000;
    private static final int MAX_BODY = 2_000_000;
    private static final Pattern ADDRESS =
            Pattern.compile("^(?:(https?)://)?(\\[[0-9a-f:.]+]|[^\\s/?#:@\\[\\]]+)(?::(\\d{1,5}))?(?:[/?#].*)?$", Pattern.CASE_INSENSITIVE);

    private ServerClient() {}

    /** What a typed address can mean: without http:// or https:// in front, the encrypted one is tried first. */
    static List<String> candidates(String typed) throws Problem {
        Matcher m = ADDRESS.matcher(typed.trim());
        if (!m.matches()) throw new Problem(Kind.ADDRESS, typed);
        String host = m.group(2);
        if (!host.startsWith("[")) {
            try {
                host = IDN.toASCII(host, IDN.USE_STD3_ASCII_RULES);
            } catch (IllegalArgumentException e) {
                throw new Problem(Kind.ADDRESS, typed);
            }
        }
        int port = m.group(3) == null ? -1 : Integer.parseInt(m.group(3));
        if (port == 0 || port > 65535) throw new Problem(Kind.ADDRESS, typed);
        List<String> all = new ArrayList<>();
        for (String scheme : m.group(1) == null ? new String[] {"https", "http"} : new String[] {m.group(1)}) {
            all.add(origin(scheme, host, port));
        }
        return all;
    }

    private static String origin(String scheme, String host, int port) {
        String s = scheme.toLowerCase(Locale.ROOT);
        boolean usual = port == -1 || port == (s.equals("https") ? 443 : 80);
        return s + "://" + host.toLowerCase(Locale.ROOT) + (usual ? "" : ":" + port);
    }

    /** The origin of an address, or null when it is not one of the web. */
    static String originOf(String address) {
        try {
            URI uri = new URI(address);
            String scheme = uri.getScheme();
            if (uri.getHost() == null || !("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))) return null;
            return origin(scheme, uri.getHost(), uri.getPort());
        } catch (Exception e) {
            return null;
        }
    }

    static Server find(String typed) throws Problem {
        Problem first = null;
        for (String origin : candidates(typed)) {
            try {
                return ask(origin);
            } catch (Problem e) {
                // A bad certificate is no reason to go on without encryption.
                if (e.kind == Kind.CERTIFICATE) throw e;
                if (first == null || first.kind == Kind.UNREACHABLE) first = e;
            }
        }
        throw first;
    }

    private static Server ask(String origin) throws Problem {
        String path = "/api/auth/options";
        String url = origin + path;
        for (int i = 0; i < 5; i++) {
            Answer answer = send("GET", url, null, null);
            if (answer.status >= 300 && answer.status < 400 && answer.location != null) {
                String next;
                try {
                    next = new URL(new URL(url), answer.location).toString();
                } catch (IOException e) {
                    break;
                }
                // A server that has moved from https to http would send the password in the open.
                if (originOf(next) == null || (url.startsWith("https:") && !next.startsWith("https:"))) break;
                url = next;
                continue;
            }
            if (answer.status >= 500) throw new Problem(Kind.SERVER, "HTTP " + answer.status);
            try {
                JSONObject options = new JSONObject(answer.body);
                if (answer.status == 200 && options.has("needsSetup") && options.has("allowRegistration")) {
                    return new Server(originOf(url), options.getBoolean("needsSetup"));
                }
            } catch (JSONException e) {
                break;
            }
            break;
        }
        throw new Problem(Kind.NOT_NOTES_VAULT, origin);
    }

    /** @return the cookies that keep the user signed in, as the server wrote them */
    static List<String> signIn(String origin, String email, String password) throws Problem {
        Answer answer = send("POST", origin + "/api/auth/login?useCookies=true", credentials(email, password), null);
        if (answer.status == 200 && !answer.cookies.isEmpty()) return answer.cookies;
        if (answer.status == 429) throw new Problem(Kind.LOCKED, "");
        if (answer.status == 401) {
            String detail = detail(answer);
            if (detail.equals("LockedOut")) throw new Problem(Kind.LOCKED, "");
            throw new Problem(detail.equals("NotAllowed") ? Kind.NOT_ALLOWED : Kind.CREDENTIALS, detail);
        }
        throw new Problem(Kind.SERVER, detail(answer));
    }

    static void register(String origin, String email, String password) throws Problem {
        Answer answer = send("POST", origin + "/api/auth/register", credentials(email, password), null);
        if (answer.status != 200) throw new Problem(Kind.SERVER, detail(answer));
    }

    /** What to remind of, for the account that the cookie belongs to. */
    static Fetched reminders(String origin, String cookie) throws Problem {
        Answer answer = send("GET", origin + "/api/reminders", null, cookie);
        if (answer.status == 401) throw new Problem(Kind.CREDENTIALS, "");
        if (answer.status == 403) throw new Problem(Kind.NOT_ALLOWED, "");
        if (answer.status != 200) throw new Problem(Kind.SERVER, "HTTP " + answer.status);
        try {
            return new Fetched(new JSONArray(answer.body), answer.cookies);
        } catch (JSONException e) {
            throw new Problem(Kind.NOT_NOTES_VAULT, origin);
        }
    }

    private static String credentials(String email, String password) {
        try {
            return new JSONObject().put("email", email).put("password", password).toString();
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    /** What the server says about a problem, in its own words. */
    private static String detail(Answer answer) {
        try {
            JSONObject body = new JSONObject(answer.body);
            JSONObject errors = body.optJSONObject("errors");
            if (errors != null && errors.length() > 0) {
                StringBuilder all = new StringBuilder();
                for (java.util.Iterator<String> names = errors.keys(); names.hasNext(); ) {
                    JSONArray messages = errors.optJSONArray(names.next());
                    for (int i = 0; messages != null && i < messages.length(); i++) all.append(all.length() > 0 ? " " : "").append(messages.optString(i));
                }
                if (all.length() > 0) return all.toString();
            }
            String text = body.optString("detail", body.optString("title", ""));
            if (!text.isEmpty()) return text;
        } catch (JSONException e) {
            // Not from Quanta, but from something in front of it.
        }
        return "HTTP " + answer.status;
    }

    private static Answer send(String method, String url, String body, String cookie) throws Problem {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(CONNECT_MS);
            connection.setReadTimeout(READ_MS);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Accept", "application/json");
            if (cookie != null) connection.setRequestProperty("Cookie", cookie);
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(bytes);
                }
            }
            Answer answer = new Answer();
            answer.status = connection.getResponseCode();
            answer.location = connection.getHeaderField("Location");
            for (Map.Entry<String, List<String>> header : connection.getHeaderFields().entrySet()) {
                if ("Set-Cookie".equalsIgnoreCase(header.getKey())) answer.cookies.addAll(header.getValue());
            }
            try (InputStream in = answer.status >= 400 ? connection.getErrorStream() : connection.getInputStream()) {
                if (in != null) answer.body = read(in);
            }
            return answer;
        } catch (IOException | SecurityException e) {
            throw new Problem(isCertificate(e) ? Kind.CERTIFICATE : Kind.UNREACHABLE, String.valueOf(e.getMessage()));
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static boolean isCertificate(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof CertificateException || t instanceof SSLPeerUnverifiedException) return true;
        }
        return false;
    }

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int n; out.size() < MAX_BODY && (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
