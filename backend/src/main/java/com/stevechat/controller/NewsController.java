package com.stevechat.controller;

import com.stevechat.dto.NewsArticleDto;
import com.stevechat.entity.NewsArticle;
import com.stevechat.entity.User;
import com.stevechat.repository.NewsRepository;
import com.stevechat.repository.UserRepository;
import com.stevechat.service.NewsService;
import com.stevechat.service.SupabaseService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.*;

@RestController
@RequestMapping("/api/news")
@CrossOrigin(origins = "*", allowedHeaders = "*")
public class NewsController {

    private final NewsService newsService;
    private final NewsRepository newsRepository;
    private final UserRepository userRepository;
    private final SupabaseService supabaseService;
    private final Path uploadDir = Paths.get("uploads").toAbsolutePath().normalize();

    public NewsController(NewsService newsService,
                          NewsRepository newsRepository,
                          UserRepository userRepository,
                          SupabaseService supabaseService) throws IOException {
        this.newsService = newsService;
        this.newsRepository = newsRepository;
        this.userRepository = userRepository;
        this.supabaseService = supabaseService;
        Files.createDirectories(uploadDir);
    }

    @GetMapping
    public ResponseEntity<List<NewsArticleDto>> getLiveNews(
            @RequestParam(required = false, defaultValue = "ALL") String country,
            @RequestParam(required = false, defaultValue = "all") String category,
            @RequestParam(required = false, defaultValue = "false") boolean forceRefresh) {
        List<NewsArticleDto> articles = newsService.getLiveNews(country, category, forceRefresh);
        return ResponseEntity.ok(articles);
    }

    @GetMapping("/editorial")
    public ResponseEntity<List<NewsArticleDto>> getEditorialNews(
            @RequestParam(required = false, defaultValue = "all") String badge) {
        return ResponseEntity.ok(newsService.getEditorialArticles(badge));
    }

    @GetMapping("/article/{slug}")
    public ResponseEntity<?> getArticleBySlug(@PathVariable String slug) {
        return newsService.getArticleBySlug(slug)
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.status(404).body(Map.of("error", "Article not found")));
    }

    @PostMapping("/upload-image")
    public ResponseEntity<?> uploadNewsImage(@RequestParam("file") MultipartFile file,
                                             Authentication auth) {
        if (auth == null || auth.getName() == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Please sign in to upload news images."));
        }
        if (file == null || file.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Image file is empty."));
        }

        String rawType = file.getContentType() != null ? file.getContentType().split(";")[0].trim().toLowerCase(Locale.ROOT) : "";
        if (!rawType.startsWith("image/")) {
            String ext = StringUtils.getFilenameExtension(file.getOriginalFilename());
            if (ext != null) {
                rawType = switch (ext.toLowerCase(Locale.ROOT)) {
                    case "webp" -> "image/webp";
                    case "png" -> "image/png";
                    case "gif" -> "image/gif";
                    default -> "image/jpeg";
                };
            } else {
                rawType = "image/jpeg";
            }
        }

        String extension = switch (rawType) {
            case "image/webp" -> ".webp";
            case "image/png" -> ".png";
            case "image/gif" -> ".gif";
            default -> ".jpg";
        };

        try {
            byte[] bytes = file.getBytes();
            String fileName = "news-" + Instant.now().toEpochMilli() + "-" + UUID.randomUUID().toString().substring(0, 8) + extension;
            String supabaseUrl = null;
            if (supabaseService != null && supabaseService.isStorageEnabled()) {
                supabaseUrl = supabaseService.uploadNewsImage(bytes, "articles/" + fileName, rawType);
            }

            String finalUrl;
            String storageProvider;
            String bucketName = supabaseService != null ? supabaseService.getNewsStorageBucket() : "news-images";
            if (supabaseUrl != null && !supabaseUrl.isBlank()) {
                finalUrl = supabaseUrl;
                storageProvider = "supabase";
            } else {
                Files.createDirectories(uploadDir);
                Path target = uploadDir.resolve(fileName).normalize();
                Files.write(target, bytes);
                finalUrl = "/media/files/" + fileName;
                storageProvider = "local";
            }

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("url", finalUrl);
            result.put("storage", storageProvider);
            result.put("bucket", bucketName);
            result.put("contentType", rawType);
            result.put("sizeBytes", bytes.length);
            return ResponseEntity.ok(result);
        } catch (Exception e) {
            return ResponseEntity.status(500).body(Map.of("error", "Could not store news image: " + e.getMessage()));
        }
    }

    @PostMapping
    public ResponseEntity<?> createArticle(@RequestBody Map<String, Object> payload,
                                           Authentication auth) {
        if (auth == null || auth.getName() == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Please sign in to publish news articles."));
        }
        String title = strVal(payload, "title");
        if (title.length() < 4) {
            return ResponseEntity.badRequest().body(Map.of("error", "Headline must be at least 4 characters."));
        }

        User author = userRepository.findByUsername(auth.getName()).orElse(null);
        NewsArticle article = new NewsArticle();
        applyPayloadToEntity(article, payload, author, null);
        article.setPublishedAt(LocalDateTime.now());
        article.setUpdatedAt(LocalDateTime.now());

        NewsArticle saved = newsRepository.save(article);
        return ResponseEntity.ok(newsService.toEditorialDto(saved));
    }

    @PutMapping("/{id}")
    public ResponseEntity<?> updateArticle(@PathVariable Long id,
                                           @RequestBody Map<String, Object> payload,
                                           Authentication auth) {
        if (auth == null || auth.getName() == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Please sign in to edit news articles."));
        }
        NewsArticle article = newsRepository.findById(id).orElse(null);
        if (article == null) {
            return ResponseEntity.status(404).body(Map.of("error", "Article not found."));
        }
        String title = strVal(payload, "title");
        if (title.length() < 4) {
            return ResponseEntity.badRequest().body(Map.of("error", "Headline must be at least 4 characters."));
        }

        User editor = userRepository.findByUsername(auth.getName()).orElse(null);
        applyPayloadToEntity(article, payload, editor, article.getId());
        article.setUpdatedAt(LocalDateTime.now());

        NewsArticle saved = newsRepository.save(article);
        return ResponseEntity.ok(newsService.toEditorialDto(saved));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> deleteArticle(@PathVariable Long id,
                                           Authentication auth) {
        if (auth == null || auth.getName() == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Please sign in to delete news articles."));
        }
        if (!newsRepository.existsById(id)) {
            return ResponseEntity.status(404).body(Map.of("error", "Article not found."));
        }
        newsRepository.deleteById(id);
        return ResponseEntity.ok(Map.of("deleted", true, "id", id));
    }

    private void applyPayloadToEntity(NewsArticle entity,
                                      Map<String, Object> payload,
                                      User actor,
                                      Long existingId) {
        String title = strVal(payload, "title");
        String requestedSlug = strVal(payload, "slug");
        entity.setTitle(title);

        if (existingId == null || !requestedSlug.isBlank()) {
            String seedForSlug = !requestedSlug.isBlank() ? requestedSlug : title;
            entity.setSlug(newsService.generateUniqueSlug(seedForSlug, existingId));
        }

        String hook = strVal(payload, "hook");
        String body = strVal(payload, "body");
        entity.setHook(hook.isBlank() && !body.isBlank()
                ? (body.length() > 160 ? body.substring(0, 157).trim() + "..." : body)
                : hook);
        entity.setBody(body.isBlank() ? entity.getHook() : body);

        String badge = strVal(payload, "badge");
        entity.setBadge(badge.isBlank() ? "Community" : badge);

        String imageUrl = strVal(payload, "imageUrl");
        entity.setImageUrl(imageUrl.isBlank() ? null : imageUrl);

        String imageAlt = strVal(payload, "imageAlt");
        entity.setImageAlt(imageAlt.isBlank() ? title : imageAlt);

        String aspectRatio = strVal(payload, "aspectRatio");
        entity.setAspectRatio("4:3".equals(aspectRatio) ? "4:3" : "16:9");

        String imageCaption = strVal(payload, "imageCaption");
        entity.setImageCaption(imageCaption.isBlank() ? null : imageCaption);

        String source = strVal(payload, "source");
        entity.setSource(source.isBlank() ? "GioStex Newsroom" : source);

        String externalUrl = strVal(payload, "externalUrl");
        if (externalUrl.isBlank()) externalUrl = strVal(payload, "url");
        entity.setExternalUrl(externalUrl.isBlank() ? null : externalUrl);

        String country = strVal(payload, "country");
        entity.setCountry(country.isBlank() ? "ALL" : country.toUpperCase(Locale.ROOT));

        if (actor != null) {
            if (entity.getAuthorId() == null) {
                entity.setAuthorId(actor.getId());
            }
            String customAuthor = strVal(payload, "authorName");
            if (!customAuthor.isBlank()) {
                entity.setAuthorName(customAuthor);
            } else if (entity.getAuthorName() == null || entity.getAuthorName().isBlank() || "GioStex Team".equals(entity.getAuthorName())) {
                entity.setAuthorName(actor.getDisplayName() != null ? actor.getDisplayName() : actor.getUsername());
            }
        }
    }

    private String strVal(Map<String, Object> map, String key) {
        if (map == null || !map.containsKey(key) || map.get(key) == null) return "";
        return String.valueOf(map.get(key)).trim();
    }
}
