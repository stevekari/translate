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
}
