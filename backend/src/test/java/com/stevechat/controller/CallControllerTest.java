package com.stevechat.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class CallControllerTest {

    @Test
    @SuppressWarnings("unchecked")
    void fallbackIceServersUseValidOpenRelayTurnAndSeparateStun() {
        CallController controller = new CallController(new ObjectMapper());
        ResponseEntity<Map<String, Object>> response = controller.getIceServers();

        assertEquals(200, response.getStatusCode().value());
        Map<String, Object> body = response.getBody();
        assertNotNull(body);
        assertEquals(Boolean.TRUE, body.get("hasTurn"));
        assertEquals(Boolean.FALSE, body.get("hasDedicatedTurn"));
        assertEquals("openrelay-fallback", body.get("turnProvider"));

        List<Map<String, Object>> iceServers = (List<Map<String, Object>>) body.get("iceServers");
        assertNotNull(iceServers);
        assertFalse(iceServers.isEmpty());

        boolean hasOpenRelayTurn = false;
        for (Map<String, Object> entry : iceServers) {
            String urlsStr = String.valueOf(entry.get("urls")).toLowerCase();
            assertFalse(urlsStr.contains("standard.relay.metered.ca"));
            assertFalse(urlsStr.contains("global.relay.metered.ca"));
            if (entry.containsKey("username")) {
                assertFalse(urlsStr.contains("stun:"));
                assertTrue(urlsStr.contains("openrelay.metered.ca"));
                hasOpenRelayTurn = true;
            }
        }
        assertTrue(hasOpenRelayTurn);
    }

    @Test
    void normalizesMeteredDomainsAndFullUrlsCleanly() {
        assertEquals("giochat", CallController.normalizeMeteredAppName("https://giochat.metered.live/"));
        assertEquals("giochat", CallController.normalizeMeteredAppName("giochat.metered.live"));
        assertEquals(
                "https://giochat.metered.live/api/v1/turn/credentials?apiKey=abc-123",
                CallController.normalizeMeteredEndpoint("", "https://giochat.metered.live", "abc-123")
        );
        assertEquals(
                "https://giochat.metered.live/api/v1/turn/credentials?apiKey=xyz-789",
                CallController.normalizeMeteredEndpoint("https://giochat.metered.live/api/v1/turn/credentials?apiKey=xyz-789", "", "")
        );
    }

    @Test
    void mintsLocalRmsJwtAndBuildsRealtimeChannels() {
        assertEquals("app_xyz/call-room-42", CallController.buildRealtimeChannel("app_xyz", "call-room-42"));
        assertEquals("app_xyz/call-room-42", CallController.buildRealtimeChannel("app_xyz", "app_xyz/call-room-42"));
        String[] pair = CallController.resolveRealtimeKeyPair("sk_id_abc:sk_secret_def", "");
        assertEquals("sk_id_abc", pair[0]);
        assertEquals("sk_secret_def", pair[1]);

        String jwt = CallController.signLocalRmsJwt("sk_id_abc", "sk_secret_def_1234567890", "user_1", "app_xyz/call-room-42", "Stephen", 3600L);
        assertNotNull(jwt);
        assertEquals(3, jwt.split("\\.").length);
    }
}
