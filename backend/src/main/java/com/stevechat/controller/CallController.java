package com.stevechat.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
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
@RequestMapping({"/api/calls", "/calls"})
@CrossOrigin(origins = "*", allowedHeaders = "*")
public class CallController {

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(4))
            .build();

    @Value("${metered.turn.app:${METERED_APP_NAME:}}")
    private String meteredAppName;

    @Value("${metered.turn.api-key:${METERED_API_KEY:}}")
    private String meteredApiKey;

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

    @GetMapping("/ice-servers")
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

        // 3. Metered Dynamic TURN API
        if (hasText(meteredAppName) && hasText(meteredApiKey)) {
            iceServers.addAll(fetchMeteredTurnServers(meteredAppName.trim(), meteredApiKey.trim()));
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
        } else if (hasText(meteredAppName) && hasText(meteredApiKey) && hasConfiguredTurn) {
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
        body.put("turnProvider", turnProvider);
        return ResponseEntity.ok(body);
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
            }
        } catch (Exception ignored) {
            // Fall through safely to remaining ICE providers
        }
        return List.of();
    }

    private List<Map<String, Object>> fetchMeteredTurnServers(String appName, String apiKey) {
        try {
            String endpoint = "https://" + appName + ".metered.live/api/v1/turn/credentials?apiKey=" + apiKey;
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
