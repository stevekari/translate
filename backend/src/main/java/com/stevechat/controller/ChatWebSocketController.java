package com.stevechat.controller;

import com.stevechat.config.WebSocketEventListener;
import com.stevechat.dto.MessageDto;
import com.stevechat.dto.ReactionDto;
import com.stevechat.dto.SendMessageRequest;
import com.stevechat.entity.BlockedUser;
import com.stevechat.entity.Conversation;
import com.stevechat.entity.Message;
import com.stevechat.entity.MessageReaction;
import com.stevechat.entity.User;
import com.stevechat.repository.BlockedUserRepository;
import com.stevechat.repository.ConversationRepository;
import com.stevechat.repository.MessageReactionRepository;
import com.stevechat.repository.MessageRepository;
import com.stevechat.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicLong;

@RestController
public class ChatWebSocketController {

    private final MessageRepository messageRepository;
    private final ConversationRepository conversationRepository;
    private final MessageReactionRepository messageReactionRepository;
    private final UserRepository userRepository;
    private final BlockedUserRepository blockedUserRepository;
    private final SimpMessagingTemplate messagingTemplate;
    private final ObjectMapper objectMapper;

    public ChatWebSocketController(MessageRepository messageRepository,
            ConversationRepository conversationRepository,
            MessageReactionRepository messageReactionRepository,
            UserRepository userRepository,
            BlockedUserRepository blockedUserRepository,
            SimpMessagingTemplate messagingTemplate,
            ObjectMapper objectMapper) {
        this.messageRepository = messageRepository;
        this.conversationRepository = conversationRepository;
        this.messageReactionRepository = messageReactionRepository;
        this.userRepository = userRepository;
        this.blockedUserRepository = blockedUserRepository;
        this.messagingTemplate = messagingTemplate;
        this.objectMapper = objectMapper;
    }

    private Long resolveSenderId(String username) {
        User user = userRepository.findByUsername(username)
                .orElseThrow(() -> new RuntimeException("User not found: " + username));
        return user.getId();
    }

    private MessageDto persistAndBroadcast(SendMessageRequest request, Long senderId) {
        Conversation conv = conversationRepository.findById(request.getConversationId().longValue())
                .orElseThrow(() -> new RuntimeException("Conversation not found"));

        if (!conv.getUserAId().equals(senderId) && !conv.getUserBId().equals(senderId)) {
            throw new RuntimeException("Not part of this conversation");
        }

        Long otherUserId = conv.getUserAId().equals(senderId) ? conv.getUserBId() : conv.getUserAId();
        if (blockedUserRepository.existsByBlockerIdAndBlockedId(otherUserId, senderId)) {
            throw new RuntimeException("You cannot send messages to this user because they blocked you.");
        }
        if (blockedUserRepository.existsByBlockerIdAndBlockedId(senderId, otherUserId)) {
            throw new RuntimeException("You have blocked this user. Unblock them to send messages.");
        }

        String status = conv.getStatus() != null ? conv.getStatus() : "ACCEPTED";
        if (!"ACCEPTED".equalsIgnoreCase(status)) {
            throw new RuntimeException("You can only send messages after the friend request is accepted.");
        }

        Message message = new Message(
                request.getConversationId(),
                senderId,
                request.getContent(),
                request.getReplyToId(),
                request.getReplyToSenderName(),
                request.getReplyToContent());

        Message saved = messageRepository.save(message);

        MessageDto dto = new MessageDto(saved, "MESSAGE_CREATE");
        // Clear any lingering typing indicator for the sender as soon as the message is sent
        Long recipientId = conv.getUserAId().equals(senderId) ? conv.getUserBId() : conv.getUserAId();
        Map<String, Object> stopTypingEvent = new HashMap<>();
        stopTypingEvent.put("conversationId", request.getConversationId());
        stopTypingEvent.put("userId", senderId);
        stopTypingEvent.put("recipientId", recipientId);
        stopTypingEvent.put("isTyping", false);
        messagingTemplate.convertAndSend("/topic/conversation." + request.getConversationId() + ".typing", stopTypingEvent);
        messagingTemplate.convertAndSend("/topic/user." + recipientId + ".typing", stopTypingEvent);

        // Broadcast to conversation topic
        messagingTemplate.convertAndSend("/topic/conversation." + request.getConversationId(), dto);
        // Direct delivery to both participants' user streams (guarantees instant
        // appearance without refresh)
        messagingTemplate.convertAndSend("/topic/user." + conv.getUserAId() + ".messages", dto);
        messagingTemplate.convertAndSend("/topic/user." + conv.getUserBId() + ".messages", dto);
        messagingTemplate.convertAndSend("/topic/user." + conv.getUserAId() + ".conversations", dto);
        messagingTemplate.convertAndSend("/topic/user." + conv.getUserBId() + ".conversations", dto);
        return dto;
    }

    // Real-time path: client sends STOMP frame to /app/chat.send
    @MessageMapping("/chat.send")
    public void sendViaWebSocket(SendMessageRequest request, Principal principal) {
        Long senderId = resolveSenderId(principal.getName());
        persistAndBroadcast(request, senderId);
    }

    // Real-time typing indicators (strictly delivered to the other participant, never echoed to sender)
    @MessageMapping("/chat.typing")
    public void handleTyping(Map<String, Object> payload, Principal principal) {
        Object conversationId = payload.get("conversationId");
        if (conversationId == null || principal == null)
            return;

        Long senderId = resolveSenderId(principal.getName());
        boolean isTyping = Boolean.parseBoolean(String.valueOf(payload.getOrDefault("isTyping", false)));

        long convId;
        try {
            convId = Long.parseLong(conversationId.toString());
        } catch (NumberFormatException e) {
            return;
        }

        conversationRepository.findById(convId).ifPresent(conv -> {
            if (!conv.getUserAId().equals(senderId) && !conv.getUserBId().equals(senderId)) {
                return;
            }
            String status = conv.getStatus() != null ? conv.getStatus() : "ACCEPTED";
            if (!"ACCEPTED".equalsIgnoreCase(status)) {
                return;
            }

            Long recipientId = conv.getUserAId().equals(senderId) ? conv.getUserBId() : conv.getUserAId();

            Map<String, Object> typingEvent = new HashMap<>();
            typingEvent.put("conversationId", convId);
            typingEvent.put("userId", senderId);
            typingEvent.put("recipientId", recipientId);
            typingEvent.put("username", principal.getName());
            typingEvent.put("isTyping", isTyping);

            messagingTemplate.convertAndSend("/topic/conversation." + convId + ".typing", typingEvent);
            messagingTemplate.convertAndSend("/topic/user." + recipientId + ".typing", typingEvent);
        });
    }

    // Real-time read receipts
    @MessageMapping("/chat.read")
    public void handleReadReceipt(Map<String, Object> payload, Principal principal) {
        Object convIdObj = payload.get("conversationId");
        if (convIdObj == null)
            return;

        Long readerId = resolveSenderId(principal.getName());
        Long convId = Long.parseLong(convIdObj.toString());

        List<Message> unreadMessages = messageRepository.findByConversationIdOrderByTimestampAsc(convId);
        LocalDateTime now = LocalDateTime.now();
        boolean updated = false;

        for (Message msg : unreadMessages) {
            if (!msg.getSenderId().equals(readerId) && !"READ".equals(msg.getStatus())) {
                msg.setStatus("READ");
                msg.setReadAt(now);
                messageRepository.save(msg);
                updated = true;
            }
        }

        if (updated) {
            Map<String, Object> receiptEvent = new HashMap<>();
            receiptEvent.put("conversationId", convId);
            receiptEvent.put("readerId", readerId);
            receiptEvent.put("readAt", now.toString());
            receiptEvent.put("status", "READ");

            messagingTemplate.convertAndSend("/topic/conversation." + convId + ".receipts", receiptEvent);
        }
    }

    // Real-time message edit
    @MessageMapping("/chat.edit")
    public void handleMessageEdit(Map<String, Object> payload, Principal principal) {
        Object msgIdObj = payload.get("messageId");
        Object contentObj = payload.get("content");
        if (msgIdObj == null || contentObj == null)
            return;

        Long senderId = resolveSenderId(principal.getName());
        Long messageId = Long.parseLong(msgIdObj.toString());
        String newContent = contentObj.toString().trim();

        Message message = messageRepository.findById(messageId)
                .orElseThrow(() -> new RuntimeException("Message not found"));

        if (!message.getSenderId().equals(senderId)) {
            throw new RuntimeException("Cannot edit messages sent by another user");
        }

        message.setContent(newContent);
        message.setIsEdited(true);
        message.setEditedAt(LocalDateTime.now());
        Message saved = messageRepository.save(message);

        Conversation conv = conversationRepository.findById(saved.getConversationId()).orElse(null);

        MessageDto dto = new MessageDto(saved, "MESSAGE_EDIT");
        messagingTemplate.convertAndSend("/topic/conversation." + saved.getConversationId(), dto);
        if (conv != null) {
            messagingTemplate.convertAndSend("/topic/user." + conv.getUserAId() + ".messages", dto);
            messagingTemplate.convertAndSend("/topic/user." + conv.getUserBId() + ".messages", dto);
        }
    }

    // Real-time message delete
    @MessageMapping("/chat.delete")
    public void handleMessageDelete(Map<String, Object> payload, Principal principal) {
        Object msgIdObj = payload.get("messageId");
        if (msgIdObj == null)
            return;

        Long senderId = resolveSenderId(principal.getName());
        Long messageId = Long.parseLong(msgIdObj.toString());

        Message message = messageRepository.findById(messageId)
                .orElseThrow(() -> new RuntimeException("Message not found"));

        if (!message.getSenderId().equals(senderId)) {
            throw new RuntimeException("Cannot delete messages sent by another user");
        }

        message.setIsDeleted(true);
        message.setContent("This message was deleted");
        Message saved = messageRepository.save(message);

        Conversation conv = conversationRepository.findById(saved.getConversationId()).orElse(null);

        MessageDto dto = new MessageDto(saved, "MESSAGE_DELETE");
        messagingTemplate.convertAndSend("/topic/conversation." + saved.getConversationId(), dto);
        if (conv != null) {
            messagingTemplate.convertAndSend("/topic/user." + conv.getUserAId() + ".messages", dto);
            messagingTemplate.convertAndSend("/topic/user." + conv.getUserBId() + ".messages", dto);
        }
    }

    // Real-time message reaction (toggle / update emoji)
    @MessageMapping("/chat.react")
    public void handleMessageReact(Map<String, Object> payload, Principal principal) {
        Object msgIdObj = payload.get("messageId");
        Object emojiObj = payload.get("emoji");
        if (msgIdObj == null || emojiObj == null)
            return;

        Long senderId = resolveSenderId(principal.getName());
        Long messageId = Long.parseLong(msgIdObj.toString());
        String emoji = emojiObj.toString().trim();
        if (emoji.isEmpty())
            return;

        Message message = messageRepository.findById(messageId).orElse(null);
        if (message == null)
            return;

        Conversation conv = conversationRepository.findById(message.getConversationId()).orElse(null);
        if (conv == null)
            return;

        if (!conv.getUserAId().equals(senderId) && !conv.getUserBId().equals(senderId)) {
            return;
        }

        Optional<MessageReaction> existingOpt = messageReactionRepository.findByMessageIdAndUserId(messageId, senderId);
        if (existingOpt.isPresent()) {
            MessageReaction existing = existingOpt.get();
            if (existing.getEmoji().equals(emoji)) {
                // Toggle off
                messageReactionRepository.delete(existing);
            } else {
                // Change emoji
                existing.setEmoji(emoji);
                existing.setCreatedAt(LocalDateTime.now());
                messageReactionRepository.save(existing);
            }
        } else {
            User me = userRepository.findById(senderId).orElse(null);
            String username = me != null ? me.getUsername() : principal.getName();
            MessageReaction newReaction = new MessageReaction(messageId, senderId, username, emoji);
            messageReactionRepository.save(newReaction);
        }

        List<ReactionDto> updatedReactions = messageReactionRepository.findByMessageId(messageId)
                .stream()
                .map(ReactionDto::new)
                .toList();

        MessageDto dto = new MessageDto(message, updatedReactions, "MESSAGE_REACT");
        messagingTemplate.convertAndSend("/topic/conversation." + message.getConversationId(), dto);
        messagingTemplate.convertAndSend("/topic/user." + conv.getUserAId() + ".messages", dto);
        messagingTemplate.convertAndSend("/topic/user." + conv.getUserBId() + ".messages", dto);
    }

    private final Map<String, Boolean> endedCallIds = java.util.Collections.synchronizedMap(
            new java.util.LinkedHashMap<>(512, 0.75f, false) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, Boolean> eldest) {
                    return size() > 500;
                }
            });

    private static final long CALL_SIGNAL_TTL_MS = 120_000L;
    private static final int MAX_BUFFERED_SIGNALS_PER_CONV = 100;
    private final AtomicLong callSignalSeq = new AtomicLong(1L);
    private final Map<Long, CopyOnWriteArrayList<Map<String, Object>>> recentCallSignalsByConv = new ConcurrentHashMap<>();

    @MessageMapping("/call.signal")
    public void signalCall(Map<String, Object> signal, Principal principal) {
        if (principal == null || principal.getName() == null) {
            return;
        }
        Long senderId = resolveSenderId(principal.getName());
        dispatchCallSignal(signal, senderId);
    }

    @PostMapping({"/calls/signal", "/api/calls/signal"})
    public ResponseEntity<?> signalCallViaRest(@RequestBody Map<String, Object> signal, Authentication auth) {
        if (auth == null || auth.getName() == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "Unauthorized"));
        }
        Long senderId = resolveSenderId(auth.getName());
        Map<String, Object> dispatched = dispatchCallSignal(signal, senderId);
        if (dispatched == null) {
            return ResponseEntity.badRequest().body(Map.of("ok", false));
        }
        return ResponseEntity.ok(Map.of(
                "ok", true,
                "signalSeq", dispatched.get("signalSeq")
        ));
    }

    @GetMapping({"/calls/signals", "/api/calls/signals"})
    public ResponseEntity<?> pollCallSignals(
            @RequestParam("conversationId") Long conversationId,
            @RequestParam(value = "sinceSeq", defaultValue = "0") long sinceSeq,
            @RequestParam(value = "callId", required = false) String callId,
            Authentication auth
    ) {
        if (auth == null || auth.getName() == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "Unauthorized"));
        }
        Long userId = resolveSenderId(auth.getName());
        Conversation conversation = conversationRepository.findById(conversationId).orElse(null);
        if (conversation == null ||
                (!conversation.getUserAId().equals(userId) && !conversation.getUserBId().equals(userId))) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("error", "Forbidden"));
        }

        long now = System.currentTimeMillis();
        CopyOnWriteArrayList<Map<String, Object>> buffered = recentCallSignalsByConv.get(conversationId);
        List<Map<String, Object>> matching = new ArrayList<>();
        long latestSeq = sinceSeq;

        if (buffered != null && !buffered.isEmpty()) {
            buffered.removeIf(item -> {
                Object tsObj = item.get("serverTimestamp");
                long ts = tsObj instanceof Number ? ((Number) tsObj).longValue() : 0L;
                return now - ts > CALL_SIGNAL_TTL_MS;
            });

            for (Map<String, Object> item : buffered) {
                Object seqObj = item.get("signalSeq");
                long seq = seqObj instanceof Number ? ((Number) seqObj).longValue() : 0L;
                if (seq <= sinceSeq) {
                    continue;
                }
                if (seq > latestSeq) {
                    latestSeq = seq;
                }
                Object itemSender = item.get("senderId");
                if (itemSender != null && String.valueOf(itemSender).equals(String.valueOf(userId))) {
                    continue;
                }
                if (callId != null && !callId.isBlank()) {
                    Object itemCallId = item.get("callId");
                    if (itemCallId != null && !callId.equals(String.valueOf(itemCallId))) {
                        continue;
                    }
                }
                matching.add(item);
            }
        }

        return ResponseEntity.ok(Map.of(
                "signals", matching,
                "latestSeq", latestSeq
        ));
    }

    private Map<String, Object> dispatchCallSignal(Map<String, Object> rawSignal, Long senderId) {
        if (rawSignal == null) {
            return null;
        }
        Object conversationId = rawSignal.get("conversationId");
        if (conversationId == null) {
            return null;
        }

        long conversationIdValue = Long.parseLong(conversationId.toString());
        Conversation conversation = conversationRepository.findById(conversationIdValue)
                .orElseThrow(() -> new RuntimeException("Conversation not found"));
        if (!conversation.getUserAId().equals(senderId) && !conversation.getUserBId().equals(senderId)) {
            throw new RuntimeException("Not part of this conversation");
        }

        Long otherUserId = conversation.getUserAId().equals(senderId) ? conversation.getUserBId()
                : conversation.getUserAId();
        if (blockedUserRepository.existsByBlockerIdAndBlockedId(otherUserId, senderId) ||
                blockedUserRepository.existsByBlockerIdAndBlockedId(senderId, otherUserId)) {
            return null;
        }

        Map<String, Object> signal = new HashMap<>(rawSignal);
        long seq = callSignalSeq.getAndIncrement();
        long now = System.currentTimeMillis();
        signal.put("senderId", senderId);
        signal.put("conversationId", conversationIdValue);
        signal.put("signalSeq", seq);
        signal.put("serverTimestamp", now);

        Object callTypeObj = signal.get("callType");
        if ("call-offer".equals(callTypeObj)) {
            userRepository.findById(senderId).ifPresent(caller -> {
                signal.putIfAbsent("callerName", caller.getDisplayName() != null && !caller.getDisplayName().isBlank()
                        ? caller.getDisplayName() : caller.getUsername());
                signal.putIfAbsent("callerUsername", caller.getUsername());
                signal.putIfAbsent("callerAvatarUrl", caller.getAvatarUrl());
            });
        }

        CopyOnWriteArrayList<Map<String, Object>> convBuffer = recentCallSignalsByConv
                .computeIfAbsent(conversationIdValue, k -> new CopyOnWriteArrayList<>());
        convBuffer.removeIf(item -> {
            Object tsObj = item.get("serverTimestamp");
            long ts = tsObj instanceof Number ? ((Number) tsObj).longValue() : 0L;
            return now - ts > CALL_SIGNAL_TTL_MS;
        });
        convBuffer.add(new HashMap<>(signal));
        while (convBuffer.size() > MAX_BUFFERED_SIGNALS_PER_CONV) {
            convBuffer.remove(0);
        }

        if ("call-end".equals(callTypeObj)) {
            String callId = signal.get("callId") != null ? String.valueOf(signal.get("callId")) : null;
            if (callId == null || endedCallIds.putIfAbsent(callId, Boolean.TRUE) == null) {
                persistCallLog(conversationIdValue, senderId, signal);
            }
        }
        messagingTemplate.convertAndSend(
                "/topic/conversation." + conversationIdValue,
                signal);
        messagingTemplate.convertAndSend(
                "/topic/user." + otherUserId + ".calls",
                signal);
        return signal;
    }

    private void persistCallLog(long conversationId, Long senderId, Map<String, Object> signal) {
        try {
            Map<String, Object> callLog = new HashMap<>();
            callLog.put("type", "call");
            callLog.put("callId", signal.getOrDefault("callId", "unknown"));
            callLog.put("mediaType", signal.getOrDefault("mediaType", "voice"));
            callLog.put("status", signal.getOrDefault("status", "missed"));
            if (signal.containsKey("callerId") && signal.get("callerId") != null) {
                callLog.put("callerId", signal.get("callerId"));
            } else {
                callLog.put("callerId", senderId);
            }

            Message saved = messageRepository.save(
                    new Message(conversationId, senderId, objectMapper.writeValueAsString(callLog)));
            messagingTemplate.convertAndSend(
                    "/topic/conversation." + conversationId,
                    new MessageDto(saved));
        } catch (Exception error) {
            throw new RuntimeException("Unable to save call history", error);
        }
    }

    @MessageMapping("/presence.status")
    public void updatePresenceStatus(Map<String, Object> payload, Principal principal) {
        if (principal == null || principal.getName() == null) {
            return;
        }
        Long senderId = resolveSenderId(principal.getName());
        String status = (String) payload.getOrDefault("status", "online");
        WebSocketEventListener.setUserCustomStatus(senderId, status);

        User user = userRepository.findById(senderId).orElse(null);
        boolean isGoingOffline = "offline".equalsIgnoreCase(status);
        java.time.LocalDateTime utcNow = java.time.LocalDateTime.now(java.time.ZoneOffset.UTC);
        if (user != null) {
            user.setCustomStatus(status);
            user.setLastSeen(utcNow);
            userRepository.save(user);
        }

        Map<String, Object> event = new HashMap<>();
        event.put("userId", senderId);
        event.put("username", principal.getName());
        event.put("status", status);
        event.put("lastSeen", isGoingOffline ? utcNow.toInstant(java.time.ZoneOffset.UTC).toEpochMilli() : null);
        event.put("online", !isGoingOffline);

        messagingTemplate.convertAndSend("/topic/presence", event);
    }

    @MessageMapping("/presence.get")
    public void getPresenceList(Principal principal) {
        messagingTemplate.convertAndSend("/topic/presence.list", WebSocketEventListener.getUserStatuses());
    }

    // REST fallback
    @PostMapping("/messages/send")
    public ResponseEntity<?> sendViaRest(@RequestBody SendMessageRequest request, Authentication auth) {
        Long senderId = resolveSenderId(auth.getName());
        return ResponseEntity.ok(persistAndBroadcast(request, senderId));
    }
}
