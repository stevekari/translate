package com.stevechat.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class FirebaseTokenVerifierService {

    private static final Logger log = LoggerFactory.getLogger(FirebaseTokenVerifierService.class);
    private static final String FIREBASE_CERTS_URL =
            "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final Map<String, PublicKey> cachedKeys = new ConcurrentHashMap<>();
    private volatile Instant cacheExpiresAt = Instant.EPOCH;

    @Value("${firebase.project-id:giochat-7ff08}")
    private String projectId;

    public FirebaseTokenVerifierService(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    public Claims verifyIdToken(String idToken) {
        if (idToken == null || idToken.isBlank()) {
            return null;
        }

        try {
            String[] parts = idToken.trim().split("\\.");
            if (parts.length != 3) {
                return null;
            }
            String headerJson = new String(Base64.getUrlDecoder().decode(parts[0]), StandardCharsets.UTF_8);
            JsonNode header = objectMapper.readTree(headerJson);
            String kid = header.path("kid").asText("");
            if (kid.isBlank()) {
                return null;
            }

            PublicKey publicKey = getPublicKey(kid);
            if (publicKey == null) {
                refreshCertificates(true);
                publicKey = cachedKeys.get(kid);
            }
            if (publicKey == null) {
                return null;
            }

            Claims claims = Jwts.parser()
                    .verifyWith(publicKey)
                    .build()
                    .parseSignedClaims(idToken.trim())
                    .getPayload();

            String expectedIssuer = "https://securetoken.google.com/" + projectId;
            String issuer = claims.getIssuer();
            boolean validAud = claims.getAudience() != null && claims.getAudience().contains(projectId);
            Date exp = claims.getExpiration();
            String sub = claims.getSubject();

            if (!expectedIssuer.equals(issuer) || !validAud || sub == null || sub.isBlank()
                    || exp == null || exp.before(new Date())) {
                return null;
            }
            return claims;
        } catch (Exception e) {
            log.warn("Firebase ID token verification failed: {}", e.getMessage());
            return null;
        }
    }

    private PublicKey getPublicKey(String kid) {
        if (Instant.now().isAfter(cacheExpiresAt) || !cachedKeys.containsKey(kid)) {
            refreshCertificates(false);
        }
        return cachedKeys.get(kid);
    }

    private synchronized void refreshCertificates(boolean force) {
        if (!force && Instant.now().isBefore(cacheExpiresAt) && !cachedKeys.isEmpty()) {
            return;
        }
        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(FIREBASE_CERTS_URL))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();

            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                return;
            }

            JsonNode certs = objectMapper.readTree(res.body());
            CertificateFactory factory = CertificateFactory.getInstance("X.509");
            Map<String, PublicKey> nextKeys = new ConcurrentHashMap<>();

            Iterator<Map.Entry<String, JsonNode>> fields = certs.fields();
            while (fields.hasNext()) {
                Map.Entry<String, JsonNode> entry = fields.next();
                String pem = entry.getValue().asText();
                X509Certificate cert = (X509Certificate) factory.generateCertificate(
                        new ByteArrayInputStream(pem.getBytes(StandardCharsets.UTF_8))
                );
                nextKeys.put(entry.getKey(), cert.getPublicKey());
            }

            if (!nextKeys.isEmpty()) {
                cachedKeys.clear();
                cachedKeys.putAll(nextKeys);
                cacheExpiresAt = Instant.now().plusSeconds(3600);
            }
        } catch (Exception e) {
            log.warn("Failed to refresh Firebase public certificates: {}", e.getMessage());
        }
    }
}
