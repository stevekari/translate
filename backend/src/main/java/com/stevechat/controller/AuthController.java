package com.stevechat.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.stevechat.dto.AuthRequest;
import com.stevechat.dto.AuthResponse;
import com.stevechat.dto.GoogleAuthRequest;
import com.stevechat.dto.RegisterRequest;
import com.stevechat.dto.UserDto;
import com.stevechat.entity.DeletedAccount;
import com.stevechat.entity.User;
import com.stevechat.repository.DeletedAccountRepository;
import com.stevechat.repository.UserRepository;
import com.stevechat.security.JwtUtil;
import com.stevechat.service.FirebaseTokenVerifierService;
import com.stevechat.service.PasswordRecoveryService;
import com.stevechat.service.SupabaseService;
import io.jsonwebtoken.Claims;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping({"/auth", "/api/auth", "/api"})
@CrossOrigin(origins = "*", allowedHeaders = "*")
public class AuthController {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;
    private final com.stevechat.security.PasswordValidator passwordValidator;
    private final com.stevechat.security.LoginAttemptService loginAttemptService;
    private final DeletedAccountRepository deletedAccountRepository;
    private final PasswordRecoveryService passwordRecoveryService;
    private final SupabaseService supabaseService;
    private final FirebaseTokenVerifierService firebaseTokenVerifierService;
    private final SimpMessagingTemplate messagingTemplate;

    @Autowired
    public AuthController(UserRepository userRepository,
                          PasswordEncoder passwordEncoder,
                          JwtUtil jwtUtil,
                          com.stevechat.security.PasswordValidator passwordValidator,
                          com.stevechat.security.LoginAttemptService loginAttemptService,
                          DeletedAccountRepository deletedAccountRepository,
                          PasswordRecoveryService passwordRecoveryService,
                          SupabaseService supabaseService,
                          FirebaseTokenVerifierService firebaseTokenVerifierService,
                          SimpMessagingTemplate messagingTemplate) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtUtil = jwtUtil;
        this.passwordValidator = passwordValidator;
        this.loginAttemptService = loginAttemptService;
        this.deletedAccountRepository = deletedAccountRepository;
        this.passwordRecoveryService = passwordRecoveryService;
        this.supabaseService = supabaseService;
        this.firebaseTokenVerifierService = firebaseTokenVerifierService;
        this.messagingTemplate = messagingTemplate;
    }

    private void broadcastNewRegisteredUser(User newUser) {
        if (messagingTemplate == null || newUser == null || newUser.getId() == null) return;
        try {
            UserDto publicDto = UserDto.forPublic(newUser);
            publicDto.setNewMember(true);
            publicDto.setRelationshipStatus("NONE");
            Map<String, Object> payload = new HashMap<>();
            payload.put("type", "NEW_USER_REGISTERED");
            payload.put("user", publicDto);
            messagingTemplate.convertAndSend("/topic/users.registered", payload);
        } catch (Exception ignored) {}
    }

    @GetMapping({"/health", "/status"})
    public ResponseEntity<Map<String, Object>> health() {
        Map<String, Object> status = new HashMap<>();
        status.put("status", "UP");
        status.put("timestamp", System.currentTimeMillis());
        if (supabaseService != null) {
            status.put("supabase", supabaseService.getPublicStatus());
        }
        return ResponseEntity.ok(status);
    }

    @PostMapping({"/firebase-login", "/auth/firebase-login"})
    public ResponseEntity<?> firebaseLogin(@RequestBody Map<String, String> request) {
        String idToken = request != null ? request.get("idToken") : null;
        String rawPassword = request != null ? request.get("password") : null;
        Claims claims = firebaseTokenVerifierService.verifyIdToken(idToken);
        if (claims == null) {
            return ResponseEntity.status(401).body(Map.of("message", "Invalid or expired Firebase authentication token."));
        }

        String email = claims.get("email", String.class);
        if (email == null || email.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("message", "Firebase account has no verified email address."));
        }
        String cleanEmail = email.trim().toLowerCase();

        User user = userRepository.findByEmail(cleanEmail).orElse(null);
        boolean isBrandNewFirebaseUser = (user == null);
        if (user == null) {
            String name = claims.get("name", String.class);
            String baseUsername = (name != null && !name.isBlank())
                    ? name.trim().replaceAll("[^a-zA-Z0-9_]", "").toLowerCase()
                    : cleanEmail.split("@")[0].replaceAll("[^a-zA-Z0-9_]", "").toLowerCase();
            if (baseUsername.isBlank()) baseUsername = "user";

            String candidate = baseUsername;
            int counter = 1;
            while (userRepository.existsByUsername(candidate)) {
                candidate = baseUsername + counter++;
            }

            String encodedPwd = passwordEncoder.encode(
                    rawPassword != null && !rawPassword.isBlank() ? rawPassword : UUID.randomUUID().toString()
            );
            user = new User(candidate, cleanEmail, encodedPwd);
            if (name != null && !name.isBlank()) user.setDisplayName(name.trim());
            user.setAutoTranslate(true);
            user.setAuthProvider("firebase");
        } else if (rawPassword != null && !rawPassword.isBlank()) {
            user.setPassword(passwordEncoder.encode(rawPassword));
        }

        user.setLastSeen(LocalDateTime.now());
        user = userRepository.save(user);
        if (isBrandNewFirebaseUser) {
            broadcastNewRegisteredUser(user);
        }

        String token = jwtUtil.generateToken(user.getUsername());
        AuthResponse authResponse = new AuthResponse(token, user.getId(), user.getUsername(), user.getAvatarUrl(), user.getEmail(), user.getAuthProvider());
        authResponse.setDisplayName(user.getDisplayName());
        return ResponseEntity.ok(authResponse);
    }

    @PostMapping({"/firebase-recover", "/auth/firebase-recover"})
    public ResponseEntity<?> firebaseRecover(@RequestBody Map<String, String> request) {
        String idToken = request != null ? request.get("idToken") : null;
        String newPassword = request != null ? request.get("newPassword") : null;
        Claims claims = firebaseTokenVerifierService.verifyIdToken(idToken);
        if (claims == null) {
            return ResponseEntity.status(401).body(Map.of("message", "Invalid or expired Firebase verification."));
        }

        String verifiedPhone = claims.get("phone_number", String.class);
        String verifiedEmail = claims.get("email", String.class);
        Boolean emailVerified = claims.get("email_verified", Boolean.class);

        User user = null;
        if (verifiedEmail != null && !verifiedEmail.isBlank() && Boolean.TRUE.equals(emailVerified)) {
            user = userRepository.findByEmail(verifiedEmail.trim().toLowerCase()).orElse(null);
        }
        if (user == null && verifiedPhone != null && !verifiedPhone.isBlank()) {
            user = userRepository.findByPhoneNumber(verifiedPhone.trim()).orElse(null);
        }
        if (user == null) {
            return ResponseEntity.status(404).body(Map.of("message", "No GioStex account is linked to this verified Firebase email or phone number."));
        }

        try {
            passwordValidator.validate(newPassword, user.getUsername(), user.getEmail());
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("message", ex.getMessage()));
        }

        user.setPassword(passwordEncoder.encode(newPassword));
        userRepository.save(user);
        return ResponseEntity.ok(Map.of("message", "Your password has been updated via Firebase verification. You can now sign in."));
    }

    @PostMapping({"/supabase", "/auth/supabase"})
    public ResponseEntity<?> supabaseAuth(@RequestBody Map<String, String> request) {
        if (supabaseService == null || !supabaseService.isConfigured()) {
            return ResponseEntity.status(503).body(Map.of("error", "Supabase is not configured on the backend"));
        }
        String accessToken = request != null ? request.get("accessToken") : null;
        if (accessToken == null || accessToken.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Supabase accessToken is required"));
        }
        JsonNode sbUser = supabaseService.verifyAccessToken(accessToken);
        if (sbUser == null || !sbUser.hasNonNull("email")) {
            return ResponseEntity.status(401).body(Map.of("error", "Invalid or expired Supabase session"));
        }

        String email = sbUser.get("email").asText("").trim().toLowerCase();
        JsonNode metadata = sbUser.path("user_metadata");
        String displayName = metadata.path("full_name").asText(metadata.path("name").asText("")).trim();
        String photoUrl = metadata.path("avatar_url").asText(metadata.path("picture").asText("")).trim();

        User user = userRepository.findByEmail(email).orElse(null);
        boolean wasDeleted = false;
        String welcomeBackMsg = null;
        String deletedAtStr = null;

        if (user == null) {
            java.util.Optional<DeletedAccount> previouslyDeletedOpt = deletedAccountRepository.findTopByEmailOrderByDeletedAtDesc(email);
            if (previouslyDeletedOpt.isPresent()) {
                wasDeleted = true;
                DeletedAccount da = previouslyDeletedOpt.get();
                da.setLastReRegisteredAt(LocalDateTime.now());
                da.setReRegistrationCount(da.getReRegistrationCount() != null ? da.getReRegistrationCount() + 1 : 1);
                deletedAccountRepository.save(da);
                deletedAtStr = da.getDeletedAt() != null ? da.getDeletedAt().toString() : null;
                welcomeBackMsg = "Welcome back to GioStex! We detected you previously had an account with us that was deleted. We are glad to have you back!";
            }

            String baseUsername = !displayName.isBlank()
                    ? displayName.replaceAll("[^a-zA-Z0-9_]", "").toLowerCase()
                    : email.split("@")[0].replaceAll("[^a-zA-Z0-9_]", "").toLowerCase();
            if (baseUsername.isBlank()) baseUsername = "user";

            String candidateUsername = baseUsername;
            int counter = 1;
            while (userRepository.existsByUsername(candidateUsername)) {
                candidateUsername = baseUsername + counter++;
            }

            user = new User(candidateUsername, email, passwordEncoder.encode(UUID.randomUUID().toString()));
            if (!displayName.isBlank()) user.setDisplayName(displayName);
            if (!photoUrl.isBlank()) {
                user.setAvatarUrl(photoUrl.length() > 2000 ? photoUrl.substring(0, 2000) : photoUrl);
            }
            user.setAutoTranslate(true);
            user.setPreviouslyDeleted(wasDeleted);
            user.setAuthProvider("supabase");
            user = userRepository.save(user);
            broadcastNewRegisteredUser(user);
        } else {
            user.setLastSeen(LocalDateTime.now());
            user = userRepository.save(user);
        }

        String token = jwtUtil.generateToken(user.getUsername());
        AuthResponse authResponse = new AuthResponse(token, user.getId(), user.getUsername(), user.getAvatarUrl(), user.getEmail(), user.getAuthProvider());
        authResponse.setDisplayName(user.getDisplayName());
        authResponse.setPreviouslyDeleted(wasDeleted);
        authResponse.setWelcomeBackMessage(welcomeBackMsg);
        authResponse.setPreviousDeletedAt(deletedAtStr);
        return ResponseEntity.ok(authResponse);
    }

    @PostMapping("/password-reset/request")
    public ResponseEntity<?> requestPasswordReset(@RequestBody Map<String, String> request) {
        try {
            String target = request != null
                    ? (request.get("email") != null ? request.get("email") : request.get("identifier"))
                    : null;
            return ResponseEntity.ok(Map.of("message", passwordRecoveryService.sendCode(target)));
        } catch (ResponseStatusException ex) {
            return ResponseEntity.status(ex.getStatusCode())
                    .body(Map.of("message", ex.getReason() != null ? ex.getReason() : "Could not send recovery code."));
        }
    }

    @PostMapping("/password-reset/confirm")
    public ResponseEntity<?> confirmPasswordReset(@RequestBody Map<String, String> request) {
        try {
            String target = request != null
                    ? (request.get("email") != null ? request.get("email") : request.get("identifier"))
                    : null;
            String code = request != null ? request.get("code") : null;
            String newPassword = request != null ? request.get("newPassword") : null;
            passwordRecoveryService.resetPassword(target, code, newPassword);
            return ResponseEntity.ok(Map.of("message", "Your password has been updated. You can now sign in."));
        } catch (ResponseStatusException ex) {
            return ResponseEntity.status(ex.getStatusCode())
                    .body(Map.of("message", ex.getReason() != null ? ex.getReason() : "Could not reset password."));
        }
    }

    @GetMapping({"/check-deleted", "/status/check-deleted"})
    public ResponseEntity<?> checkDeleted(@RequestParam(required = false) String email,
                                          @RequestParam(required = false) String username) {
        String cleanEmail = email != null ? email.trim().toLowerCase() : null;
        String cleanUsername = username != null ? username.trim() : null;

        java.util.Optional<DeletedAccount> match = java.util.Optional.empty();
        if (cleanEmail != null && !cleanEmail.isBlank()) {
            match = deletedAccountRepository.findTopByEmailOrderByDeletedAtDesc(cleanEmail);
        }
        if (match.isEmpty() && cleanUsername != null && !cleanUsername.isBlank()) {
            match = deletedAccountRepository.findTopByUsernameOrderByDeletedAtDesc(cleanUsername);
        }

        if (match.isPresent()) {
            DeletedAccount da = match.get();
            Map<String, Object> resp = new HashMap<>();
            resp.put("previouslyDeleted", true);
            resp.put("email", da.getEmail());
            resp.put("username", da.getUsername());
            resp.put("deletedAt", da.getDeletedAt() != null ? da.getDeletedAt().toString() : null);
            resp.put("message", "Welcome back! An account with this email/username was previously deleted on "
                    + (da.getDeletedAt() != null ? da.getDeletedAt().toLocalDate().toString() : "a previous date")
                    + ". You can re-register anytime with a fresh account.");
            return ResponseEntity.ok(resp);
        }

        return ResponseEntity.ok(Map.of("previouslyDeleted", false));
    }

    @PostMapping({"/register", "/auth/register"})
    public ResponseEntity<?> register(@RequestBody RegisterRequest request) {
        if (request.getUsername() == null || request.getUsername().trim().isBlank()) {
            return ResponseEntity.badRequest().body("Username cannot be empty");
        }
        if (request.getEmail() == null || request.getEmail().trim().isBlank()) {
            return ResponseEntity.badRequest().body("Email cannot be empty");
        }
        if (userRepository.existsByUsername(request.getUsername().trim())) {
            return ResponseEntity.badRequest().body("Username is already taken");
        }
        if (userRepository.existsByEmail(request.getEmail().trim().toLowerCase())) {
            return ResponseEntity.badRequest().body("Email is already registered");
        }

        try {
            passwordValidator.validate(request.getPassword(), request.getUsername().trim(), request.getEmail().trim());
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(ex.getMessage());
        }

        String email = request.getEmail().trim().toLowerCase();
        String username = request.getUsername().trim();

        // Detect if person previously had an account that was deleted
        java.util.Optional<DeletedAccount> previouslyDeletedOpt = deletedAccountRepository.findTopByEmailOrderByDeletedAtDesc(email);
        if (previouslyDeletedOpt.isEmpty()) {
            previouslyDeletedOpt = deletedAccountRepository.findTopByUsernameOrderByDeletedAtDesc(username);
        }

        boolean wasDeleted = previouslyDeletedOpt.isPresent();
        String welcomeBackMsg = null;
        String deletedAtStr = null;

        if (wasDeleted) {
            DeletedAccount da = previouslyDeletedOpt.get();
            da.setLastReRegisteredAt(LocalDateTime.now());
            da.setReRegistrationCount(da.getReRegistrationCount() != null ? da.getReRegistrationCount() + 1 : 1);
            deletedAccountRepository.save(da);
            deletedAtStr = da.getDeletedAt() != null ? da.getDeletedAt().toString() : null;
            welcomeBackMsg = "Welcome back to GioStex! We detected you previously had an account with us that was deleted. We are glad to have you back!";
            System.out.println("[RE-REGISTER DETECTED] Person with email " + email + " (username @" + username
                    + ") previously deleted account on " + deletedAtStr + " and has now re-registered!");
        }

        User user = new User(
                username,
                email,
                passwordEncoder.encode(request.getPassword())
        );
        String displayName = request.getDisplayName() != null && !request.getDisplayName().trim().isBlank()
                ? request.getDisplayName().trim()
                : username;
        user.setDisplayName(displayName);

        if (request.getAvatarUrl() != null && !request.getAvatarUrl().trim().isBlank()) {
            String avatarUrl = request.getAvatarUrl().trim();
            if (avatarUrl.length() > 2000) {
                avatarUrl = avatarUrl.substring(0, 2000);
            }
            user.setAvatarUrl(avatarUrl);
        }

        if (request.getPhoneNumber() != null && !request.getPhoneNumber().trim().isBlank()) {
            String cleanedPhone = request.getPhoneNumber().trim().replaceAll("[\\s\\-()]", "");
            if (cleanedPhone.matches("^\\+?[0-9]{7,18}$")) {
                user.setPhoneNumber(cleanedPhone.startsWith("+") ? cleanedPhone : "+" + cleanedPhone);
            }
        }

        if (request.getBirthDate() != null && request.getBirthDate().trim().matches("^\\d{4}-\\d{2}-\\d{2}$")) {
            user.setBirthDate(request.getBirthDate().trim());
        }

        user.setAutoTranslate(true);
        user.setPreviouslyDeleted(wasDeleted);
        user = userRepository.save(user);
        broadcastNewRegisteredUser(user);

        String token = jwtUtil.generateToken(user.getUsername());
        AuthResponse authResponse = new AuthResponse(token, user.getId(), user.getUsername(), user.getAvatarUrl(), user.getEmail(), user.getAuthProvider());
        authResponse.setDisplayName(user.getDisplayName());
        authResponse.setPreviouslyDeleted(wasDeleted);
        authResponse.setWelcomeBackMessage(welcomeBackMsg);
        authResponse.setPreviousDeletedAt(deletedAtStr);
        return ResponseEntity.ok(authResponse);
    }

    @PostMapping({"/login", "/auth/login"})
    public ResponseEntity<?> login(@RequestBody AuthRequest request) {
        String username = request.getUsername() != null ? request.getUsername().trim() : "";

        if (loginAttemptService.isBlocked(username)) {
            long remainingMinutes = loginAttemptService.getRemainingLockMinutes(username);
            return ResponseEntity.status(429).body(
                    "Security Lockout: Account temporarily locked due to multiple failed login attempts. Try again in "
                            + remainingMinutes + " minute" + (remainingMinutes == 1 ? "" : "s") + " to protect against unauthorized access."
            );
        }

        User user = userRepository.findByUsername(username)
                .or(() -> username.contains("@")
                        ? userRepository.findByEmail(username.toLowerCase())
                        : java.util.Optional.empty())
                .orElse(null);

        if (user == null || !passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            loginAttemptService.loginFailed(username);
            if (loginAttemptService.isBlocked(username)) {
                long remainingMinutes = loginAttemptService.getRemainingLockMinutes(username);
                return ResponseEntity.status(429).body(
                        "Security Lockout Activated: 5 consecutive failed login attempts reached. Account locked for "
                                + remainingMinutes + " minutes to block hacker intrusions."
                );
            }
            int remaining = loginAttemptService.getRemainingAttempts(username);
            return ResponseEntity.status(401).body(
                    "Invalid username or password. " + remaining + " attempt" + (remaining == 1 ? "" : "s")
                            + " remaining before account security lockout."
            );
        }

        // Reset failed login attempts on successful authentication
        loginAttemptService.loginSucceeded(username);

        user.setLastSeen(LocalDateTime.now());
        userRepository.save(user);

        String token = jwtUtil.generateToken(user.getUsername());
        AuthResponse authResponse = new AuthResponse(token, user.getId(), user.getUsername(), user.getAvatarUrl(), user.getEmail(), user.getAuthProvider());
        authResponse.setDisplayName(user.getDisplayName());
        return ResponseEntity.ok(authResponse);
    }

    @PostMapping({"/google", "/auth/google", "/login/google"})
    public ResponseEntity<?> googleAuth(@RequestBody GoogleAuthRequest request) {
        if (request.getEmail() == null || request.getEmail().trim().isBlank()) {
            return ResponseEntity.badRequest().body("Email is required for Google authentication");
        }

        String email = request.getEmail().trim().toLowerCase();
        User user = userRepository.findByEmail(email).orElse(null);

        boolean wasDeleted = false;
        String welcomeBackMsg = null;
        String deletedAtStr = null;

        if (user == null) {
            // Check if this Google user previously had an account and deleted it
            java.util.Optional<DeletedAccount> previouslyDeletedOpt = deletedAccountRepository.findTopByEmailOrderByDeletedAtDesc(email);
            if (previouslyDeletedOpt.isPresent()) {
                wasDeleted = true;
                DeletedAccount da = previouslyDeletedOpt.get();
                da.setLastReRegisteredAt(LocalDateTime.now());
                da.setReRegistrationCount(da.getReRegistrationCount() != null ? da.getReRegistrationCount() + 1 : 1);
                deletedAccountRepository.save(da);
                deletedAtStr = da.getDeletedAt() != null ? da.getDeletedAt().toString() : null;
                welcomeBackMsg = "Welcome back to GioStex! We detected you previously had an account with us that was deleted. We are glad to have you back!";
                System.out.println("[RE-REGISTER DETECTED Google] Person with email " + email
                        + " previously deleted account on " + deletedAtStr + " and has now re-registered!");
            }

            // Generate clean unique username based on display name or email prefix
            String baseUsername = (request.getDisplayName() != null && !request.getDisplayName().trim().isBlank())
                    ? request.getDisplayName().trim().replaceAll("[^a-zA-Z0-9_]", "").toLowerCase()
                    : email.split("@")[0].replaceAll("[^a-zA-Z0-9_]", "").toLowerCase();

            if (baseUsername.isBlank()) {
                baseUsername = "user";
            }

            String candidateUsername = baseUsername;
            int counter = 1;
            while (userRepository.existsByUsername(candidateUsername)) {
                candidateUsername = baseUsername + counter;
                counter++;
            }

            user = new User(
                    candidateUsername,
                    email,
                    passwordEncoder.encode(UUID.randomUUID().toString())
            );

            String photoUrl = request.getPhotoUrl() != null ? request.getPhotoUrl().trim() : null;
            if (photoUrl != null && photoUrl.length() > 2000) {
                photoUrl = photoUrl.substring(0, 2000);
            }

            if (request.getDisplayName() != null && !request.getDisplayName().trim().isBlank()) {
                user.setDisplayName(request.getDisplayName().trim());
            }
            if (photoUrl != null && !photoUrl.isBlank()) {
                user.setAvatarUrl(photoUrl);
            }

            user.setAutoTranslate(true);
            user.setPreviouslyDeleted(wasDeleted);
            user.setAuthProvider("google");
            user = userRepository.save(user);
            broadcastNewRegisteredUser(user);
        } else {
            String photoUrl = request.getPhotoUrl() != null ? request.getPhotoUrl().trim() : null;
            if (photoUrl != null && photoUrl.length() > 2000) {
                photoUrl = photoUrl.substring(0, 2000);
            }

            boolean updated = false;
            if (!"google".equalsIgnoreCase(user.getAuthProvider())) {
                user.setAuthProvider("google");
                updated = true;
            }
            if ((user.getAvatarUrl() == null || user.getAvatarUrl().isBlank()) && photoUrl != null && !photoUrl.isBlank()) {
                user.setAvatarUrl(photoUrl);
                updated = true;
            }
            if ((user.getDisplayName() == null || user.getDisplayName().isBlank()) && request.getDisplayName() != null && !request.getDisplayName().isBlank()) {
                user.setDisplayName(request.getDisplayName().trim());
                updated = true;
            }
            user.setLastSeen(LocalDateTime.now());
            user = userRepository.save(user);
        }

        String token = jwtUtil.generateToken(user.getUsername());
        AuthResponse authResponse = new AuthResponse(token, user.getId(), user.getUsername(), user.getAvatarUrl(), user.getEmail(), "google");
        authResponse.setDisplayName(user.getDisplayName());
        authResponse.setPreviouslyDeleted(wasDeleted);
        authResponse.setWelcomeBackMessage(welcomeBackMsg);
        authResponse.setPreviousDeletedAt(deletedAtStr);
        return ResponseEntity.ok(authResponse);
    }
}
