package com.stevechat.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping({"/api/livekit", "/livekit"})
@CrossOrigin(origins = "*", allowedHeaders = "*")
public class LiveKitTokenController {

    private final ObjectMapper objectMapper;
    private final Map<String, String> envFallbackMap = new HashMap<>();

    @Value("${livekit.url:${LIVEKIT_URL:}}")
    private String configuredUrl;

    @Value("${livekit.api-key:${LIVEKIT_API_KEY:}}")
    private String configuredApiKey;

    @Value("${livekit.api-secret:${LIVEKIT_API_SECRET:}}")
    private String configuredApiSecret;

    public record TokenRequest(String roomName, String participantName, String participantIdentity) {}

    @Autowired
    public LiveKitTokenController(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        loadLocalEnvFallback();
    }

    LiveKitTokenController(ObjectMapper objectMapper, String url, String apiKey, String apiSecret) {
        this.objectMapper = objectMapper;
        this.configuredUrl = url;
        this.configuredApiKey = apiKey;
        this.configuredApiSecret = apiSecret;
    }

    @GetMapping("/status")
    public ResponseEntity<Map<String, Object>> getStatus() {
        String serverUrl = normalizeLiveKitUrl(resolveSetting("LIVEKIT_URL", configuredUrl));
        String apiKey = cleanValue(resolveSetting("LIVEKIT_API_KEY", configuredApiKey));
        String apiSecret = cleanValue(resolveSetting("LIVEKIT_API_SECRET", configuredApiSecret));
        boolean enabled = !serverUrl.isEmpty() && !apiKey.isEmpty() && !apiSecret.isEmpty();

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("enabled", enabled);
        body.put("serverUrl", serverUrl);
        return ResponseEntity.ok(body);
    }

    @PostMapping("/token")
    public ResponseEntity<?> createToken(@RequestBody(required = false) TokenRequest req) {
        if (req == null ||
                req.roomName() == null || req.roomName().isBlank() ||
                req.participantName() == null || req.participantName().isBlank()) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "roomName and participantName are required"));
        }

        String serverUrl = normalizeLiveKitUrl(resolveSetting("LIVEKIT_URL", configuredUrl));
        String apiKey = cleanValue(resolveSetting("LIVEKIT_API_KEY", configuredApiKey));
        String apiSecret = cleanValue(resolveSetting("LIVEKIT_API_SECRET", configuredApiSecret));

        if (apiKey.isEmpty() || apiSecret.isEmpty()) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of(
                            "enabled", false,
                            "error", "LiveKit credentials (LIVEKIT_API_KEY / LIVEKIT_API_SECRET) are not configured"
                    ));
        }

        String roomName = req.roomName().trim();
        String participantName = req.participantName().trim();
        String baseIdentity = (req.participantIdentity() != null && !req.participantIdentity().isBlank())
                ? req.participantIdentity().trim()
                : participantName.replaceAll("[^a-zA-Z0-9_-]", "_");
        if (baseIdentity.isEmpty()) {
            baseIdentity = "user";
        }
        String uniqueIdentity = baseIdentity + "-" + UUID.randomUUID().toString().substring(0, 6);

        String jwt = signLiveKitAccessToken(
                objectMapper,
                apiKey,
                apiSecret,
                roomName,
                uniqueIdentity,
                participantName,
                21600L
        );

        if (jwt == null || jwt.isBlank()) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("enabled", false, "error", "Failed to generate LiveKit access token"));
        }

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("enabled", true);
        response.put("token", jwt);
        response.put("serverUrl", serverUrl);
        response.put("url", serverUrl);
        response.put("roomName", roomName);
        response.put("identity", uniqueIdentity);
        response.put("participantName", participantName);
        return ResponseEntity.ok(response);
    }

    static String signLiveKitAccessToken(
            ObjectMapper mapper,
            String apiKey,
            String apiSecret,
            String roomName,
            String identity,
            String participantName,
            long ttlSeconds
    ) {
        try {
            long nowSec = System.currentTimeMillis() / 1000L;

            Map<String, Object> header = new LinkedHashMap<>();
            header.put("alg", "HS256");
            header.put("typ", "JWT");

            Map<String, Object> videoGrant = new LinkedHashMap<>();
            videoGrant.put("roomJoin", true);
            videoGrant.put("room", roomName);
            videoGrant.put("canPublish", true);
            videoGrant.put("canSubscribe", true);
            videoGrant.put("canPublishData", true);

            Map<String, Object> claims = new LinkedHashMap<>();
            claims.put("iss", apiKey);
            claims.put("sub", identity);
            claims.put("name", participantName);
            claims.put("iat", nowSec);
            claims.put("nbf", nowSec - 5L);
            claims.put("exp", nowSec + Math.max(300L, ttlSeconds));
            claims.put("jti", identity);
            claims.put("video", videoGrant);

            Base64.Encoder urlEncoder = Base64.getUrlEncoder().withoutPadding();
            String encodedHeader = urlEncoder.encodeToString(mapper.writeValueAsBytes(header));
            String encodedClaims = urlEncoder.encodeToString(mapper.writeValueAsBytes(claims));
            String signingInput = encodedHeader + "." + encodedClaims;

            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(apiSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String signature = urlEncoder.encodeToString(mac.doFinal(signingInput.getBytes(StandardCharsets.UTF_8)));

            return signingInput + "." + signature;
        } catch (Exception e) {
            return null;
        }
    }

    static String normalizeLiveKitUrl(String raw) {
        String cleaned = cleanValue(raw);
        if (cleaned.isEmpty()) {
            return "";
        }
        if (cleaned.regionMatches(true, 0, "https://", 0, 8)) {
            cleaned = "wss://" + cleaned.substring(8);
        } else if (cleaned.regionMatches(true, 0, "http://", 0, 7)) {
            cleaned = "ws://" + cleaned.substring(7);
        } else if (!cleaned.regionMatches(true, 0, "wss://", 0, 6) &&
                !cleaned.regionMatches(true, 0, "ws://", 0, 5)) {
            cleaned = "wss://" + cleaned;
        }
        return cleaned.replaceAll("/+$", "");
    }

    private static String cleanValue(String val) {
        if (val == null) return "";
        String v = val.trim();
        if (v.length() >= 2 &&
                ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("'") && v.endsWith("'")))) {
            v = v.substring(1, v.length() - 1).trim();
        }
        return v;
    }

    private String resolveSetting(String envKey, String propValue) {
        String cleanedProp = cleanValue(propValue);
        if (!cleanedProp.isEmpty()) {
            return cleanedProp;
        }
        String sysEnv = cleanValue(System.getenv(envKey));
        if (!sysEnv.isEmpty()) {
            return sysEnv;
        }
        return cleanValue(envFallbackMap.get(envKey));
    }

    private void loadLocalEnvFallback() {
        String[] candidatePaths = {
                "translate/backend/.env",
                "backend/.env",
                ".env",
                "../backend/.env"
        };
        for (String path : candidatePaths) {
            File f = new File(path);
            if (f.exists() && f.isFile()) {
                try (BufferedReader br = new BufferedReader(new FileReader(f, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) {
                        String trimmed = line.trim();
                        if (trimmed.isEmpty() || trimmed.startsWith("#")) continue;
                        int idx = trimmed.indexOf('=');
                        if (idx > 0) {
                            String k = trimmed.substring(0, idx).trim();
                            String v = cleanValue(trimmed.substring(idx + 1));
                            envFallbackMap.put(k, v);
                        }
                    }
                    break;
                } catch (Exception ignored) {
                }
            }
        }
    }
}
