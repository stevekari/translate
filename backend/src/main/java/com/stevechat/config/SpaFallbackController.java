package com.stevechat.config;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class SpaFallbackController {

    @GetMapping({
            "/",
            "/home",
            "/home/**",
            "/feed",
            "/feed/**",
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
}
