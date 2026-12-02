package com.stevechat.service;

import com.stevechat.entity.PasswordResetCode;
import com.stevechat.entity.User;
import com.stevechat.repository.PasswordResetCodeRepository;
import com.stevechat.repository.UserRepository;
import com.stevechat.security.PasswordValidator;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PasswordRecoveryService {
    private static final String REQUEST_MESSAGE = "If an account exists for that email, a recovery code has been sent.";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserRepository userRepository;
    private final PasswordResetCodeRepository resetCodeRepository;
    private final PasswordEncoder passwordEncoder;
    private final PasswordValidator passwordValidator;
    private final JavaMailSender mailSender;

    @Value("${spring.mail.host:}")
    private String mailHost;

    @Value("${app.mail.from:no-reply@gios.chat}")
    private String fromAddress;

    public PasswordRecoveryService(UserRepository userRepository,
                                   PasswordResetCodeRepository resetCodeRepository,
                                   PasswordEncoder passwordEncoder,
                                   PasswordValidator passwordValidator,
                                   JavaMailSender mailSender) {
        this.userRepository = userRepository;
        this.resetCodeRepository = resetCodeRepository;
        this.passwordEncoder = passwordEncoder;
        this.passwordValidator = passwordValidator;
        this.mailSender = mailSender;
    }

    @Transactional
    public String sendCode(String rawEmail) {
        String email = normalizeEmail(rawEmail);
        if (mailHost == null || mailHost.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Password recovery email is not configured. Please contact support.");
        }

        User user = userRepository.findByEmail(email).orElse(null);
        if (user == null) return REQUEST_MESSAGE;

        LocalDateTime now = LocalDateTime.now();
        PasswordResetCode reset = resetCodeRepository.findById(email).orElse(null);
        if (reset != null && reset.getSentAt().isAfter(now.minusSeconds(60))) {
            return REQUEST_MESSAGE;
        }

        String code = String.format(Locale.ROOT, "%06d", RANDOM.nextInt(1_000_000));
        if (reset == null) {
            reset = new PasswordResetCode(email, passwordEncoder.encode(code), now.plusMinutes(10), now);
        } else {
            reset.setCodeHash(passwordEncoder.encode(code));
            reset.setExpiresAt(now.plusMinutes(10));
            reset.setSentAt(now);
            reset.setFailedAttempts(0);
        }
        resetCodeRepository.save(reset);

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(fromAddress);
        message.setTo(email);
        message.setSubject("Your GioStex password recovery code");
        message.setText("Your password recovery code is " + code
                + ". It expires in 10 minutes. If you did not request this, you can ignore this email.");
        mailSender.send(message);
        return REQUEST_MESSAGE;
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void resetPassword(String rawEmail, String rawCode, String newPassword) {
        String email = normalizeEmail(rawEmail);
        if (rawCode == null || !rawCode.matches("\\d{6}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter the 6-digit recovery code.");
        }

        PasswordResetCode reset = resetCodeRepository.findById(email)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "The recovery code is invalid or expired. Request a new code."));
        if (reset.getExpiresAt().isBefore(LocalDateTime.now())) {
            resetCodeRepository.delete(reset);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "The recovery code is invalid or expired. Request a new code.");
        }
        if (reset.getFailedAttempts() >= 5) {
            resetCodeRepository.delete(reset);
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many incorrect codes. Request a new recovery code.");
        }
        if (!passwordEncoder.matches(rawCode, reset.getCodeHash())) {
            reset.setFailedAttempts(reset.getFailedAttempts() + 1);
            resetCodeRepository.save(reset);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The recovery code is incorrect.");
        }

        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "The recovery code is invalid or expired. Request a new code."));
        try {
            passwordValidator.validate(newPassword, user.getUsername(), user.getEmail());
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage());
        }

        user.setPassword(passwordEncoder.encode(newPassword));
        userRepository.save(user);
        resetCodeRepository.delete(reset);
    }

    private String normalizeEmail(String rawEmail) {
        if (rawEmail == null || !rawEmail.trim().matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid email address.");
        }
        return rawEmail.trim().toLowerCase(Locale.ROOT);
    }
}
