package com.stevechat.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.stevechat.entity.Conversation;
import com.stevechat.entity.User;
import com.stevechat.repository.BlockedUserRepository;
import com.stevechat.repository.ConversationRepository;
import com.stevechat.repository.MessageReactionRepository;
import com.stevechat.repository.MessageRepository;
import com.stevechat.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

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

    @Test
    @SuppressWarnings("unchecked")
    void relaysAndBuffersCallSignalsAcrossWebSocketAndHttpFallback() {
        User alice = new User("alice", "alice@test.com", "pw");
        alice.setId(1L);
        User bob = new User("bob", "bob@test.com", "pw");
        bob.setId(2L);
        Conversation conv = new Conversation(1L, 2L);
        conv.setId(42L);

        MessageRepository messageRepo = (MessageRepository) Proxy.newProxyInstance(
                MessageRepository.class.getClassLoader(),
                new Class<?>[]{MessageRepository.class},
                (proxy, method, args) -> args != null && args.length > 0 ? args[0] : null
        );
        ConversationRepository convRepo = (ConversationRepository) Proxy.newProxyInstance(
                ConversationRepository.class.getClassLoader(),
                new Class<?>[]{ConversationRepository.class},
                (proxy, method, args) -> "findById".equals(method.getName()) ? Optional.of(conv) : Optional.empty()
        );
        MessageReactionRepository reactionRepo = (MessageReactionRepository) Proxy.newProxyInstance(
                MessageReactionRepository.class.getClassLoader(),
                new Class<?>[]{MessageReactionRepository.class},
                (proxy, method, args) -> List.of()
        );
        UserRepository userRepo = (UserRepository) Proxy.newProxyInstance(
                UserRepository.class.getClassLoader(),
                new Class<?>[]{UserRepository.class},
                (proxy, method, args) -> {
                    if ("findByUsername".equals(method.getName()) && args != null && args.length > 0) {
                        if ("alice".equals(args[0])) return Optional.of(alice);
                        if ("bob".equals(args[0])) return Optional.of(bob);
                    }
                    if ("findById".equals(method.getName()) && args != null && Long.valueOf(1L).equals(args[0])) {
                        return Optional.of(alice);
                    }
                    return Optional.empty();
                }
        );
        BlockedUserRepository blockedRepo = (BlockedUserRepository) Proxy.newProxyInstance(
                BlockedUserRepository.class.getClassLoader(),
                new Class<?>[]{BlockedUserRepository.class},
                (proxy, method, args) -> Boolean.FALSE
        );

        List<String> sentTopics = new ArrayList<>();
        MessageChannel recordingChannel = (message, timeout) -> true;
        SimpMessagingTemplate messaging = new SimpMessagingTemplate(recordingChannel) {
            @Override
            public void convertAndSend(String destination, Object payload) {
                sentTopics.add(destination);
            }
        };

        ChatWebSocketController wsController = new ChatWebSocketController(
                messageRepo, convRepo, reactionRepo, userRepo, blockedRepo, messaging, new ObjectMapper()
        );

        Map<String, Object> offerSignal = new HashMap<>();
        offerSignal.put("conversationId", 42L);
        offerSignal.put("callType", "call-offer");
        offerSignal.put("callId", "1-999");
        offerSignal.put("mediaType", "video");
        offerSignal.put("offer", Map.of("type", "offer", "sdp", "v=0...a=candidate:1 1 udp 1677729535 203.0.113.5 443 typ relay"));

        ResponseEntity<?> postRes = wsController.signalCallViaRest(
                offerSignal,
                new UsernamePasswordAuthenticationToken("alice", null, List.of())
        );
        assertEquals(200, postRes.getStatusCode().value());

        assertTrue(sentTopics.contains("/topic/conversation.42"));
        assertTrue(sentTopics.contains("/topic/user.2.calls"));

        // Bob (on a different Wi-Fi network) polls missed signals and receives Alice's RTCPeerConnection offer
        ResponseEntity<?> pollRes = wsController.pollCallSignals(
                42L, 0L, null,
                new UsernamePasswordAuthenticationToken("bob", null, List.of())
        );
        assertEquals(200, pollRes.getStatusCode().value());
        Map<String, Object> pollBody = (Map<String, Object>) pollRes.getBody();
        assertNotNull(pollBody);
        List<Map<String, Object>> signals = (List<Map<String, Object>>) pollBody.get("signals");
        assertEquals(1, signals.size());
        assertEquals("call-offer", signals.get(0).get("callType"));
        assertEquals("1-999", signals.get(0).get("callId"));
        assertEquals("alice", signals.get(0).get("callerUsername"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void mintsValidLiveKitJwtAndNormalizesServerUrl() {
        LiveKitTokenController lkController = new LiveKitTokenController(
                new ObjectMapper(),
                "https://giochat-demo.livekit.cloud/",
                "APItestKey123",
                "secretTestKey1234567890abcdef"
        );

        ResponseEntity<?> res = lkController.createToken(
                new LiveKitTokenController.TokenRequest("family-room-1", "Stephen", "user-7")
        );
        assertEquals(200, res.getStatusCode().value());
        Map<String, Object> body = (Map<String, Object>) res.getBody();
        assertNotNull(body);
        assertEquals(Boolean.TRUE, body.get("enabled"));
        assertEquals("wss://giochat-demo.livekit.cloud", body.get("serverUrl"));
        String token = (String) body.get("token");
        assertNotNull(token);
        assertEquals(3, token.split("\\.").length);
    }
}
