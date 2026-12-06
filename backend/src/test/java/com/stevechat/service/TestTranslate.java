package com.stevechat.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

public class TestTranslate {
    @Test
    void testTranslations() {
        ObjectMapper mapper = new ObjectMapper();
        DefaultTranslationService service = new DefaultTranslationService(mapper);

        TranslationResult r1 = service.translate("¿Cómo estás?", "en");
        assertEquals("en", r1.getTargetLanguage());
        assertEquals("How are you?", r1.getTranslatedText());

        TranslationResult r2 = service.translate("good morning", "es");
        assertEquals("es", r2.getTargetLanguage());
        assertEquals("buenos días", r2.getTranslatedText());

        TranslationResult r3 = service.translate("necesito ayuda", "en-US");
        assertEquals("en", r3.getTargetLanguage());
        assertEquals("I need help", r3.getTranslatedText());

        TranslationResult r4 = service.translate("thank you very much", "es-ES");
        assertEquals("es", r4.getTargetLanguage());
        assertEquals("muchas gracias", r4.getTranslatedText());

        assertEquals("es", service.detectLanguage("Quiero hablar contigo mañana por favor"));
        assertEquals("en", service.detectLanguage("I want to talk with you tomorrow please"));
    }
}
