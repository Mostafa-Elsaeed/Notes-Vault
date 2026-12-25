package io.github.notesvault;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.net.InetAddress;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

public class ServerClientTest {
    private final Map<String, MockResponse> answers = new HashMap<>();
    private MockWebServer server;
    private String address;
    private String received;

    @Before
    public void start() throws Exception {
        server = serve(request -> {
            received = request.getBody().readUtf8();
            return answers.getOrDefault(request.getRequestUrl().encodedPath(), new MockResponse().setResponseCode(404));
        });
        address = "127.0.0.1:" + server.getPort();
    }

    private static MockWebServer serve(Function<RecordedRequest, MockResponse> answer) throws Exception {
        MockWebServer started = new MockWebServer();
        started.setDispatcher(new Dispatcher() {
            @Override
            public MockResponse dispatch(RecordedRequest request) {
                // The start of an encrypted connection is no request.
                return request.getRequestUrl() == null ? new MockResponse().setResponseCode(400) : answer.apply(request);
            }
        });
        started.start(InetAddress.getByName("127.0.0.1"), 0);
        return started;
    }

    @After
    public void stop() throws Exception {
        server.shutdown();
    }

    private void answer(String path, int status, String body, String... headers) {
        MockResponse response = new MockResponse().setResponseCode(status).setBody(body);
        for (int i = 0; i < headers.length; i += 2) response.addHeader(headers[i], headers[i + 1]);
        answers.put(path, response);
    }

    private static void assertProblem(ServerClient.Kind kind, String detail, Call call) throws Exception {
        try {
            call.run();
            fail("No problem, but expected " + kind);
        } catch (ServerClient.Problem e) {
            assertEquals(kind, e.kind);
            if (detail != null) assertEquals(detail, e.getMessage());
        }
    }

    private interface Call {
        void run() throws Exception;
    }

    @Test
    public void understandsWhatPeopleType() throws Exception {
        assertEquals(Arrays.asList("https://notes.example.com", "http://notes.example.com"), ServerClient.candidates(" Notes.Example.com/ "));
        assertEquals(Arrays.asList("https://192.168.1.20:3000", "http://192.168.1.20:3000"), ServerClient.candidates("192.168.1.20:3000"));
        assertEquals(List.of("https://a.example"), ServerClient.candidates("HTTPS://a.example:443/login?x=1#y"));
        assertEquals(List.of("http://[::1]:3000"), ServerClient.candidates("http://[::1]:3000"));
        assertEquals(List.of("https://xn--mgbh0fb.example"), ServerClient.candidates("https://مثال.example"));
        for (String bad : new String[] {"", "a b", "ftp://a", "https://", "user@host", "a:99999", "javascript:alert(1)", "http://a_b!c"}) {
            assertProblem(ServerClient.Kind.ADDRESS, null, () -> ServerClient.candidates(bad));
        }
    }

    @Test
    public void comparesOrigins() {
        assertEquals("https://a.example", ServerClient.originOf("https://A.example:443/x?y"));
        for (String other : new String[] {"about:blank", "file:///a", "intent://a", "https:a", "not a url"}) assertEquals(null, ServerClient.originOf(other));
        assertFalse("https://a.example".equals(ServerClient.originOf("https://a.example.evil.test/")));
        assertFalse("https://a.example".equals(ServerClient.originOf("https://a.example@evil.test/")));
    }

    @Test
    public void findsTheServerWithoutEncryptionWhenThereIsNone() throws Exception {
        answer("/api/auth/options", 200, "{\"allowRegistration\":true,\"needsSetup\":false}");
        ServerClient.Server found = ServerClient.find(address);
        assertEquals("http://" + address, found.origin);
        assertFalse(found.isEncrypted());
        assertFalse(found.needsSetup);
    }

    @Test
    public void followsARedirectToTheRealAddress() throws Exception {
        String url = "http://" + address;
        answer("/api/auth/options", 200, "{\"allowRegistration\":true,\"needsSetup\":true}");
        try (MockWebServer other = serve(r -> new MockResponse().setResponseCode(301).setHeader("Location", url + r.getPath()))) {
            ServerClient.Server found = ServerClient.find("http://127.0.0.1:" + other.getPort());
            assertEquals(url, found.origin);
            assertTrue(found.needsSetup);
        }
    }

    @Test
    public void saysWhatIsWrongWithTheServer() throws Exception {
        answer("/api/auth/options", 200, "<html>a router</html>");
        assertProblem(ServerClient.Kind.NOT_NOTES_VAULT, null, () -> ServerClient.find(address));
        stop();
        assertProblem(ServerClient.Kind.UNREACHABLE, null, () -> ServerClient.find(address));
    }

    @Test
    public void signsIn() throws Exception {
        answer("/api/auth/login", 200, "", "Set-Cookie", "notesvault.auth=abc; path=/; httponly", "Set-Cookie", "other=1");
        List<String> cookies = ServerClient.signIn("http://" + address, "a@example.test", "p\"\\ä");
        assertEquals(2, cookies.size());
        assertTrue(cookies.contains("notesvault.auth=abc; path=/; httponly"));
        assertEquals("p\"\\ä", new JSONObject(received).getString("password"));
    }

    @Test
    public void saysWhySigningInFails() throws Exception {
        String origin = "http://" + address;
        answer("/api/auth/login", 401, "{\"status\":401,\"detail\":\"Failed\"}");
        assertProblem(ServerClient.Kind.CREDENTIALS, null, () -> ServerClient.signIn(origin, "a", "b"));
        answer("/api/auth/login", 401, "{\"detail\":\"LockedOut\"}");
        assertProblem(ServerClient.Kind.LOCKED, null, () -> ServerClient.signIn(origin, "a", "b"));
        answer("/api/auth/login", 502, "Bad gateway");
        assertProblem(ServerClient.Kind.SERVER, "HTTP 502", () -> ServerClient.signIn(origin, "a", "b"));
        answer("/api/auth/register", 400, "{\"title\":\"x\",\"errors\":{\"PasswordTooShort\":[\"Too short.\"]}}");
        assertProblem(ServerClient.Kind.SERVER, "Too short.", () -> ServerClient.register(origin, "a", "b"));
    }
}
