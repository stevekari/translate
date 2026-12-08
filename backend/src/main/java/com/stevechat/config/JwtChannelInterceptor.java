package com.stevechat.config;

import com.stevechat.security.JwtUtil;
import org.springframework.lang.NonNull;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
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

    public JwtChannelInterceptor(JwtUtil jwtUtil) {
        this.jwtUtil = jwtUtil;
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

            if (token != null && !token.isEmpty() && jwtUtil.isTokenValid(token)) {
                String username = jwtUtil.extractUsername(token);
                Principal principal = new UsernamePasswordAuthenticationToken(username, null, null);
                accessor.setUser(principal);
            }
        }

        return message;
    }
}
