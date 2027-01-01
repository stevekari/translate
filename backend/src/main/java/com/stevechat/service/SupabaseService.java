package com.stevechat.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;

@Service
public class SupabaseService {

    private static final Logger log = LoggerFactory.getLogger(SupabaseService.class);

    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final Map<String, String> envFallbackMap = new HashMap<>();

    @Value("${supabase.url:}")
    private String supabaseUrlProp;

    @Value("${supabase.publishable-key:}")
    private String publishableKeyProp;

    @Value("${supabase.secret-key:}")
    private String secretKeyProp;

    @Value("${supabase.jwks-url:}")
    private String jwksUrlProp;

    @Value("${supabase.storage.bucket:media}")
    private String storageBucketProp;

    @Value("${supabase.storage.news-bucket:news-images}")
    private String newsStorageBucketProp;

    private final java.util.Set<String> verifiedBuckets = java.util.concurrent.ConcurrentHashMap.newKeySet();

    public SupabaseService(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
        loadLocalEnvFile();
    }

    private void loadLocalEnvFile() {
        String[] candidatePaths = {
                "translate/backend/.env",
                "backend/.env",
                ".env",
                "../backend/.env"
        };
        for (String path : candidatePaths) {
            File file = new File(path);
            if (file.exists() && file.isFile()) {
                try (BufferedReader br = new BufferedReader(new FileReader(file, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) {
                        line = line.trim();
                        if (line.isEmpty() || line.startsWith("#")) continue;
                        int idx = line.indexOf('=');
                        if (idx > 0) {
                            String k = line.substring(0, idx).trim();
                            String v = line.substring(idx + 1).trim();
                            if ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("'") && v.endsWith("'"))) {
                                v = v.substring(1, v.length() - 1);
                            }
                            envFallbackMap.put(k, v);
                        }
                    }
                    break;
                } catch (Exception e) {
                    log.debug("Could not read env file {}: {}", path, e.getMessage());
                }
            }
        }
    }

    private String resolveConfig(String envKey, String propValue) {
        if (propValue != null && !propValue.isBlank()) {
            return propValue.trim();
        }
        String val = System.getenv(envKey);
        if (val != null && !val.isBlank()) {
            return val.trim();
        }
        val = System.getProperty(envKey);
        if (val != null && !val.isBlank()) {
            return val.trim();
        }
        String fileVal = envFallbackMap.get(envKey);
        if (fileVal != null && !fileVal.isBlank()) {
            return fileVal.trim();
        }
        return "";
    }

    public String getSupabaseUrl() {
        String url = resolveConfig("SUPABASE_URL", supabaseUrlProp);
        while (url.endsWith("/")) {
            url = url.substring(0, url.length() - 1);
        }
        return url;
    }

    public String getPublishableKey() {
        return resolveConfig("SUPABASE_PUBLISHABLE_KEY", publishableKeyProp);
    }

    public String getSecretKey() {
        return resolveConfig("SUPABASE_SECRET_KEY", secretKeyProp);
    }

    public String getJwksUrl() {
        String explicit = resolveConfig("SUPABASE_JWKS_URL", jwksUrlProp);
        if (!explicit.isBlank()) {
            return explicit;
        }
        String url = getSupabaseUrl();
        return url.isBlank() ? "" : url + "/auth/v1/.well-known/jwks.json";
    }

    public String getStorageBucket() {
        String bucket = resolveConfig("SUPABASE_STORAGE_BUCKET", storageBucketProp);
        return bucket.isBlank() ? "media" : bucket;
    }

    public String getNewsStorageBucket() {
        String bucket = resolveConfig("SUPABASE_NEWS_BUCKET", newsStorageBucketProp);
        return bucket.isBlank() ? "news-images" : bucket;
    }

    public boolean isConfigured() {
        return !getSupabaseUrl().isBlank() && (!getSecretKey().isBlank() || !getPublishableKey().isBlank());
    }

    public boolean isStorageEnabled() {
        return !getSupabaseUrl().isBlank() && !getSecretKey().isBlank();
    }

    public Map<String, Object> getPublicStatus() {
        Map<String, Object> status = new HashMap<>();
        status.put("configured", isConfigured());
        status.put("storageEnabled", isStorageEnabled());
        status.put("url", getSupabaseUrl());
        status.put("bucket", getStorageBucket());
        status.put("newsBucket", getNewsStorageBucket());
        status.put("hasJwksUrl", !getJwksUrl().isBlank());
        return status;
    }

    public String uploadMedia(byte[] bytes, String objectPath, String contentType) {
        return uploadMediaToBucket(getStorageBucket(), bytes, objectPath, contentType);
    }

    public String uploadNewsImage(byte[] bytes, String objectPath, String contentType) {
        return uploadMediaToBucket(getNewsStorageBucket(), bytes, objectPath, contentType);
    }

    public String uploadMediaToBucket(String targetBucket, byte[] bytes, String objectPath, String contentType) {
        if (!isStorageEnabled() || bytes == null || bytes.length == 0 || objectPath == null || objectPath.isBlank()) {
            return null;
        }

        String baseUrl = getSupabaseUrl();
        String secretKey = getSecretKey();
        String bucket = (targetBucket == null || targetBucket.isBlank()) ? getStorageBucket() : targetBucket.trim();

        try {
            ensurePublicBucket(baseUrl, secretKey, bucket);

            String normalizedPath = objectPath.startsWith("/") ? objectPath.substring(1) : objectPath;
            String encodedPath = encodeStoragePath(normalizedPath);
            String uploadEndpoint = baseUrl + "/storage/v1/object/" + encodeSegment(bucket) + "/" + encodedPath;

            HttpRequest uploadReq = HttpRequest.newBuilder()
                    .uri(URI.create(uploadEndpoint))
                    .timeout(Duration.ofSeconds(30))
                    .header("Authorization", "Bearer " + secretKey)
                    .header("apikey", secretKey)
                    .header("Content-Type", contentType != null && !contentType.isBlank() ? contentType : "application/octet-stream")
                    .header("x-upsert", "true")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(bytes))
                    .build();

            HttpResponse<String> response = httpClient.send(uploadReq, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                return baseUrl + "/storage/v1/object/public/" + encodeSegment(bucket) + "/" + encodedPath;
            }
            log.warn("Supabase Storage upload returned status {}: {}", response.statusCode(), response.body());
        } catch (Exception e) {
            log.warn("Supabase Storage upload failed for {}: {}", objectPath, e.getMessage());
        }
        return null;
    }

    private synchronized void ensurePublicBucket(String baseUrl, String secretKey, String bucket) {
        if (verifiedBuckets.contains(bucket)) return;
        try {
            String getUrl = baseUrl + "/storage/v1/bucket/" + encodeSegment(bucket);
            HttpRequest getReq = HttpRequest.newBuilder()
                    .uri(URI.create(getUrl))
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Bearer " + secretKey)
                    .header("apikey", secretKey)
                    .GET()
                    .build();

            HttpResponse<String> getRes = httpClient.send(getReq, HttpResponse.BodyHandlers.ofString());
            if (getRes.statusCode() >= 200 && getRes.statusCode() < 300) {
                verifiedBuckets.add(bucket);
                return;
            }

            ObjectNode payload = objectMapper.createObjectNode();
            payload.put("id", bucket);
            payload.put("name", bucket);
            payload.put("public", true);

            HttpRequest createReq = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + "/storage/v1/bucket"))
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Bearer " + secretKey)
                    .header("apikey", secretKey)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload)))
                    .build();

            HttpResponse<String> createRes = httpClient.send(createReq, HttpResponse.BodyHandlers.ofString());
            if (createRes.statusCode() >= 200 && createRes.statusCode() < 300 || createRes.statusCode() == 409) {
                verifiedBuckets.add(bucket);
            } else {
                log.warn("Could not ensure Supabase bucket '{}': status {} {}", bucket, createRes.statusCode(), createRes.body());
            }
        } catch (Exception e) {
            log.debug("Supabase bucket check skipped/failed: {}", e.getMessage());
        }
    }

    public JsonNode verifyAccessToken(String accessToken) {
        if (!isConfigured() || accessToken == null || accessToken.isBlank()) {
            return null;
        }
        String baseUrl = getSupabaseUrl();
        String apiKey = !getSecretKey().isBlank() ? getSecretKey() : getPublishableKey();
        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + "/auth/v1/user"))
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Bearer " + accessToken.trim())
                    .header("apikey", apiKey)
                    .GET()
                    .build();

            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() >= 200 && res.statusCode() < 300) {
                return objectMapper.readTree(res.body());
            }
            log.warn("Supabase token verification failed with status {}", res.statusCode());
        } catch (Exception e) {
            log.warn("Supabase token verification error: {}", e.getMessage());
        }
        return null;
    }

    private String encodeSegment(String segment) {
        return URLEncoder.encode(segment, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private String encodeStoragePath(String path) {
        String[] parts = path.split("/");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            if (parts[i].isBlank()) continue;
            if (sb.length() > 0) sb.append("/");
            sb.append(encodeSegment(parts[i]));
        }
        return sb.toString();
    }
}
