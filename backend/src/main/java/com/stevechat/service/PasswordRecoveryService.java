package com.stevechat.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.stevechat.entity.PasswordResetCode;
import com.stevechat.entity.User;
import com.stevechat.repository.PasswordResetCodeRepository;
import com.stevechat.repository.UserRepository;
import com.stevechat.security.PasswordValidator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;

@Service
public class PasswordRecoveryService {
    private static final Logger log = LoggerFactory.getLogger(PasswordRecoveryService.class);
    private static final String EMAIL_SENT_MESSAGE = "If an account exists for that email, a 6-digit recovery code has been sent.";
    private static final String SMS_SENT_MESSAGE = "If an account exists for that phone number, a 6-digit SMS recovery code has been sent.";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserRepository userRepository;
    private final PasswordResetCodeRepository resetCodeRepository;
    private final PasswordEncoder passwordEncoder;
    private final PasswordValidator passwordValidator;
    private final JavaMailSender defaultMailSender;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final Map<String, String> envFallbackMap = new HashMap<>();

    @Value("${spring.mail.host:}")
    private String mailHostProp;

    @Value("${spring.mail.port:587}")
    private int mailPortProp;

    @Value("${spring.mail.username:}")
    private String mailUsernameProp;

    @Value("${spring.mail.password:}")
    private String mailPasswordProp;

    @Value("${app.mail.from:}")
    private String fromAddressProp;

    @Value("${resend.api.key:}")
    private String resendApiKeyProp;

    @Value("${brevo.api.key:}")
    private String brevoApiKeyProp;

    @Value("${twilio.account.sid:}")
    private String twilioSidProp;

    @Value("${twilio.auth.token:}")
    private String twilioTokenProp;

    @Value("${twilio.from.number:}")
    private String twilioFromProp;

    @Autowired
    public PasswordRecoveryService(UserRepository userRepository,
                                   PasswordResetCodeRepository resetCodeRepository,
                                   PasswordEncoder passwordEncoder,
                                   PasswordValidator passwordValidator,
                                   @Autowired(required = false) JavaMailSender defaultMailSender,
                                   ObjectMapper objectMapper) {
        this.userRepository = userRepository;
        this.resetCodeRepository = resetCodeRepository;
        this.passwordEncoder = passwordEncoder;
        this.passwordValidator = passwordValidator;
        this.defaultMailSender = defaultMailSender;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
        loadLocalEnvFile();
    }

    private void loadLocalEnvFile() {
        String[] candidatePaths = {
                "translate/backend/.env",
                "backend/.env",
                ".env",
                "../backend/.env"
        };
        for (String path : candidatePaths) {
            File file = new File(path);
            if (file.exists() && file.isFile()) {
                try (BufferedReader br = new BufferedReader(new FileReader(file, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) {
                        line = line.trim();
                        if (line.isEmpty() || line.startsWith("#")) continue;
                        int idx = line.indexOf('=');
                        if (idx > 0) {
                            String k = line.substring(0, idx).trim();
                            String v = line.substring(idx + 1).trim();
                            if ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("'") && v.endsWith("'"))) {
                                v = v.substring(1, v.length() - 1);
                            }
                            envFallbackMap.put(k, v);
                        }
                    }
                    break;
                } catch (Exception e) {
                    log.debug("Could not read env file {}: {}", path, e.getMessage());
                }
            }
        }
    }

    private String resolveConfig(String envKey, String propValue) {
        if (propValue != null && !propValue.isBlank()) {
            return propValue.trim();
        }
        String val = System.getenv(envKey);
        if (val != null && !val.isBlank()) {
            return val.trim();
        }
        val = System.getProperty(envKey);
        if (val != null && !val.isBlank()) {
            return val.trim();
        }
        String fileVal = envFallbackMap.get(envKey);
        if (fileVal != null && !fileVal.isBlank()) {
            return fileVal.trim();
        }
        return "";
    }

    private boolean isEmailInput(String raw) {
        return raw != null && raw.trim().contains("@");
    }

    private boolean hasEmailDeliveryConfigured() {
        if (!resolveConfig("RESEND_API_KEY", resendApiKeyProp).isBlank()) return true;
        if (!resolveConfig("BREVO_API_KEY", brevoApiKeyProp).isBlank()) return true;
        String host = resolveConfig("MAIL_HOST", mailHostProp);
        String user = resolveConfig("MAIL_USERNAME", mailUsernameProp);
        String pass = resolveConfig("MAIL_PASSWORD", mailPasswordProp);
        return !host.isBlank() && !user.isBlank() && !pass.isBlank();
    }

    private boolean hasSmsDeliveryConfigured() {
        return !resolveConfig("TWILIO_ACCOUNT_SID", twilioSidProp).isBlank()
                && !resolveConfig("TWILIO_AUTH_TOKEN", twilioTokenProp).isBlank()
                && !resolveConfig("TWILIO_FROM_NUMBER", twilioFromProp).isBlank();
    }

    @Transactional
    public String sendCode(String rawIdentifier) {
        if (rawIdentifier == null || rawIdentifier.trim().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter your email address or phone number.");
        }

        boolean isPhone = !isEmailInput(rawIdentifier) && rawIdentifier.trim().matches("^\\+?[0-9\\s\\-()]{7,20}$");
        String targetKey = isPhone ? normalizePhone(rawIdentifier) : normalizeEmail(rawIdentifier);

        if (isPhone) {
            if (!hasSmsDeliveryConfigured()) {
                throw new ResponseStatusException(
                        HttpStatus.SERVICE_UNAVAILABLE,
                        "SMS recovery is not configured yet. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in backend/.env, or use email recovery."
                );
            }
            User user = userRepository.findByPhoneNumber(targetKey).orElse(null);
            if (user == null) {
                return SMS_SENT_MESSAGE;
            }
            String code = issueOrReuseCheck(targetKey);
            if (code == null) return SMS_SENT_MESSAGE;
            sendSmsViaTwilio(targetKey, code);
            return SMS_SENT_MESSAGE;
        }

        if (!hasEmailDeliveryConfigured()) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "Password recovery email is not configured on the server yet. Set RESEND_API_KEY, BREVO_API_KEY, or MAIL_HOST + MAIL_USERNAME + MAIL_PASSWORD in backend/.env (or host environment variables)."
            );
        }

        User user = userRepository.findByEmail(targetKey).orElse(null);
        if (user == null) {
            return EMAIL_SENT_MESSAGE;
        }

        String code = issueOrReuseCheck(targetKey);
        if (code == null) return EMAIL_SENT_MESSAGE;
        sendRecoveryEmail(targetKey, code);
        return EMAIL_SENT_MESSAGE;
    }

    private String issueOrReuseCheck(String targetKey) {
        LocalDateTime now = LocalDateTime.now();
        PasswordResetCode reset = resetCodeRepository.findById(targetKey).orElse(null);
        if (reset != null && reset.getSentAt().isAfter(now.minusSeconds(60))) {
            return null;
        }

        String code = String.format(Locale.ROOT, "%06d", RANDOM.nextInt(1_000_000));
        if (reset == null) {
            reset = new PasswordResetCode(targetKey, passwordEncoder.encode(code), now.plusMinutes(10), now);
        } else {
            reset.setCodeHash(passwordEncoder.encode(code));
            reset.setExpiresAt(now.plusMinutes(10));
            reset.setSentAt(now);
            reset.setFailedAttempts(0);
        }
        resetCodeRepository.save(reset);
        return code;
    }

    private void sendRecoveryEmail(String toEmail, String code) {
        String subject = "Your GioStex password recovery code: " + code;
        String bodyText = "Your GioStex password recovery code is: " + code
                + "\n\nThis 6-digit code expires in 10 minutes. Enter it on the recovery screen to set a new password."
                + "\n\nIf you did not request a password reset, you can safely ignore this message.";

        String resendKey = resolveConfig("RESEND_API_KEY", resendApiKeyProp);
        if (!resendKey.isBlank()) {
            sendViaResend(resendKey, toEmail, subject, bodyText);
            return;
        }

        String brevoKey = resolveConfig("BREVO_API_KEY", brevoApiKeyProp);
        if (!brevoKey.isBlank()) {
            sendViaBrevo(brevoKey, toEmail, subject, bodyText);
            return;
        }

        sendViaSmtp(toEmail, subject, bodyText);
    }

    private void sendViaResend(String apiKey, String toEmail, String subject, String bodyText) {
        try {
            String from = resolveConfig("MAIL_FROM", fromAddressProp);
            if (from.isBlank()) from = "GioStex <onboarding@resend.dev>";

            ObjectNode payload = objectMapper.createObjectNode();
            payload.put("from", from);
            ArrayNode toArr = payload.putArray("to");
            toArr.add(toEmail);
            payload.put("subject", subject);
            payload.put("text", bodyText);

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://api.resend.com/emails"))
                    .timeout(Duration.ofSeconds(15))
                    .header("Authorization", "Bearer " + apiKey)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload)))
                    .build();

            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.error("Resend email delivery failed ({}): {}", res.statusCode(), res.body());
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                        "Could not deliver recovery email via Resend (" + res.statusCode() + "). Check RESEND_API_KEY and MAIL_FROM.");
            }
        } catch (ResponseStatusException rse) {
            throw rse;
        } catch (Exception e) {
            log.error("Resend email error: {}", e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Failed to send recovery email via Resend: " + e.getMessage());
        }
    }

    private void sendViaBrevo(String apiKey, String toEmail, String subject, String bodyText) {
        try {
            String fromEmail = resolveConfig("MAIL_FROM", fromAddressProp);
            if (fromEmail.isBlank()) {
                fromEmail = resolveConfig("MAIL_USERNAME", mailUsernameProp);
            }
            if (fromEmail.isBlank()) {
                fromEmail = "no-reply@gios.chat";
            }

            ObjectNode payload = objectMapper.createObjectNode();
            ObjectNode sender = payload.putObject("sender");
            sender.put("name", "GioStex");
            sender.put("email", fromEmail);
            ArrayNode toArr = payload.putArray("to");
            toArr.addObject().put("email", toEmail);
            payload.put("subject", subject);
            payload.put("textContent", bodyText);

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://api.brevo.com/v3/smtp/email"))
                    .timeout(Duration.ofSeconds(15))
                    .header("api-key", apiKey)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload)))
                    .build();

            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.error("Brevo email delivery failed ({}): {}", res.statusCode(), res.body());
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                        "Could not deliver recovery email via Brevo (" + res.statusCode() + "). Check BREVO_API_KEY and MAIL_FROM.");
            }
        } catch (ResponseStatusException rse) {
            throw rse;
        } catch (Exception e) {
            log.error("Brevo email error: {}", e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Failed to send recovery email via Brevo: " + e.getMessage());
        }
    }

    private void sendViaSmtp(String toEmail, String subject, String bodyText) {
        String host = resolveConfig("MAIL_HOST", mailHostProp);
        String username = resolveConfig("MAIL_USERNAME", mailUsernameProp);
        String password = resolveConfig("MAIL_PASSWORD", mailPasswordProp);
        String portStr = resolveConfig("MAIL_PORT", String.valueOf(mailPortProp));
        int port = 587;
        try {
            if (!portStr.isBlank()) port = Integer.parseInt(portStr);
        } catch (NumberFormatException ignored) {}

        String fromAddress = resolveConfig("MAIL_FROM", fromAddressProp);
        if (fromAddress.isBlank()) {
            fromAddress = !username.isBlank() ? username : "no-reply@gios.chat";
        }

        try {
            JavaMailSender senderToUse;
            if (mailHostProp != null && !mailHostProp.isBlank() && defaultMailSender != null) {
                senderToUse = defaultMailSender;
            } else {
                JavaMailSenderImpl impl = new JavaMailSenderImpl();
                impl.setHost(host);
                impl.setPort(port);
                impl.setUsername(username);
                impl.setPassword(password);
                Properties props = impl.getJavaMailProperties();
                props.put("mail.transport.protocol", "smtp");
                props.put("mail.smtp.auth", "true");
                if (port == 465) {
                    props.put("mail.smtp.ssl.enable", "true");
                } else {
                    props.put("mail.smtp.starttls.enable", "true");
                }
                props.put("mail.smtp.connectiontimeout", "10000");
                props.put("mail.smtp.timeout", "10000");
                props.put("mail.smtp.writetimeout", "10000");
                senderToUse = impl;
            }

            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(fromAddress);
            message.setTo(toEmail);
            message.setSubject(subject);
            message.setText(bodyText);
            senderToUse.send(message);
        } catch (MailException ex) {
            log.error("SMTP delivery failed to {}: {}", toEmail, ex.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "SMTP email failed (" + ex.getMessage() + "). Verify MAIL_HOST, MAIL_PORT, MAIL_USERNAME, and Gmail App Password in MAIL_PASSWORD.");
        }
    }

    private void sendSmsViaTwilio(String toPhone, String code) {
        String sid = resolveConfig("TWILIO_ACCOUNT_SID", twilioSidProp);
        String token = resolveConfig("TWILIO_AUTH_TOKEN", twilioTokenProp);
        String from = resolveConfig("TWILIO_FROM_NUMBER", twilioFromProp);

        try {
            String form = "To=" + URLEncoder.encode(toPhone, StandardCharsets.UTF_8)
                    + "&From=" + URLEncoder.encode(from, StandardCharsets.UTF_8)
                    + "&Body=" + URLEncoder.encode("Your GioStex recovery code is " + code + ". Expires in 10 minutes.", StandardCharsets.UTF_8);

            String basicAuth = Base64.getEncoder().encodeToString((sid + ":" + token).getBytes(StandardCharsets.UTF_8));
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://api.twilio.com/2010-04-01/Accounts/" + sid + "/Messages.json"))
                    .timeout(Duration.ofSeconds(15))
                    .header("Authorization", "Basic " + basicAuth)
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .POST(HttpRequest.BodyPublishers.ofString(form))
                    .build();

            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.error("Twilio SMS failed ({}): {}", res.statusCode(), res.body());
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                        "Could not send SMS code via Twilio (" + res.statusCode() + "). Check Twilio credentials.");
            }
        } catch (ResponseStatusException rse) {
            throw rse;
        } catch (Exception e) {
            log.error("Twilio SMS error: {}", e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Failed to send SMS recovery code: " + e.getMessage());
        }
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void resetPassword(String rawIdentifier, String rawCode, String newPassword) {
        boolean isPhone = rawIdentifier != null && !isEmailInput(rawIdentifier)
                && rawIdentifier.trim().matches("^\\+?[0-9\\s\\-()]{7,20}$");
        String targetKey = isPhone ? normalizePhone(rawIdentifier) : normalizeEmail(rawIdentifier);

        if (rawCode == null || !rawCode.trim().matches("\\d{6}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter the 6-digit recovery code.");
        }
        String code = rawCode.trim();

        PasswordResetCode reset = resetCodeRepository.findById(targetKey)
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
        if (!passwordEncoder.matches(code, reset.getCodeHash())) {
            reset.setFailedAttempts(reset.getFailedAttempts() + 1);
            resetCodeRepository.save(reset);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The recovery code is incorrect.");
        }

        User user = (isPhone ? userRepository.findByPhoneNumber(targetKey) : userRepository.findByEmail(targetKey))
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

    private String normalizePhone(String rawPhone) {
        if (rawPhone == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid phone number.");
        }
        String cleaned = rawPhone.trim().replaceAll("[\\s\\-()]", "");
        if (!cleaned.matches("^\\+?[0-9]{7,18}$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid phone number with country code (e.g. +1234567890).");
        }
        return cleaned.startsWith("+") ? cleaned : "+" + cleaned;
    }
}
