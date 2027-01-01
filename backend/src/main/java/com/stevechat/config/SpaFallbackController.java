package com.stevechat.config;

import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.boot.web.servlet.error.ErrorController;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;

import java.util.Map;

@Controller
public class SpaFallbackController implements ErrorController {

    @GetMapping({
            "/",
            "/home",
            "/home/**",
            "/feed",
            "/feed/**",
            "/news",
            "/news/*",
            "/login",
            "/register",
            "/legal",
            "/about",
            "/privacy",
            "/terms",
            "/cookies",
            "/ad-choices",
            "/friends",
            "/settings",
            "/calls",
            "/calls/**",
            "/chat/**"
    })
    public String forwardSpa() {
        return "forward:/index.html";
    }

    @RequestMapping(value = "/error", produces = MediaType.TEXT_HTML_VALUE)
    public String handleHtmlError(HttpServletRequest request) {
        Object statusAttr = request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE);
        int status = 500;
        if (statusAttr != null) {
            try {
                status = Integer.parseInt(statusAttr.toString());
            } catch (NumberFormatException ignored) {
            }
        }
        if (status == HttpStatus.NOT_FOUND.value()) {
            return "forward:/index.html";
        }
        return "redirect:/";
    }

    @RequestMapping("/error")
    public ResponseEntity<Map<String, Object>> handleJsonError(HttpServletRequest request) {
        Object statusAttr = request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE);
        int status = 500;
        if (statusAttr != null) {
            try {
                status = Integer.parseInt(statusAttr.toString());
            } catch (NumberFormatException ignored) {
            }
        }
        String friendlyMessage = status == 404
                ? "The requested item could not be found."
                : "Unable to complete request right now. Please try again.";
        return ResponseEntity.status(status).body(Map.of(
                "status", status,
                "error", friendlyMessage
        ));
    }
}
