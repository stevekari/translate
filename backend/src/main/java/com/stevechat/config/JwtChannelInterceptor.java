package com.stevechat.config;

import com.stevechat.security.JwtUtil;
import com.stevechat.entity.Conversation;
import com.stevechat.entity.User;
import com.stevechat.repository.ConversationRepository;
import com.stevechat.repository.UserRepository;
import org.springframework.lang.NonNull;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;

import java.security.Principal;

/**
 * Reads the JWT sent in the STOMP CONNECT frame's "Authorization" header
 * and attaches it as the session Principal, so @MessageMapping methods
 * can use Principal to know who is sending the message.
 */
@Component
public class JwtChannelInterceptor implements ChannelInterceptor {

    private final JwtUtil jwtUtil;
    private final UserRepository userRepository;
    private final ConversationRepository conversationRepository;

    public JwtChannelInterceptor(JwtUtil jwtUtil, UserRepository userRepository, ConversationRepository conversationRepository) {
        this.jwtUtil = jwtUtil;
        this.userRepository = userRepository;
        this.conversationRepository = conversationRepository;
    }

    @Override
    public Message<?> preSend(@NonNull Message<?> message, @NonNull MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);

        if (accessor != null && StompCommand.CONNECT.equals(accessor.getCommand())) {
            String authHeader = accessor.getFirstNativeHeader("Authorization");
            if (authHeader == null || authHeader.isBlank()) {
                authHeader = accessor.getFirstNativeHeader("authorization");
            }

            String token = null;
            if (authHeader != null && authHeader.regionMatches(true, 0, "Bearer ", 0, 7)) {
                token = authHeader.substring(7).trim();
            } else if (authHeader != null && !authHeader.isBlank()) {
                token = authHeader.trim();
            } else {
                String rawTokenHeader = accessor.getFirstNativeHeader("token");
                if (rawTokenHeader != null && !rawTokenHeader.isBlank()) {
                    token = rawTokenHeader.trim();
                }
            }

            if (token == null || token.isBlank() || !jwtUtil.isTokenValid(token)) {
                throw new AccessDeniedException("A valid GioStex JWT is required for WebSocket connections.");
            }

            String username = jwtUtil.extractUsername(token);
            if (username == null || username.isBlank() || userRepository.findByUsername(username).isEmpty()) {
                throw new AccessDeniedException("WebSocket account could not be verified.");
            }

            Principal principal = new UsernamePasswordAuthenticationToken(username, null, java.util.List.of());
            accessor.setUser(principal);
        }

        if (accessor != null && StompCommand.SUBSCRIBE.equals(accessor.getCommand())) {
            Principal principal = accessor.getUser();
            String destination = accessor.getDestination();
            if (principal == null || destination == null || !destination.startsWith("/topic/")) {
                throw new AccessDeniedException("Authenticated topic subscription required.");
            }

            User subscriber = userRepository.findByUsername(principal.getName())
                    .orElseThrow(() -> new AccessDeniedException("Account not found."));

            if (destination.startsWith("/topic/user.")) {
                String suffix = destination.substring("/topic/user.".length());
                String userIdPart = suffix.split("\\.", 2)[0];
                try {
                    if (!subscriber.getId().equals(Long.valueOf(userIdPart))) {
                        throw new AccessDeniedException("You cannot subscribe to another user's private stream.");
                    }
                } catch (NumberFormatException ex) {
                    throw new AccessDeniedException("Invalid private user topic.");
                }
            } else if (destination.startsWith("/topic/conversation.")) {
                String suffix = destination.substring("/topic/conversation.".length());
                String conversationIdPart = suffix.split("\\.", 2)[0];
                try {
                    Long conversationId = Long.valueOf(conversationIdPart);
                    Conversation conversation = conversationRepository.findById(conversationId)
                            .orElseThrow(() -> new AccessDeniedException("Conversation not found."));
                    if (!subscriber.getId().equals(conversation.getUserAId())
                            && !subscriber.getId().equals(conversation.getUserBId())) {
                        throw new AccessDeniedException("You are not a participant in this conversation.");
                    }
                } catch (NumberFormatException ex) {
                    throw new AccessDeniedException("Invalid conversation topic.");
                }
            }
        }

        return message;
    }
}
