package com.stevechat.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

@Service
public class DefaultTranslationService implements TranslationService {

    private static final Logger log = LoggerFactory.getLogger(DefaultTranslationService.class);
    private static final int MAX_CACHE_ENTRIES = 3000;
    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final Map<String, TranslationResult> translationCache = Collections.synchronizedMap(
            new LinkedHashMap<String, TranslationResult>(256, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, TranslationResult> eldest) {
                    return size() > MAX_CACHE_ENTRIES;
                }
            }
    );

    // Rich offline phrase dictionary mapping lowercased phrase -> (targetLang -> translatedText)
    private static final Map<String, Map<String, String>> DICT = new HashMap<>();

    private static void addEntry(String phrase, String... pairs) {
        Map<String, String> map = DICT.computeIfAbsent(phrase.toLowerCase(Locale.ROOT).trim(), k -> new HashMap<>());
        for (int i = 0; i < pairs.length; i += 2) {
            if (i + 1 < pairs.length) {
                map.put(pairs[i].toLowerCase(Locale.ROOT), pairs[i + 1]);
            }
        }
    }

    static {
        // Greetings & Basics
        addEntry("good", "es", "bueno", "en", "good", "fr", "bon", "de", "gut", "nl", "goed", "pt", "bom", "tw", "papa / kyerɛ");
        addEntry("bueno", "en", "good", "es", "bueno", "fr", "bon", "de", "gut", "nl", "goed", "pt", "bom", "tw", "papa");
        addEntry("bien", "en", "good / fine", "es", "bien", "fr", "bien", "de", "gut", "nl", "goed", "pt", "bem", "tw", "eye");
        addEntry("hello", "es", "hola", "fr", "bonjour", "de", "hallo", "nl", "hallo", "pt", "olá", "tw", "akwaaba / maho", "en", "hello");
        addEntry("hi", "es", "hola", "fr", "salut", "de", "hallo", "nl", "hallo", "pt", "olá", "tw", "maho", "en", "hi");
        addEntry("hola", "en", "Hello", "fr", "Bonjour", "de", "Hallo", "nl", "Hallo", "pt", "Olá", "tw", "Akwaaba / Maho", "es", "hola");
        addEntry("how are you", "es", "¿cómo estás?", "fr", "comment vas-tu ?", "de", "wie geht es dir?", "nl", "hoe gaat het?", "pt", "como você está?", "tw", "wo ho te sɛn?", "en", "how are you");
        addEntry("how are you?", "es", "¿cómo estás?", "fr", "comment vas-tu ?", "de", "wie geht es dir?", "nl", "hoe gaat het?", "pt", "como você está?", "tw", "wo ho te sɛn?", "en", "how are you?");
        addEntry("¿cómo estás?", "en", "How are you?", "fr", "Comment vas-tu ?", "de", "Wie geht es dir?", "nl", "Hoe gaat het?", "pt", "Como vai?", "tw", "Wo ho te sɛn?", "es", "¿cómo estás?");
        addEntry("como estas", "en", "How are you?", "fr", "Comment vas-tu ?", "de", "Wie geht es dir?", "nl", "Hoe gaat het?", "pt", "Como vai?", "tw", "Wo ho te sɛn?", "es", "¿cómo estás?");
        addEntry("¿cómo estás hoy?", "en", "How are you today?", "fr", "Comment vas-tu aujourd'hui ?", "de", "Wie geht es dir heute?", "nl", "Hoe gaat het vandaag?", "pt", "Como vai hoje?", "tw", "Wo ho te sɛn ɛnnɛ?", "es", "¿cómo estás hoy?");
        addEntry("good morning", "es", "buenos días", "fr", "bonjour", "de", "guten Morgen", "nl", "goedemorgen", "pt", "bom dia", "tw", "mema wo akye", "en", "good morning");
        addEntry("buenos días", "en", "Good morning", "fr", "Bonjour", "de", "Guten Morgen", "nl", "Goedemorgen", "pt", "Bom dia", "tw", "Mema wo akye", "es", "buenos días");
        addEntry("good night", "es", "buenas noches", "fr", "bonne nuit", "de", "gute Nacht", "nl", "goedenacht", "pt", "boa noite", "tw", "mema wo da yie", "en", "good night");
        addEntry("buenas noches", "en", "Good night", "fr", "Bonne nuit", "de", "Gute Nacht", "nl", "Goedenacht", "pt", "Boa noite", "tw", "Mema wo da yie", "es", "buenas noches");
        addEntry("thank you", "es", "gracias", "fr", "merci", "de", "danke", "nl", "bedankt", "pt", "obrigado", "tw", "medaase", "en", "thank you");
        addEntry("thanks", "es", "gracias", "fr", "merci", "de", "danke", "nl", "bedankt", "pt", "obrigado", "tw", "medaase", "en", "thanks");
        addEntry("gracias", "en", "Thank you", "fr", "Merci", "de", "Danke", "nl", "Bedankt", "pt", "Obrigado", "tw", "Medaase", "es", "gracias");
        addEntry("you are welcome", "es", "de nada", "fr", "de rien", "de", "bitte", "nl", "graag gedaan", "pt", "de nada", "tw", "meda wo ase nso", "en", "you are welcome");
        addEntry("de nada", "en", "You're welcome", "fr", "De rien", "de", "Bitte", "nl", "Graag gedaan", "pt", "De nada", "tw", "Meda wo ase nso", "es", "de nada");
        addEntry("yes", "es", "sí", "fr", "oui", "de", "ja", "nl", "ja", "pt", "sim", "tw", "aane", "en", "yes");
        addEntry("no", "es", "no", "fr", "non", "de", "nein", "nl", "nee", "pt", "não", "tw", "daabi", "en", "no");
        addEntry("friend", "es", "amigo", "fr", "ami", "de", "Freund", "nl", "vriend", "pt", "amigo", "tw", "adamfo", "en", "friend");
        addEntry("amigo", "en", "friend", "fr", "ami", "de", "Freund", "nl", "vriend", "pt", "amigo", "tw", "adamfo", "es", "amigo");
        addEntry("great", "es", "genial / excelente", "fr", "génial", "de", "großartig", "nl", "geweldig", "pt", "ótimo", "tw", "ɛyɛ paa", "en", "great");
        addEntry("see you later", "es", "hasta luego", "fr", "à plus tard", "de", "bis später", "nl", "tot later", "pt", "até logo", "tw", "yɛbɛhyia akyire", "en", "see you later");
        addEntry("hasta luego", "en", "See you later", "fr", "À plus tard", "de", "Bis später", "nl", "Tot later", "pt", "Até logo", "tw", "Yɛbɛhyia akyire", "es", "hasta luego");
        addEntry("what are you doing?", "es", "¿qué estás haciendo?", "fr", "que fais-tu ?", "de", "was machst du?", "nl", "wat ben je aan het doen?", "pt", "o que você está fazendo?", "tw", "wode dɛn na ɛreyɛ?", "en", "what are you doing?");
        addEntry("i love you", "es", "te amo / te quiero", "fr", "je t'aime", "de", "ich liebe dich", "nl", "ik hou van jou", "pt", "eu te amo", "tw", "medɔ wo", "en", "i love you");
        addEntry("me pɛ sɛ yɛkɔ", "en", "I want us to go", "es", "Quiero que nos vayamos", "fr", "Je veux que nous partions", "de", "Ich möchte, dass wir gehen", "tw", "me pɛ sɛ yɛkɔ");
        addEntry("wo ho te sɛn?", "en", "How are you?", "es", "¿Cómo estás?", "fr", "Comment vas-tu ?", "de", "Wie geht es dir?", "tw", "wo ho te sɛn?");
        // Expanded EN <-> ES everyday chat phrases
        addEntry("good afternoon", "es", "buenas tardes", "en", "good afternoon", "fr", "bon après-midi", "pt", "boa tarde");
        addEntry("buenas tardes", "en", "Good afternoon", "es", "buenas tardes", "fr", "Bon après-midi", "pt", "Boa tarde");
        addEntry("good evening", "es", "buenas noches", "en", "good evening");
        addEntry("i am fine", "es", "estoy bien", "en", "I am fine");
        addEntry("i'm fine", "es", "estoy bien", "en", "I'm fine");
        addEntry("estoy bien", "en", "I am fine", "es", "estoy bien");
        addEntry("todo bien", "en", "All good", "es", "todo bien");
        addEntry("what's up", "es", "¿qué tal?", "en", "what's up");
        addEntry("qué tal", "en", "How's it going?", "es", "¿qué tal?");
        addEntry("que tal", "en", "How's it going?", "es", "¿qué tal?");
        addEntry("where are you", "es", "¿dónde estás?", "en", "where are you");
        addEntry("¿dónde estás?", "en", "Where are you?", "es", "¿dónde estás?");
        addEntry("donde estas", "en", "Where are you?", "es", "¿dónde estás?");
        addEntry("i need help", "es", "necesito ayuda", "en", "I need help");
        addEntry("necesito ayuda", "en", "I need help", "es", "necesito ayuda");
        addEntry("please", "es", "por favor", "en", "please");
        addEntry("por favor", "en", "Please", "es", "por favor");
        addEntry("sorry", "es", "lo siento", "en", "sorry");
        addEntry("lo siento", "en", "I'm sorry", "es", "lo siento");
        addEntry("excuse me", "es", "disculpa", "en", "excuse me");
        addEntry("disculpa", "en", "Excuse me", "es", "disculpa");
        addEntry("i miss you", "es", "te extraño", "en", "I miss you");
        addEntry("te extraño", "en", "I miss you", "es", "te extraño");
        addEntry("call me", "es", "llámame", "en", "call me");
        addEntry("llámame", "en", "Call me", "es", "llámame");
        addEntry("llamame", "en", "Call me", "es", "llámame");
        addEntry("wait a moment", "es", "espera un momento", "en", "wait a moment");
        addEntry("espera un momento", "en", "Wait a moment", "es", "espera un momento");
        addEntry("okay", "es", "está bien", "en", "okay");
        addEntry("ok", "es", "está bien", "en", "ok");
        addEntry("está bien", "en", "Okay / That's fine", "es", "está bien");
        addEntry("esta bien", "en", "Okay / That's fine", "es", "está bien");
        addEntry("muchas gracias", "en", "Thank you very much", "es", "muchas gracias");
        addEntry("thank you very much", "es", "muchas gracias", "en", "thank you very much");
        addEntry("nice to meet you", "es", "mucho gusto", "en", "nice to meet you");
        addEntry("mucho gusto", "en", "Nice to meet you", "es", "mucho gusto");
        addEntry("te quiero", "en", "I love you", "es", "te quiero");
        addEntry("yo también", "en", "Me too", "es", "yo también");
        addEntry("me too", "es", "yo también", "en", "me too");
        addEntry("i don't understand", "es", "no entiendo", "en", "I don't understand");
        addEntry("no entiendo", "en", "I don't understand", "es", "no entiendo");
        addEntry("hablas inglés", "en", "Do you speak English?", "es", "¿hablas inglés?");
        addEntry("do you speak spanish", "es", "¿hablas español?", "en", "do you speak Spanish");
    }

    public DefaultTranslationService(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
    }

    private String normalizeLanguageCode(String code) {
        if (code == null || code.isBlank()) return "en";
        String lower = code.trim().toLowerCase(Locale.ROOT);
        if ("twi".equals(lower) || "tw".equals(lower)) {
            return "ak"; // Akan / Twi in Google Translate
        }
        if ("auto".equals(lower) || "autodetect".equals(lower)) {
            return "auto";
        }
        if (!"zh-cn".equals(lower) && !"zh-tw".equals(lower) && lower.contains("-")) {
            return lower.substring(0, lower.indexOf('-'));
        }
        if (lower.contains("_")) {
            return lower.substring(0, lower.indexOf('_'));
        }
        return lower;
    }

    private String denormalizeLanguageCode(String code) {
        if ("ak".equalsIgnoreCase(code)) return "tw";
        if (code == null || code.isBlank() || "auto".equalsIgnoreCase(code) || "autodetect".equalsIgnoreCase(code)) {
            return "en";
        }
        return code.toLowerCase();
    }

    /**
     * Heuristic language detector for when external API is unreachable or returns "auto".
     */
    public String detectLanguage(String text) {
        if (text == null || text.isBlank()) return "en";
        String str = text.trim();
        String lower = str.toLowerCase(Locale.ROOT);

        // Check non-Latin scripts
        if (str.matches(".*\\p{InCyrillic}.*")) return "ru";
        if (str.matches(".*\\p{InArabic}.*")) return "ar";
        if (str.matches(".*[\\p{InHiragana}\\p{InKatakana}].*")) return "ja";
        if (str.matches(".*\\p{InCJKUnifiedIdeographs}.*")) return "zh";

        // Twi / Akan specific characters or phrases
        if (str.contains("ɛ") || str.contains("ɔ") || str.contains("Ɛ") || str.contains("Ɔ")
                || lower.contains("wo ho te") || lower.contains("ɛte sɛn") || lower.contains("akwaaba")
                || lower.contains("medaase") || lower.contains("mema wo") || lower.contains("me pɛ")
                || lower.contains("da yie") || lower.contains("chale") || lower.contains("papa")) {
            return "tw";
        }

        // Spanish punctuation, accents, and common words
        if (str.contains("¿") || str.contains("¡") || str.contains("ñ") || str.contains("Ñ")
                || str.matches(".*[áéíóúÁÉÍÓÚ].*")
                || lower.matches(".*\\b(hola|cómo|como|estás|estas|está|esta|bueno|buena|buenos|buenas|días|dias|tardes|noches|gracias|amigo|amiga|adiós|adios|hoy|estoy|hacer|fuiste|fui|hombre|mujer|llamada|llámame|quiero|quieres|tengo|tienes|necesito|puedo|puedes|bien|donde|dónde|qué|que|quién|quien|cuando|cuándo|porque|por qué|por favor|genial|hasta|luego|vale|entonces|ahora|mañana|ayer|aqui|aquí|también|tambien|yo|tú|nosotros|ellos|ellas|esto|eso|esta|este|para|por|con|sin|pero|muy|mucho|poco|todo|nada|algo|entiendo|hablas|español|inglés|trabajo|casa|comida|dinero|tiempo|ayuda|si|sí)\\b.*")) {
            return "es";
        }

        // French
        if (str.contains("œ") || lower.matches(".*\\b(bonjour|merci|comment|vas-tu|ça va|salut|oui|non|s'il vous plaît|au revoir|je|suis|très|avec|pourquoi|génial)\\b.*")) {
            return "fr";
        }

        // German
        if (str.contains("ß") || str.contains("ä") || str.contains("ö") || str.contains("ü")
                || lower.matches(".*\\b(hallo|danke|wie|geht|guten|morgen|abend|bitte|tschüss|nicht|schön|schoen|sehr|großartig)\\b.*")) {
            return "de";
        }

        // Portuguese
        if (str.contains("ã") || str.contains("õ") || lower.matches(".*\\b(olá|ola|obrigado|obrigada|bom dia|boa noite|tudo|você|voce|ótimo)\\b.*")) {
            return "pt";
        }

        // Italian
        if (lower.matches(".*\\b(ciao|come|stai|grazie|buongiorno|buonasera|prego|arrivederci|molto|bene)\\b.*")) {
            return "it";
        }

        // Dutch
        if (lower.matches(".*\\b(hoe|gaat|het|goedemorgen|bedankt|alsjeblieft|tot ziens|fijn|dag|welkom|geweldig)\\b.*")) {
            return "nl";
        }

        // English keywords
        if (lower.matches(".*\\b(hello|hi|hey|how|are|you|the|is|am|was|were|have|has|today|good|morning|afternoon|evening|night|thank|thanks|welcome|what|where|when|why|who|please|doing|great|fine|want|need|going|can|will|would|with|from|this|that|they|we|my|your|our|help|call|send|work|home|food|time|money|sorry|okay)\\b.*")) {
            return "en";
        }

        // Return "auto" when uncertain so we never wrongly short-circuit translating foreign phrases into English
        return "auto";
    }

    @Override
    public TranslationResult translate(String text, String targetLanguage) {
        return translate(text, targetLanguage, "auto");
    }

    @Override
    public TranslationResult translate(String text, String targetLanguage, String sourceLanguage) {
        if (text == null || text.trim().isEmpty()) {
            return new TranslationResult(text, "", "en", targetLanguage != null ? targetLanguage : "en");
        }

        String targetCode = normalizeLanguageCode(targetLanguage);
        String sourceCode = (sourceLanguage == null || sourceLanguage.isBlank() || "auto".equalsIgnoreCase(sourceLanguage))
                ? "auto"
                : normalizeLanguageCode(sourceLanguage);

        String trimmed = text.trim();
        String cacheKey = sourceCode + "|" + targetCode + "|" + trimmed;
        TranslationResult cached = translationCache.get(cacheKey);
        if (cached != null) {
            return cached;
        }

        String detectedLang = "auto".equals(sourceCode) ? detectLanguage(trimmed) : sourceCode;

        // 1. Fast Dictionary Lookup
        String cleanKey = trimmed.toLowerCase(Locale.ROOT)
                .replaceAll("[.,!?¿¡]+$", "")
                .replaceAll("^[¿¡]+", "")
                .trim();

        String denormTarget = denormalizeLanguageCode(targetCode);
        if (DICT.containsKey(trimmed.toLowerCase(Locale.ROOT))) {
            Map<String, String> m = DICT.get(trimmed.toLowerCase(Locale.ROOT));
            if (m.containsKey(denormTarget)) {
                TranslationResult dictRes = new TranslationResult(text, m.get(denormTarget), denormalizeLanguageCode(detectedLang), denormTarget);
                translationCache.put(cacheKey, dictRes);
                return dictRes;
            }
        }
        if (DICT.containsKey(cleanKey)) {
            Map<String, String> m = DICT.get(cleanKey);
            if (m.containsKey(denormTarget)) {
                TranslationResult dictRes = new TranslationResult(text, m.get(denormTarget), denormalizeLanguageCode(detectedLang), denormTarget);
                translationCache.put(cacheKey, dictRes);
                return dictRes;
            }
        }

        // Only skip remote translation when source language was explicitly confirmed (not "auto" fallback)
        if (!"auto".equals(detectedLang) && (detectedLang.equalsIgnoreCase(targetCode)
                || ("ak".equalsIgnoreCase(detectedLang) && "ak".equalsIgnoreCase(targetCode)))) {
            TranslationResult sameRes = new TranslationResult(text, text, denormalizeLanguageCode(detectedLang), denormTarget);
            translationCache.put(cacheKey, sameRes);
            return sameRes;
        }

        // 2. Try Google Translate Public Engine
        try {
            String encodedQuery = URLEncoder.encode(trimmed, StandardCharsets.UTF_8);
            String url = String.format(
                    "https://translate.googleapis.com/translate_a/single?client=gtx&sl=%s&tl=%s&dt=t&dt=ld&q=%s",
                    sourceCode,
                    targetCode,
                    encodedQuery
            );

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(4))
                    .header("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
                    .GET()
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() == 200) {
                JsonNode root = objectMapper.readTree(response.body());
                StringBuilder translatedBuilder = new StringBuilder();

                if (root.isArray() && root.size() > 0) {
                    JsonNode sentences = root.get(0);
                    if (sentences.isArray()) {
                        for (JsonNode sentence : sentences) {
                            if (sentence.isArray() && sentence.size() > 0) {
                                translatedBuilder.append(sentence.get(0).asText(""));
                            }
                        }
                    }

                    String apiDetectedLang = sourceCode;
                    if ("auto".equals(sourceCode)) {
                        if (root.size() > 2 && !root.get(2).isNull() && root.get(2).isTextual() && !root.get(2).asText().isBlank()) {
                            apiDetectedLang = root.get(2).asText();
                        } else if (root.size() > 8 && !root.get(8).isNull() && root.get(8).isArray() && root.get(8).size() > 0) {
                            apiDetectedLang = root.get(8).get(0).get(0).asText();
                        } else if (root.size() > 1 && !root.get(1).isNull() && root.get(1).isTextual() && !root.get(1).asText().isBlank()) {
                            apiDetectedLang = root.get(1).asText();
                        } else {
                            apiDetectedLang = detectedLang;
                        }
                    }

                    String result = translatedBuilder.toString().trim();
                    if (!result.isEmpty()) {
                        TranslationResult googleRes = new TranslationResult(
                                text,
                                result,
                                denormalizeLanguageCode(apiDetectedLang),
                                denormTarget
                        );
                        translationCache.put(cacheKey, googleRes);
                        return googleRes;
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Google Translate call failed: {}", e.getMessage());
        }

        // 3. Try Google Chrome-Ext endpoint fallback
        try {
            String encodedQuery = URLEncoder.encode(trimmed, StandardCharsets.UTF_8);
            String url2 = String.format(
                    "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=%s&tl=%s&q=%s",
                    sourceCode,
                    targetCode,
                    encodedQuery
            );
            HttpRequest req2 = HttpRequest.newBuilder()
                    .uri(URI.create(url2))
                    .timeout(Duration.ofSeconds(4))
                    .header("User-Agent", "Mozilla/5.0")
                    .GET()
                    .build();
            HttpResponse<String> res2 = httpClient.send(req2, HttpResponse.BodyHandlers.ofString());
            if (res2.statusCode() == 200) {
                JsonNode root = objectMapper.readTree(res2.body());
                String translated = null;
                String detectedApi = detectedLang;
                if (root.isArray() && root.size() > 0) {
                    JsonNode first = root.get(0);
                    if (first.isArray() && first.size() > 0) {
                        translated = first.get(0).asText("");
                        if (first.size() > 1 && !first.get(1).asText("").isBlank()) {
                            detectedApi = first.get(1).asText();
                        }
                    } else if (first.isTextual()) {
                        translated = first.asText("");
                    }
                }
                if (translated != null && !translated.isBlank()) {
                    TranslationResult gRes2 = new TranslationResult(
                            text,
                            translated.trim(),
                            denormalizeLanguageCode("auto".equals(sourceCode) ? detectedApi : sourceCode),
                            denormTarget
                    );
                    translationCache.put(cacheKey, gRes2);
                    return gRes2;
                }
            }
        } catch (Exception e) {
            log.warn("Google dict-chrome fallback failed: {}", e.getMessage());
        }

        // 4. Try MyMemory Translation API Fallback (never pass identical source==target when auto)
        try {
            String mmSource = sourceCode;
            if ("auto".equals(mmSource)) {
                if (!"auto".equals(detectedLang) && !detectedLang.equalsIgnoreCase(targetCode)) {
                    mmSource = detectedLang;
                } else {
                    mmSource = "en".equalsIgnoreCase(targetCode) ? "es" : "en";
                }
            }
            String myMemoryPair = mmSource + "|" + targetCode;
            if (!mmSource.equalsIgnoreCase(targetCode)) {
                String mmUrl = "https://api.mymemory.translated.net/get?q=" +
                        URLEncoder.encode(trimmed, StandardCharsets.UTF_8) +
                        "&langpair=" + URLEncoder.encode(myMemoryPair, StandardCharsets.UTF_8);

                HttpRequest mmReq = HttpRequest.newBuilder()
                        .uri(URI.create(mmUrl))
                        .timeout(Duration.ofSeconds(4))
                        .header("User-Agent", "Mozilla/5.0")
                        .GET()
                        .build();

                HttpResponse<String> mmRes = httpClient.send(mmReq, HttpResponse.BodyHandlers.ofString());
                if (mmRes.statusCode() == 200) {
                    JsonNode root = objectMapper.readTree(mmRes.body());
                    if (root.has("responseData") && root.get("responseData").has("translatedText")) {
                        String mmResult = root.get("responseData").get("translatedText").asText();
                        if (mmResult != null && !mmResult.isBlank()
                                && !mmResult.startsWith("MYMEMORY WARNING")
                                && !mmResult.trim().equalsIgnoreCase(trimmed)) {
                            TranslationResult mmTranslation = new TranslationResult(
                                    text,
                                    mmResult,
                                    denormalizeLanguageCode(mmSource),
                                    denormTarget
                            );
                            translationCache.put(cacheKey, mmTranslation);
                            return mmTranslation;
                        }
                    }
                }
            }
        } catch (Exception e) {
            log.warn("MyMemory fallback call failed: {}", e.getMessage());
        }

        // 5. Try Lingva Translate API Fallback
        try {
            String lingvaSource = "auto".equals(sourceCode) ? detectedLang : sourceCode;
            String encodedPath = URLEncoder.encode(trimmed, StandardCharsets.UTF_8).replace("+", "%20");
            String lingvaUrl = String.format("https://lingva.ml/api/v1/%s/%s/%s", lingvaSource, targetCode, encodedPath);
            HttpRequest lReq = HttpRequest.newBuilder()
                    .uri(URI.create(lingvaUrl))
                    .timeout(Duration.ofSeconds(4))
                    .header("User-Agent", "Mozilla/5.0")
                    .GET()
                    .build();
            HttpResponse<String> lRes = httpClient.send(lReq, HttpResponse.BodyHandlers.ofString());
            if (lRes.statusCode() == 200) {
                JsonNode root = objectMapper.readTree(lRes.body());
                String lTranslated = root.path("translation").asText("");
                if (!lTranslated.isBlank()) {
                    TranslationResult lResult = new TranslationResult(
                            text,
                            lTranslated.trim(),
                            denormalizeLanguageCode(lingvaSource),
                            denormTarget
                    );
                    translationCache.put(cacheKey, lResult);
                    return lResult;
                }
            }
        } catch (Exception e) {
            log.warn("Lingva fallback call failed: {}", e.getMessage());
        }

        // 4. Safe fallback: return original text with accurate language pair
        return new TranslationResult(
                text,
                text,
                denormalizeLanguageCode(detectedLang),
                denormalizeLanguageCode(targetCode)
        );
    }
}
