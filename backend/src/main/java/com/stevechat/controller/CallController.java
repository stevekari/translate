package com.stevechat.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@CrossOrigin(origins = "*", allowedHeaders = "*")
public class CallController {

    private static final Logger log = LoggerFactory.getLogger(CallController.class);
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(4))
            .build();

    @Value("${metered.turn.url:${METERED_TURN_URL:}}")
    private String meteredTurnUrl;

    @Value("${metered.turn.app:${METERED_APP_NAME:}}")
    private String meteredAppName;

    @Value("${metered.turn.api-key:${METERED_API_KEY:}}")
    private String meteredApiKey;

    @Value("${metered.turn.secret-key:${METERED_SECRET_KEY:}}")
    private String meteredSecretKey;

    @Value("${metered.realtime.key-id:${METERED_REALTIME_KEY_ID:}}")
    private String meteredRealtimeKeyId;

    @Value("${metered.realtime.secret:${METERED_REALTIME_SECRET:}}")
    private String meteredRealtimeSecret;

    @Value("${metered.realtime.app-id:${METERED_REALTIME_APP_ID:}}")
    private String meteredRealtimeAppId;

    @Value("${metered.realtime.public-key:${METERED_REALTIME_PUBLIC_KEY:}}")
    private String meteredRealtimePublicKey;

    @Value("${cloudflare.turn.key-id:${CLOUDFLARE_TURN_KEY_ID:}}")
    private String cloudflareTurnKeyId;

    @Value("${cloudflare.turn.api-token:${CLOUDFLARE_TURN_API_TOKEN:}}")
    private String cloudflareTurnApiToken;

    @Value("${turn.urls:${TURN_URLS:}}")
    private String customTurnUrls;

    @Value("${turn.username:${TURN_USERNAME:}}")
    private String customTurnUsername;

    @Value("${turn.credential:${TURN_CREDENTIAL:}}")
    private String customTurnCredential;

    @Value("${turn.secret:${TURN_SECRET:}}")
    private String customTurnSecret;

    public CallController(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @GetMapping({"/api/calls/ice-servers", "/calls/ice-servers"})
    public ResponseEntity<Map<String, Object>> getIceServers() {
        List<Map<String, Object>> iceServers = new ArrayList<>();

        // 1. Custom static or HMAC time-limited Coturn TURN server
        if (hasText(customTurnUrls)) {
            List<String> urls = Arrays.stream(customTurnUrls.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .toList();
            if (!urls.isEmpty()) {
                if (hasText(customTurnSecret)) {
                    Map<String, Object> turnEntry = buildCoturnHmacServer(urls, customTurnSecret);
                    if (turnEntry != null) {
                        iceServers.add(turnEntry);
                    }
                } else if (hasText(customTurnUsername) && hasText(customTurnCredential)) {
                    Map<String, Object> turnEntry = new LinkedHashMap<>();
                    turnEntry.put("urls", urls);
                    turnEntry.put("username", customTurnUsername.trim());
                    turnEntry.put("credential", customTurnCredential.trim());
                    iceServers.add(turnEntry);
                }
            }
        }

        // 2. Cloudflare Realtime TURN API (generates short-lived edge TURN credentials)
        if (hasText(cloudflareTurnKeyId) && hasText(cloudflareTurnApiToken)) {
            iceServers.addAll(fetchCloudflareTurnServers(cloudflareTurnKeyId.trim(), cloudflareTurnApiToken.trim()));
        }

        // 3. Metered Dynamic TURN API (supports full METERED_TURN_URL, METERED_APP_NAME + METERED_API_KEY, or METERED_APP_NAME + METERED_SECRET_KEY)
        List<Map<String, Object>> meteredServers = resolveMeteredTurnServers();
        if (!meteredServers.isEmpty()) {
            iceServers.addAll(meteredServers);
        }

        // 4. Fallback public TURN relay if no dedicated Cloudflare/Metered/Coturn TURN credentials are configured
        boolean hasConfiguredTurn = iceServers.stream().anyMatch(entry -> {
            Object urlsObj = entry.get("urls");
            if (urlsObj == null) return false;
            String s = urlsObj.toString().toLowerCase();
            return s.contains("turn:") || s.contains("turns:");
        });
        String turnProvider = "openrelay-fallback";
        if (hasText(customTurnUrls) && hasConfiguredTurn) {
            turnProvider = "custom";
        } else if (hasText(cloudflareTurnKeyId) && hasText(cloudflareTurnApiToken) && hasConfiguredTurn) {
            turnProvider = "cloudflare";
        } else if (!meteredServers.isEmpty() && hasConfiguredTurn) {
            turnProvider = "metered";
        }

        if (!hasConfiguredTurn) {
            Map<String, Object> publicTurn = new LinkedHashMap<>();
            publicTurn.put("urls", List.of(
                    "turn:openrelay.metered.ca:80",
                    "turn:openrelay.metered.ca:80?transport=tcp",
                    "turn:openrelay.metered.ca:443",
                    "turn:openrelay.metered.ca:443?transport=tcp",
                    "turns:openrelay.metered.ca:443?transport=tcp"
            ));
            publicTurn.put("username", "openrelayproject");
            publicTurn.put("credential", "openrelayproject");
            iceServers.add(publicTurn);
        }

        // 5. Reliable global public STUN servers (credential-less entries for cross-browser compatibility)
        iceServers.add(Map.of("urls", "stun:stun.cloudflare.com:3478"));
        iceServers.add(Map.of("urls", "stun:openrelay.metered.ca:80"));
        iceServers.add(Map.of("urls", "stun:stun.l.google.com:19302"));
        iceServers.add(Map.of("urls", "stun:stun1.l.google.com:19302"));
        iceServers.add(Map.of("urls", "stun:global.stun.twilio.com:3478"));

        boolean hasTurn = iceServers.stream().anyMatch(entry -> {
            Object urlsObj = entry.get("urls");
            if (urlsObj == null) return false;
            String s = urlsObj.toString().toLowerCase();
            return s.contains("turn:") || s.contains("turns:");
        });

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("iceServers", iceServers);
        body.put("hasTurn", hasTurn);
        body.put("hasDedicatedTurn", hasConfiguredTurn);
        body.put("turnProvider", isMeteredRealtimeReady() ? "metered-realtime" : turnProvider);
        body.put("meteredRealtimeEnabled", isMeteredRealtimeReady());
        return ResponseEntity.ok(body);
    }

    @RequestMapping(
            value = {"/api/mint-call-token", "/mint-call-token", "/api/calls/mint-call-token", "/calls/mint-call-token"},
            method = {RequestMethod.GET, RequestMethod.POST}
    )
    public ResponseEntity<Map<String, Object>> mintCallToken(
            @RequestParam(value = "room", required = false) String roomParam,
            @RequestParam(value = "peerId", required = false) String peerIdParam,
            @RequestParam(value = "username", required = false) String usernameParam,
            @RequestBody(required = false) Map<String, Object> requestBody
    ) {
        String rawRoom = firstNonBlank(
                roomParam,
                requestBody != null && requestBody.get("room") != null ? String.valueOf(requestBody.get("room")) : null,
                requestBody != null && requestBody.get("channel") != null ? String.valueOf(requestBody.get("channel")) : null,
                "giochat-call"
        );
        String peerId = firstNonBlank(
                peerIdParam,
                requestBody != null && requestBody.get("peerId") != null ? String.valueOf(requestBody.get("peerId")) : null,
                "peer-" + System.currentTimeMillis()
        );
        String username = firstNonBlank(
                usernameParam,
                requestBody != null && requestBody.get("username") != null ? String.valueOf(requestBody.get("username")) : null,
                peerId
        );

        String[] keyPair = resolveRealtimeKeyPair(meteredRealtimeKeyId, meteredRealtimeSecret);
        String keyId = keyPair[0];
        String secret = keyPair[1];
        String appId = hasText(meteredRealtimeAppId) ? meteredRealtimeAppId.trim() : "";
        String publicKey = hasText(meteredRealtimePublicKey) ? meteredRealtimePublicKey.trim() : "";
        String channel = buildRealtimeChannel(appId, rawRoom);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("channel", channel);
        result.put("appId", appId);

        if (!keyId.isEmpty() && !secret.isEmpty() && (!appId.isEmpty() || rawRoom.startsWith("app_"))) {
            Map<String, Object> iceBody = getIceServers().getBody();
            Object iceServers = iceBody != null ? iceBody.get("iceServers") : List.of();
            String token = requestRmsToken(keyId, secret, peerId, channel, username, iceServers);
            if (token == null || token.isBlank()) {
                token = signLocalRmsJwt(keyId, secret, peerId, channel, username, 3600L, iceServers);
            }
            if (token != null && !token.isBlank()) {
                result.put("enabled", true);
                result.put("mode", "token");
                result.put("token", token);
                return ResponseEntity.ok(result);
            }
        }

        if (!publicKey.isEmpty()) {
            result.put("enabled", true);
            result.put("mode", "publicKey");
            result.put("apiKey", publicKey);
            return ResponseEntity.ok(result);
        }

        List<String> missing = new ArrayList<>();
        if (keyId.isEmpty()) missing.add("METERED_REALTIME_KEY_ID");
        if (secret.isEmpty()) missing.add("METERED_REALTIME_SECRET");
        if (appId.isEmpty()) missing.add("METERED_REALTIME_APP_ID");
        result.put("enabled", false);
        result.put("hasKeyId", !keyId.isEmpty());
        result.put("missing", missing);
        return ResponseEntity.ok(result);
    }

    boolean isMeteredRealtimeReady() {
        String[] pair = resolveRealtimeKeyPair(meteredRealtimeKeyId, meteredRealtimeSecret);
        boolean hasSignedConfig = !pair[0].isEmpty() && !pair[1].isEmpty() && hasText(meteredRealtimeAppId);
        boolean hasPublicConfig = hasText(meteredRealtimePublicKey);
        return hasSignedConfig || hasPublicConfig;
    }

    static String[] resolveRealtimeKeyPair(String rawKeyId, String rawSecret) {
        String k = rawKeyId != null ? rawKeyId.trim() : "";
        String s = rawSecret != null ? rawSecret.trim() : "";
        if (k.contains(":") && s.isEmpty()) {
            String[] parts = k.split(":", 2);
            return new String[]{parts[0].trim(), parts[1].trim()};
        }
        if (s.contains(":") && (k.isEmpty() || s.startsWith("sk_id_"))) {
            String[] parts = s.split(":", 2);
            return new String[]{parts[0].trim(), parts[1].trim()};
        }
        return new String[]{k, s};
    }

    static String buildRealtimeChannel(String appId, String rawRoom) {
        String room = (rawRoom == null || rawRoom.isBlank()) ? "call-room" : rawRoom.trim();
        if (room.startsWith("app_") && room.contains("/")) {
            return room;
        }
        String sanitized = room.replaceAll("[^a-zA-Z0-9_-]", "-");
        if (appId != null && !appId.isBlank()) {
            String cleanApp = appId.trim().replaceAll("/+$", "");
            return cleanApp + "/" + sanitized;
        }
        return sanitized;
    }

    private String requestRmsToken(String keyId, String secret, String peerId, String channel, String username, Object iceServers) {
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("peerId", peerId);
            payload.put("channels", List.of(channel));
            payload.put("permissions", List.of("publish", "subscribe", "presence", "send"));
            payload.put("expiresInSec", 3600);
            payload.put("peerMetadata", Map.of("username", username));
            if (iceServers != null) {
                payload.put("metadata", Map.of("iceServers", iceServers));
            }

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://rms.metered.ca/v1/tokens"))
                    .timeout(Duration.ofSeconds(4))
                    .header("Authorization", "Bearer " + keyId + ":" + secret)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload)))
                    .build();
            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() >= 200 && res.statusCode() < 300) {
                Map<String, Object> parsed = objectMapper.readValue(res.body(), new TypeReference<>() {});
                Object tok = parsed.get("token");
                if (tok != null && !String.valueOf(tok).isBlank()) {
                    return String.valueOf(tok).trim();
                }
            }
        } catch (Exception ignored) {
            // Fall back to local HS256 JWT signing
        }
        return null;
    }

    static String signLocalRmsJwt(String keyId, String secret, String peerId, String channel, String username, long ttlSec) {
        return signLocalRmsJwt(keyId, secret, peerId, channel, username, ttlSec, null);
    }

    static String signLocalRmsJwt(String keyId, String secret, String peerId, String channel, String username, long ttlSec, Object iceServers) {
        try {
            ObjectMapper mapper = new ObjectMapper();
            Map<String, Object> header = new LinkedHashMap<>();
            header.put("alg", "HS256");
            header.put("typ", "JWT");
            header.put("kid", keyId);

            long now = System.currentTimeMillis() / 1000L;
            Map<String, Object> claims = new LinkedHashMap<>();
            claims.put("sub", peerId);
            claims.put("channels", List.of(channel));
            claims.put("permissions", List.of("publish", "subscribe", "presence", "send"));
            claims.put("peerMetadata", Map.of("username", username));
            if (iceServers != null) {
                claims.put("metadata", Map.of("iceServers", iceServers));
            }
            claims.put("iat", now);
            claims.put("exp", now + ttlSec);

            Base64.Encoder urlEnc = Base64.getUrlEncoder().withoutPadding();
            String h64 = urlEnc.encodeToString(mapper.writeValueAsBytes(header));
            String p64 = urlEnc.encodeToString(mapper.writeValueAsBytes(claims));
            String signingInput = h64 + "." + p64;

            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String sig64 = urlEnc.encodeToString(mac.doFinal(signingInput.getBytes(StandardCharsets.UTF_8)));
            return signingInput + "." + sig64;
        } catch (Exception e) {
            return null;
        }
    }

    private String firstNonBlank(String... values) {
        for (String v : values) {
            if (v != null && !v.trim().isEmpty()) {
                return v.trim();
            }
        }
        return "";
    }

    private List<Map<String, Object>> fetchCloudflareTurnServers(String keyId, String apiToken) {
        try {
            String endpoint = "https://rtc.live.cloudflare.com/v1/turn/keys/" + keyId + "/credentials/generate-ice-servers";
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(endpoint))
                    .timeout(Duration.ofSeconds(4))
                    .header("Authorization", "Bearer " + apiToken)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString("{\"ttl\":86400}"))
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                Map<String, Object> parsed = objectMapper.readValue(response.body(), new TypeReference<>() {});
                Object rawServers = parsed.get("iceServers");
                if (rawServers instanceof List<?> list) {
                    List<Map<String, Object>> result = new ArrayList<>();
                    for (Object item : list) {
                        if (item instanceof Map<?, ?> map) {
                            Map<String, Object> converted = new LinkedHashMap<>();
                            map.forEach((k, v) -> converted.put(String.valueOf(k), v));
                            result.add(converted);
                        }
                    }
                    return result;
                }
                if (rawServers instanceof Map<?, ?> map) {
                    Map<String, Object> converted = new LinkedHashMap<>();
                    map.forEach((k, v) -> converted.put(String.valueOf(k), v));
                    return List.of(converted);
                }
                log.warn("Cloudflare TURN credential response did not contain usable iceServers");
            } else {
                log.warn("Cloudflare TURN credential request returned HTTP {}", response.statusCode());
            }
        } catch (Exception e) {
            // Fall through safely to remaining ICE providers
            log.warn("Cloudflare TURN credential request failed: {}", e.getMessage());
        }
        return List.of();
    }

    static String normalizeMeteredEndpoint(String turnUrl, String appName, String apiKey) {
        if (turnUrl != null && turnUrl.trim().startsWith("http")) {
            return turnUrl.trim();
        }
        if (apiKey != null && apiKey.trim().startsWith("http")) {
            return apiKey.trim();
        }
        if (appName != null && appName.trim().contains("/api/v1/turn/credentials")) {
            String candidate = appName.trim();
            return candidate.startsWith("http") ? candidate : "https://" + candidate;
        }
        String cleanApp = normalizeMeteredAppName(appName);
        String cleanKey = apiKey != null ? apiKey.trim() : "";
        if (cleanApp.isEmpty() || cleanKey.isEmpty()) {
            return "";
        }
        return "https://" + cleanApp + ".metered.live/api/v1/turn/credentials?apiKey=" + cleanKey;
    }

    static String normalizeMeteredAppName(String raw) {
        if (raw == null) return "";
        String s = raw.trim()
                .replaceFirst("^https?://", "")
                .replaceAll("/.*$", "")
                .trim();
        if (s.toLowerCase().endsWith(".metered.live")) {
            s = s.substring(0, s.length() - ".metered.live".length());
        }
        return s.trim();
    }

    private List<Map<String, Object>> resolveMeteredTurnServers() {
        String endpoint = normalizeMeteredEndpoint(meteredTurnUrl, meteredAppName, meteredApiKey);
        if (!endpoint.isEmpty()) {
            List<Map<String, Object>> fetched = fetchMeteredEndpoint(endpoint);
            if (!fetched.isEmpty()) {
                return fetched;
            }
        }
        String cleanApp = normalizeMeteredAppName(meteredAppName);
        if (!cleanApp.isEmpty() && hasText(meteredSecretKey)) {
            return createMeteredSecretKeyCredentials(cleanApp, meteredSecretKey.trim());
        }
        return List.of();
    }

    private List<Map<String, Object>> fetchMeteredEndpoint(String endpoint) {
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(endpoint))
                    .timeout(Duration.ofSeconds(4))
                    .GET()
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                List<Map<String, Object>> list = objectMapper.readValue(response.body(), new TypeReference<>() {});
                return list != null ? list : List.of();
            }
        } catch (Exception ignored) {
            // Fall through safely to remaining ICE providers
        }
        return List.of();
    }

    private List<Map<String, Object>> createMeteredSecretKeyCredentials(String cleanApp, String secretKey) {
        try {
            String createUrl = "https://" + cleanApp + ".metered.live/api/v1/turn/credential?secretKey=" + secretKey;
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(createUrl))
                    .timeout(Duration.ofSeconds(4))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString("{\"expiryInSeconds\":86400}"))
                    .build();
            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() >= 200 && res.statusCode() < 300) {
                Map<String, Object> created = objectMapper.readValue(res.body(), new TypeReference<>() {});
                Object apiKeyObj = created.get("apiKey");
                if (apiKeyObj != null && !String.valueOf(apiKeyObj).isBlank()) {
                    List<Map<String, Object>> viaApiKey = fetchMeteredEndpoint(
                            "https://" + cleanApp + ".metered.live/api/v1/turn/credentials?apiKey=" + String.valueOf(apiKeyObj).trim()
                    );
                    if (!viaApiKey.isEmpty()) {
                        return viaApiKey;
                    }
                }
                Object username = created.get("username");
                Object password = created.get("password");
                if (username != null && password != null) {
                    Map<String, Object> turnEntry = new LinkedHashMap<>();
                    turnEntry.put("urls", List.of(
                            "turn:global.relay.metered.ca:80",
                            "turn:global.relay.metered.ca:80?transport=tcp",
                            "turn:global.relay.metered.ca:443",
                            "turns:global.relay.metered.ca:443?transport=tcp"
                    ));
                    turnEntry.put("username", String.valueOf(username));
                    turnEntry.put("credential", String.valueOf(password));
                    return List.of(turnEntry);
                }
            }
        } catch (Exception ignored) {
            // Fall through safely
        }
        return List.of();
    }

    private Map<String, Object> buildCoturnHmacServer(List<String> urls, String secret) {
        try {
            long expiryEpoch = (System.currentTimeMillis() / 1000L) + 86400L;
            String username = expiryEpoch + ":giochat";
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(secret.trim().getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
            byte[] digest = mac.doFinal(username.getBytes(StandardCharsets.UTF_8));
            String credential = Base64.getEncoder().encodeToString(digest);

            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("urls", urls);
            entry.put("username", username);
            entry.put("credential", credential);
            return entry;
        } catch (Exception ignored) {
            return null;
        }
    }

    private boolean hasText(String s) {
        return s != null && !s.trim().isEmpty();
    }
}
