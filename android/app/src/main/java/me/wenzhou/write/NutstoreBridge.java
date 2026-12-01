package me.wenzhou.write;

import android.net.Uri;
import android.util.Base64;
import okhttp3.Credentials;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONObject;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;

/** A deliberately small WebDAV client for Nutstore. It never exposes the app password to the page. */
final class NutstoreBridge {
    private static final String ROOT = "https://dav.jianguoyun.com/dav/";
    private static final MediaType JSON = MediaType.get("application/json; charset=utf-8");
    private static final MediaType XML = MediaType.get("application/xml; charset=utf-8");
    private static final int MAX_BODY = 32 * 1024 * 1024;
    private final CredentialStore store;
    private final OkHttpClient client = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .followRedirects(false)
        .build();

    NutstoreBridge(MainActivity activity) { store = new CredentialStore(activity, "nutstore"); }

    private JSONObject credential() throws Exception {
        String raw = store.read();
        if (raw.isEmpty()) return null;
        JSONObject value = new JSONObject(raw);
        String email = value.optString("email"), password = value.optString("password");
        if (email.isEmpty() || password.isEmpty()) return null;
        return value;
    }

    synchronized JSONObject status() {
        JSONObject value = new JSONObject();
        try {
            JSONObject saved = credential();
            value.put("configured", saved != null);
            if (saved != null) value.put("email", saved.getString("email"));
        } catch (Exception error) {
            try { value.put("configured", false).put("email", ""); } catch (Exception ignored) { }
        }
        return value;
    }

    synchronized JSONObject login(JSONObject data) throws Exception {
        String email = data.optString("email", "").trim(), password = data.optString("password", "").trim();
        if (email.isEmpty() || email.length() > 254 || !email.matches("[^\\s@]+@[^\\s@]+")) throw new IOException("请输入坚果云账号邮箱。");
        if (password.isEmpty() || password.length() > 512 || password.matches("(?s).*\\s.*")) throw new IOException("请输入坚果云生成的应用密码，不是登录密码。");
        JSONObject previous = null;
        try { previous = credential(); } catch (Exception ignored) { }
        JSONObject candidate = new JSONObject().put("email", email).put("password", password);
        // Validate before replacing a previously working credential.
        JSONObject response = request(candidate, "PROPFIND", "", "0", null, null);
        int status = response.getInt("status");
        if (status == 401 || status == 403) throw new IOException("坚果云账号或应用密码不正确。请在坚果云网页端的“账户信息 → 安全选项”生成应用密码。");
        if (status != 207 && status != 200) throw new IOException("坚果云连接失败（HTTP " + status + "），请检查网络后重试。");
        store.write(candidate.toString());
        return status();
    }

    synchronized JSONObject logout() throws Exception { store.clear(); return status(); }

    synchronized JSONObject request(JSONObject data) throws Exception {
        JSONObject saved = credential();
        if (saved == null) throw new IOException("请先连接坚果云账号。");
        String method = data.optString("method", "GET").toUpperCase(java.util.Locale.ROOT);
        if (!Arrays.asList("GET", "HEAD", "PUT", "DELETE", "MKCOL", "PROPFIND").contains(method)) throw new IOException("不支持的同步请求。");
        String path = data.optString("path", "");
        String ifMatch = data.optString("ifMatch", ""), ifNone = data.optString("ifNoneMatch", "");
        String body = data.optString("body", "");
        byte[] bytes = body.isEmpty() ? null : Base64.decode(body, Base64.DEFAULT);
        if (bytes != null && bytes.length > MAX_BODY) throw new IOException("同步数据超过 32 MB。");
        return request(saved, method, path, "1", bytes, new String[]{
            ifMatch.isEmpty() ? null : "If-Match", ifMatch,
            ifNone.isEmpty() ? null : "If-None-Match", ifNone
        });
    }

    private JSONObject request(JSONObject saved, String method, String path, String depth, byte[] body, String[] conditional) throws Exception {
        String email = saved.getString("email"), password = saved.getString("password");
        String url = ROOT + encodePath(path);
        Request.Builder builder = new Request.Builder().url(url)
            .header("Authorization", Credentials.basic(email, password, StandardCharsets.UTF_8))
            .header("Depth", depth)
            .header("User-Agent", "Vela-Android-Nutstore/1.0");
        if (conditional != null) for (int i = 0; i + 1 < conditional.length; i += 2) if (conditional[i] != null && conditional[i + 1] != null && !conditional[i + 1].isEmpty()) builder.header(conditional[i], conditional[i + 1]);
        RequestBody requestBody = null;
        if (method.equals("PROPFIND")) requestBody = RequestBody.create("<?xml version=\"1.0\"?><d:propfind xmlns:d=\"DAV:\"><d:prop><d:resourcetype/></d:prop></d:propfind>", XML);
        else if (body != null) requestBody = RequestBody.create(body, JSON);
        builder.method(method, requestBody);
        try (Response response = client.newCall(builder.build()).execute()) {
            byte[] bytes = new byte[0];
            ResponseBody responseBody = response.body();
            if (responseBody != null) {
                long length = responseBody.contentLength();
                if (length > MAX_BODY) throw new IOException("同步响应超过 32 MB。");
                bytes = responseBody.bytes();
                if (bytes.length > MAX_BODY) throw new IOException("同步响应超过 32 MB。");
            }
            return new JSONObject().put("status", response.code())
                .put("etag", response.header("ETag", ""))
                .put("lastModified", response.header("Last-Modified", ""))
                .put("contentType", response.header("Content-Type", ""))
                .put("body", Base64.encodeToString(bytes, Base64.NO_WRAP));
        } catch (IOException network) {
            throw new IOException("无法连接坚果云，请检查手机网络后重试。", network);
        }
    }

    private static String encodePath(String value) throws IOException {
        if (value == null) value = "";
        if (value.isEmpty()) return "";
        if (value.length() > 2048 || value.startsWith("/") || value.matches("(?s).*[\\\\\u0000-\u001f].*") || value.contains("..")) throw new IOException("同步路径无效。");
        if (!value.equals("vela-sync") && !value.startsWith("vela-sync/")) throw new IOException("同步路径无效。");
        StringBuilder encoded = new StringBuilder();
        for (String part : value.split("/", -1)) {
            if (part.isEmpty()) { if (encoded.length() == 0 || encoded.charAt(encoded.length() - 1) != '/') encoded.append('/'); continue; }
            if (!part.matches("[A-Za-z0-9._~-]+")) throw new IOException("同步路径无效。");
            if (encoded.length() > 0 && encoded.charAt(encoded.length() - 1) != '/') encoded.append('/');
            encoded.append(Uri.encode(part));
        }
        return encoded.toString();
    }
}
