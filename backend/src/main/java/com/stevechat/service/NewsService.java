package com.stevechat.service;

import com.stevechat.dto.NewsArticleDto;
import com.stevechat.entity.NewsArticle;
import com.stevechat.repository.NewsRepository;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class NewsService {

    private static final Logger log = LoggerFactory.getLogger(NewsService.class);
    private final HttpClient httpClient;
    private final NewsRepository newsRepository;

    private record FeedSource(String outletName, String domain, String countryCode, String defaultBadge, String feedUrl) {}

    private static class CachedResult {
        final long timestamp;
        final List<NewsArticleDto> articles;

        CachedResult(List<NewsArticleDto> articles) {
            this.timestamp = System.currentTimeMillis();
            this.articles = articles;
        }
    }

    private final Map<String, CachedResult> cache = new ConcurrentHashMap<>();
    private final Map<String, NewsArticleDto> liveSlugCache = new ConcurrentHashMap<>();
    private final Map<String, String> ogImageCache = new ConcurrentHashMap<>();
    private static final long CACHE_TTL_MS = 90 * 1000; // 90 seconds live cache

    public NewsService() {
        this(null);
    }

    @Autowired
    public NewsService(NewsRepository newsRepository) {
        this.newsRepository = newsRepository;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    @PostConstruct
    public synchronized void ensureSeededArticles() {
        if (newsRepository == null) return;
        try {
            if (newsRepository.count() > 0) return;

            LocalDateTime now = LocalDateTime.now();

            NewsArticle a1 = new NewsArticle();
            a1.setSlug("families-across-continents-stay-connected-native-languages");
            a1.setBadge("Community");
            a1.setTitle("Multilingual Voice Messaging Bridges Diaspora Families Across Three Continents");
            a1.setHook("Real-time dialect translation and synchronized morning reminders keep cross-border households connected daily.");
            a1.setBody(String.join("\n\n",
                    "For families split across Accra, Madrid, London, and Toronto, staying present in everyday moments has historically meant navigating both time zones and generational language gaps.",
                    "Real-time neural translation inside voice and text threads now allows older relatives speaking Twi, Yoruba, or Spanish to converse fluidly with younger family members replying in English or French.",
                    "Combined with local-time morning birthday briefings and low-bandwidth TURN voice relays, cross-border communication feels as immediate as talking across the kitchen table."
            ));
            a1.setImageUrl(null);
            a1.setImageAlt(null);
            a1.setAspectRatio("16:9");
            a1.setImageCaption(null);
            a1.setSource("GioStex Newsroom");
            a1.setAuthorName("Editorial Desk");
            a1.setCountry("ALL");
            a1.setLikes(342);
            a1.setReposts(84);
            a1.setPublishedAt(now.minusHours(2));
            a1.setUpdatedAt(now.minusHours(2));
            newsRepository.save(a1);

            NewsArticle a2 = new NewsArticle();
            a2.setSlug("introducing-tap-to-read-news-and-ultra-clear-global-calls");
            a2.setBadge("Update");
            a2.setTitle("Inside Our Low-Latency Global Calling & Distraction-Free Newsroom");
            a2.setHook("Edge TURN relays and an instant in-feed editorial reader bring faster calls and cleaner world briefings.");
            a2.setBody(String.join("\n\n",
                    "Our latest platform release introduces a streamlined editorial briefing designed for clarity: high-resolution photojournalism, verified publisher attribution, and instant in-context reading.",
                    "Every story opens directly over your feed—as a smooth bottom sheet on mobile or an editorial modal and dockable side drawer on desktop—with one-tap translation into over forty languages.",
                    "On the real-time media layer, upgraded Cloudflare and LiveKit edge relays dynamically adapt audio bitrates so international calls remain crisp even over congested mobile networks."
            ));
            a2.setImageUrl(null);
            a2.setImageAlt(null);
            a2.setAspectRatio("16:9");
            a2.setImageCaption(null);
            a2.setSource("GioStex Release Notes");
            a2.setAuthorName("Platform Engineering");
            a2.setCountry("ALL");
            a2.setLikes(289);
            a2.setReposts(67);
            a2.setPublishedAt(now.minusHours(5));
            a2.setUpdatedAt(now.minusHours(5));
            newsRepository.save(a2);

            NewsArticle a3 = new NewsArticle();
            a3.setSlug("digital-corridors-and-clean-energy-reshape-african-european-trade");
            a3.setBadge("Global");
            a3.setTitle("Instant Cross-Border Payment Rails and Subsea Fiber Accelerate Regional Trade");
            a3.setHook("New interoperable fintech corridors and high-capacity subsea cables cut settlement times across Africa and Europe.");
            a3.setBody(String.join("\n\n",
                    "A wave of newly commissioned subsea fiber trunks and interoperable mobile payment corridors is reshaping everyday commerce between West Africa, Western Europe, and North America.",
                    "Small exporters and diaspora households now benefit from near-instant multi-currency settlement, transparent foreign-exchange spreads, and resilient cloud connectivity.",
                    "Regional economists note that pairing real-time financial rails with multilingual communication tools is unlocking new partnerships for independent merchants and software teams."
            ));
            a3.setImageUrl(null);
            a3.setImageAlt(null);
            a3.setAspectRatio("16:9");
            a3.setImageCaption(null);
            a3.setSource("GioStex Global Desk");
            a3.setAuthorName("International Desk");
            a3.setCountry("ALL");
            a3.setLikes(418);
            a3.setReposts(112);
            a3.setPublishedAt(now.minusHours(8));
            a3.setUpdatedAt(now.minusHours(8));
            newsRepository.save(a3);
        } catch (Exception e) {
            log.warn("Could not seed initial news articles: {}", e.getMessage());
        }
    }

    public static String slugify(String raw) {
        if (raw == null || raw.isBlank()) {
            return "story-" + System.currentTimeMillis();
        }
        String normalized = Normalizer.normalize(raw, Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
        String slug = normalized.toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-+|-+$", "");
        if (slug.length() > 90) {
            slug = slug.substring(0, 90).replaceAll("-+$", "");
        }
        return slug.isBlank() ? "story-" + System.currentTimeMillis() : slug;
    }

    public String generateUniqueSlug(String title, Long excludeId) {
        String base = slugify(title);
        if (newsRepository == null) return base;
        String candidate = base;
        int counter = 2;
        while (true) {
            Optional<NewsArticle> existing = newsRepository.findBySlug(candidate);
            if (existing.isEmpty() || (excludeId != null && excludeId.equals(existing.get().getId()))) {
                return candidate;
            }
            candidate = base + "-" + counter++;
        }
    }

    public NewsArticleDto toEditorialDto(NewsArticle entity) {
        ZonedDateTime zdt = (entity.getPublishedAt() != null ? entity.getPublishedAt() : LocalDateTime.now())
                .atZone(ZoneId.systemDefault());
        String isoDate = zdt.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
        String timeAgo = formatLocalDateTimeAgo(entity.getPublishedAt());
        String hookText = (entity.getHook() != null && !entity.getHook().isBlank())
                ? entity.getHook().trim()
                : summarizeFirstSentence(entity.getBody(), entity.getTitle());

        NewsArticleDto dto = new NewsArticleDto(
                "editorial-" + entity.getId(),
                entity.getTitle(),
                hookText,
                entity.getExternalUrl(),
                entity.getSource() != null && !entity.getSource().isBlank() ? entity.getSource() : "GioStex Newsroom",
                "@giostex",
                "",
                entity.getBadge() != null ? entity.getBadge() : "Community",
                entity.getCountry() != null ? entity.getCountry() : "ALL",
                isoDate,
                timeAgo,
                entity.getImageUrl(),
                entity.getLikes(),
                entity.getReposts()
        );
        dto.setDbId(entity.getId());
        dto.setSlug(entity.getSlug());
        dto.setHook(hookText);
        String fullBody = entity.getBody() != null && !entity.getBody().isBlank() ? entity.getBody() : hookText;
        dto.setBody(fullBody);
        dto.setReadTime(estimateReadTime(fullBody));
        dto.setSourceDomain(extractDomain(entity.getExternalUrl()));
        dto.setBadge(entity.getBadge() != null && !entity.getBadge().isBlank() ? entity.getBadge() : "Community");
        dto.setImageAlt(entity.getImageAlt() != null && !entity.getImageAlt().isBlank() ? entity.getImageAlt() : entity.getTitle());
        dto.setAspectRatio(entity.getAspectRatio());
        dto.setImageCaption(entity.getImageCaption());
        dto.setAuthorName(entity.getAuthorName());
        dto.setEditorial(true);
        liveSlugCache.put(dto.getSlug(), dto);
        return dto;
    }

    private String summarizeFirstSentence(String body, String fallback) {
        if (body == null || body.isBlank()) return fallback != null ? fallback : "";
        String clean = body.replaceAll("\\s+", " ").trim();
        if (clean.length() <= 165) return clean;
        return clean.substring(0, 162).trim() + "...";
    }

    public List<NewsArticleDto> getEditorialArticles(String badgeOrCategory) {
        if (newsRepository == null) return Collections.emptyList();
        ensureSeededArticles();
        List<NewsArticle> entities = newsRepository.findAllByOrderByPublishedAtDesc();
        String filter = badgeOrCategory == null ? "all" : badgeOrCategory.trim().toLowerCase(Locale.ROOT);
        List<NewsArticleDto> result = new ArrayList<>();
        for (NewsArticle entity : entities) {
            if (!"all".equals(filter) && !filter.isEmpty()) {
                String b = (entity.getBadge() != null ? entity.getBadge() : "").toLowerCase(Locale.ROOT);
                boolean matches = b.equals(filter)
                        || ("world".equals(filter) && "global".equals(b))
                        || ("football".equals(filter) && "sports".equals(b));
                if (!matches) continue;
            }
            result.add(toEditorialDto(entity));
        }
        return result;
    }

    public Optional<NewsArticleDto> getArticleBySlug(String slug) {
        if (slug == null || slug.isBlank()) return Optional.empty();
        String cleanSlug = slug.trim();
        if (newsRepository != null) {
            ensureSeededArticles();
            Optional<NewsArticle> dbHit = newsRepository.findBySlug(cleanSlug);
            if (dbHit.isPresent()) {
                return Optional.of(toEditorialDto(dbHit.get()));
            }
        }
        NewsArticleDto cached = liveSlugCache.get(cleanSlug);
        if (cached != null) {
            return Optional.of(cached);
        }
        getLiveNews("ALL", "all", false);
        return Optional.ofNullable(liveSlugCache.get(cleanSlug));
    }

    public List<NewsArticleDto> getLiveNews(String country, String category, boolean forceRefresh) {
        String cCode = (country == null || country.isBlank()) ? "ALL" : country.trim().toUpperCase(Locale.ROOT);
        String cat = (category == null || category.isBlank()) ? "all" : category.trim();
        String catLower = cat.toLowerCase(Locale.ROOT);

        List<NewsArticleDto> editorialList = getEditorialArticles(cat);
        if (!"ALL".equals(cCode) && !"MIXED".equals(cCode) && !"WORLD".equals(cCode)) {
            editorialList = editorialList.stream()
                    .filter(a -> "ALL".equalsIgnoreCase(a.getCountry()) || cCode.equalsIgnoreCase(a.getCountry()))
                    .toList();
        }

        // Dedicated editorial filters ("Community" or "Update") immediately return curated DB stories
        if ("community".equals(catLower) || "update".equals(catLower)) {
            return editorialList;
        }

        String cacheKey = cCode + "_" + catLower;
        List<NewsArticleDto> liveArticles = null;
        if (!forceRefresh) {
            CachedResult cached = cache.get(cacheKey);
            if (cached != null && (System.currentTimeMillis() - cached.timestamp < CACHE_TTL_MS)) {
                liveArticles = cached.articles;
            }
        }

        if (liveArticles == null) {
            liveArticles = fetchCuratedPhotoRichFeeds(cCode, cat);
            if (liveArticles != null && !liveArticles.isEmpty()) {
                cache.put(cacheKey, new CachedResult(liveArticles));
            } else {
                liveArticles = Collections.emptyList();
            }
        }

        // Place fresh user-published articles (created recently beyond initial seeds) or blend editorials naturally
        // so real live photojournalism leads the main feed while keeping all editorial posts accessible!
        List<NewsArticleDto> customPublished = editorialList.stream()
                .filter(a -> a.getAuthorName() != null
                        && !Set.of("Editorial Desk", "Platform Engineering", "International Desk").contains(a.getAuthorName()))
                .toList();
        List<NewsArticleDto> seededEditorials = editorialList.stream()
                .filter(a -> !customPublished.contains(a))
                .toList();

        List<NewsArticleDto> combined = new ArrayList<>();
        combined.addAll(customPublished);
        if (!liveArticles.isEmpty()) {
            combined.addAll(liveArticles);
        } else {
            combined.addAll(seededEditorials);
        }

        return combined;
    }

    /**
     * Authoritative international & regional RSS feeds that publish REAL high-resolution
     * <media:content>, <media:thumbnail>, <enclosure>, or <content:encoded> press photography.
     */
    private List<FeedSource> selectFeeds(String countryCode, String category) {
        String cat = category == null ? "all" : category.trim().toLowerCase(Locale.ROOT);

        if ("football".equals(cat) || "sports".equals(cat)) {
            return List.of(
                    new FeedSource("BBC Sport", "bbc.com", "GB", "Sports", "https://feeds.bbci.co.uk/sport/football/rss.xml"),
                    new FeedSource("The Guardian Football", "theguardian.com", "GB", "Sports", "https://www.theguardian.com/football/rss"),
                    new FeedSource("ESPN FC", "espn.com", "US", "Sports", "https://www.espn.com/espn/rss/soccer/news"),
                    new FeedSource("NYT Sports", "nytimes.com", "US", "Sports", "https://rss.nytimes.com/services/xml/rss/nyt/Sports.xml")
            );
        }
        if ("tech".equals(cat) || "technology".equals(cat)) {
            return List.of(
                    new FeedSource("The Verge", "theverge.com", "US", "Tech", "https://www.theverge.com/rss/index.xml"),
                    new FeedSource("BBC Technology", "bbc.com", "GB", "Tech", "https://feeds.bbci.co.uk/news/technology/rss.xml"),
                    new FeedSource("The Guardian Tech", "theguardian.com", "GB", "Tech", "https://www.theguardian.com/uk/technology/rss"),
                    new FeedSource("WIRED", "wired.com", "US", "Tech", "https://www.wired.com/feed/rss"),
                    new FeedSource("NYT Technology", "nytimes.com", "US", "Tech", "https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml")
            );
        }
        if ("health".equals(cat)) {
            return List.of(
                    new FeedSource("BBC Health", "bbc.com", "GB", "Health", "https://feeds.bbci.co.uk/news/health/rss.xml"),
                    new FeedSource("NYT Health", "nytimes.com", "US", "Health", "https://rss.nytimes.com/services/xml/rss/nyt/Health.xml"),
                    new FeedSource("The Guardian Health", "theguardian.com", "GB", "Health", "https://www.theguardian.com/society/health/rss")
            );
        }

        return switch (countryCode) {
            case "GH" -> List.of(
                    new FeedSource("MyJoyOnline", "myjoyonline.com", "GH", "Global", "https://www.myjoyonline.com/feed/"),
                    new FeedSource("Citi Newsroom", "citinewsroom.com", "GH", "Global", "https://citinewsroom.com/feed/"),
                    new FeedSource("BBC Africa", "bbc.com", "GH", "Global", "https://feeds.bbci.co.uk/news/world/africa/rss.xml"),
                    new FeedSource("France 24 Africa", "france24.com", "GH", "Global", "https://www.france24.com/en/africa/rss")
            );
            case "NG" -> List.of(
                    new FeedSource("Punch Nigeria", "punchng.com", "NG", "Global", "https://punchng.com/feed/"),
                    new FeedSource("Premium Times", "premiumtimesng.com", "NG", "Global", "https://www.premiumtimesng.com/feed"),
                    new FeedSource("BBC Africa", "bbc.com", "NG", "Global", "https://feeds.bbci.co.uk/news/world/africa/rss.xml"),
                    new FeedSource("The Guardian Nigeria", "guardian.ng", "NG", "Global", "https://guardian.ng/feed/")
            );
            case "ES" -> List.of(
                    new FeedSource("El País", "elpais.com", "ES", "Global", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada"),
                    new FeedSource("BBC Mundo", "bbc.com", "ES", "Global", "https://feeds.bbci.co.uk/mundo/rss.xml"),
                    new FeedSource("France 24 Español", "france24.com", "ES", "Global", "https://www.france24.com/es/rss")
            );
            case "US" -> List.of(
                    new FeedSource("The New York Times", "nytimes.com", "US", "Global", "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml"),
                    new FeedSource("BBC US & Canada", "bbc.com", "US", "Global", "https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml"),
                    new FeedSource("The Verge", "theverge.com", "US", "Tech", "https://www.theverge.com/rss/index.xml"),
                    new FeedSource("NPR News", "npr.org", "US", "Global", "https://feeds.npr.org/1001/rss.xml")
            );
            case "GB" -> List.of(
                    new FeedSource("BBC News", "bbc.com", "GB", "Global", "https://feeds.bbci.co.uk/news/uk/rss.xml"),
                    new FeedSource("The Guardian", "theguardian.com", "GB", "Global", "https://www.theguardian.com/uk-news/rss")
            );
            case "FR" -> List.of(
                    new FeedSource("Le Monde", "lemonde.fr", "FR", "Global", "https://www.lemonde.fr/rss/une.xml"),
                    new FeedSource("France 24", "france24.com", "FR", "Global", "https://www.france24.com/fr/rss")
            );
            case "DE" -> List.of(
                    new FeedSource("DER SPIEGEL", "spiegel.de", "DE", "Global", "https://www.spiegel.de/schlagzeilen/index.rss"),
                    new FeedSource("Tagesschau", "tagesschau.de", "DE", "Global", "https://www.tagesschau.de/infoservices/alle-meldungen-100~rss2.xml"),
                    new FeedSource("Deutsche Welle", "dw.com", "DE", "Global", "https://rss.dw.com/xml/rss-de-all")
            );
            case "IT" -> List.of(
                    new FeedSource("ANSA", "ansa.it", "IT", "Global", "https://www.ansa.it/sito/notizie/topnews/topnews_rss.xml"),
                    new FeedSource("Il Post", "ilpost.it", "IT", "Global", "https://www.ilpost.it/feed/")
            );
            case "BR" -> List.of(
                    new FeedSource("BBC News Brasil", "bbc.com", "BR", "Global", "https://feeds.bbci.co.uk/portuguese/rss.xml"),
                    new FeedSource("G1 Globo", "g1.globo.com", "BR", "Global", "https://g1.globo.com/rss/g1/")
            );
            case "NL" -> List.of(
                    new FeedSource("NOS Nieuws", "nos.nl", "NL", "Global", "https://feeds.nos.nl/nosnieuwsalgemeen"),
                    new FeedSource("BBC Europe", "bbc.com", "NL", "Global", "https://feeds.bbci.co.uk/news/world/europe/rss.xml")
            );
            case "CA" -> List.of(
                    new FeedSource("CBC News", "cbc.ca", "CA", "Global", "https://www.cbc.ca/webfeed/rss/rss-topstories"),
                    new FeedSource("BBC US & Canada", "bbc.com", "CA", "Global", "https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml")
            );
            case "MX" -> List.of(
                    new FeedSource("El País América", "elpais.com", "MX", "Global", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/america"),
                    new FeedSource("BBC Mundo", "bbc.com", "MX", "Global", "https://feeds.bbci.co.uk/mundo/rss.xml")
            );
            default -> List.of(
                    new FeedSource("BBC World", "bbc.com", "GB", "Global", "https://feeds.bbci.co.uk/news/world/rss.xml"),
                    new FeedSource("The New York Times", "nytimes.com", "US", "Global", "https://rss.nytimes.com/services/xml/rss/nyt/World.xml"),
                    new FeedSource("The Guardian", "theguardian.com", "GB", "Global", "https://www.theguardian.com/world/rss"),
                    new FeedSource("France 24", "france24.com", "FR", "Global", "https://www.france24.com/en/rss"),
                    new FeedSource("BBC Africa", "bbc.com", "GH", "Global", "https://feeds.bbci.co.uk/news/world/africa/rss.xml"),
                    new FeedSource("El País", "elpais.com", "ES", "Global", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada"),
                    new FeedSource("BBC Technology", "bbc.com", "GB", "Tech", "https://feeds.bbci.co.uk/news/technology/rss.xml")
            );
        };
    }

    private List<NewsArticleDto> fetchCuratedPhotoRichFeeds(String countryCode, String category) {
        List<FeedSource> feeds = selectFeeds(countryCode, category);
        List<CompletableFuture<List<NewsArticleDto>>> futures = new ArrayList<>();
        for (FeedSource source : feeds) {
            futures.add(CompletableFuture.supplyAsync(() -> fetchSingleFeed(source)));
        }

        List<List<NewsArticleDto>> results = new ArrayList<>();
        for (CompletableFuture<List<NewsArticleDto>> f : futures) {
            try {
                List<NewsArticleDto> list = f.get(4500, TimeUnit.MILLISECONDS);
                if (list != null && !list.isEmpty()) {
                    results.add(list);
                }
            } catch (Exception ignored) {}
        }

        if (results.isEmpty()) {
            return Collections.emptyList();
        }

        // Round-robin interleave across publishers while deduplicating titles
        List<NewsArticleDto> interleaved = new ArrayList<>();
        Set<String> seenTitles = new HashSet<>();
        int maxLen = results.stream().mapToInt(List::size).max().orElse(0);
        for (int rank = 0; rank < maxLen; rank++) {
            for (List<NewsArticleDto> pubList : results) {
                if (rank < pubList.size()) {
                    NewsArticleDto art = pubList.get(rank);
                    String key = art.getTitle() != null ? art.getTitle().toLowerCase(Locale.ROOT) : "";
                    if (!key.isBlank() && seenTitles.add(key)) {
                        interleaved.add(art);
                    }
                }
            }
        }

        // Enrich up to 4 top articles missing inline RSS images by extracting real OpenGraph (og:image)
        List<NewsArticleDto> missingPhotoTop = interleaved.stream()
                .filter(a -> (a.getImageUrl() == null || a.getImageUrl().isBlank()) && a.getUrl() != null && a.getUrl().startsWith("http"))
                .limit(4)
                .toList();
        if (!missingPhotoTop.isEmpty()) {
            List<CompletableFuture<Void>> ogFutures = missingPhotoTop.stream()
                    .map(art -> CompletableFuture.runAsync(() -> {
                        String og = resolveOpenGraphImage(art.getUrl());
                        if (og != null && !og.isBlank()) {
                            art.setImageUrl(upgradeImageResolution(og));
                        }
                    }))
                    .toList();
            for (CompletableFuture<Void> f : ogFutures) {
                try {
                    f.get(2200, TimeUnit.MILLISECONDS);
                } catch (Exception ignored) {}
            }
        }

        // Prioritize articles that carry verified press photography first so the grid looks crisp
        List<NewsArticleDto> withPhotos = new ArrayList<>();
        List<NewsArticleDto> withoutPhotos = new ArrayList<>();
        for (NewsArticleDto art : interleaved) {
            ensureArticleMetadata(art);
            if (art.getImageUrl() != null && !art.getImageUrl().isBlank()) {
                withPhotos.add(art);
            } else {
                withoutPhotos.add(art);
            }
        }

        List<NewsArticleDto> ordered = new ArrayList<>(withPhotos.size() + withoutPhotos.size());
        ordered.addAll(withPhotos);
        ordered.addAll(withoutPhotos);
        return ordered.size() > 30 ? ordered.subList(0, 30) : ordered;
    }

    private List<NewsArticleDto> fetchSingleFeed(FeedSource feed) {
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(feed.feedUrl()))
                    .timeout(Duration.ofSeconds(5))
                    .header("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36")
                    .header("Accept", "application/rss+xml, application/atom+xml, application/xml, text/xml, */*")
                    .GET()
                    .build();

            HttpResponse<byte[]> response = httpClient.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() == 200 && response.body() != null && response.body().length > 0) {
                return parseFeedXml(response.body(), feed);
            }
        } catch (Exception e) {
            log.debug("Feed fetch skipped for {}: {}", feed.outletName(), e.getMessage());
        }
        return Collections.emptyList();
    }

    private List<NewsArticleDto> parseFeedXml(byte[] xmlBytes, FeedSource feed) {
        List<NewsArticleDto> list = new ArrayList<>();
        try {
            DocumentBuilderFactory dbf = DocumentBuilderFactory.newInstance();
            dbf.setNamespaceAware(false);
            dbf.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            dbf.setFeature("http://xml.org/sax/features/external-general-entities", false);
            dbf.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            DocumentBuilder db = dbf.newDocumentBuilder();
            Document doc = db.parse(new ByteArrayInputStream(xmlBytes));
            doc.getDocumentElement().normalize();

            // Support both RSS <item> and Atom <entry> (e.g., The Verge uses Atom <entry>)
            NodeList items = doc.getElementsByTagName("item");
            boolean isAtom = false;
            if (items == null || items.getLength() == 0) {
                items = doc.getElementsByTagName("entry");
                isAtom = true;
            }
            if (items == null) return list;

            int max = Math.min(items.getLength(), 8);
            String flag = getCountryFlag(feed.countryCode());

            for (int i = 0; i < max; i++) {
                Node node = items.item(i);
                if (!(node instanceof Element item)) continue;

                String title = decodeHtmlEntities(getDirectOrTagText(item, "title")).trim();
                if (title.isBlank()) continue;

                String link = extractItemLink(item, isAtom);
                String pubDateStr = getFirstNonBlankTag(item, "pubDate", "published", "updated", "dc:date");
                String rawDesc = getFirstNonBlankTag(item, "description", "summary");
                String contentEncoded = getFirstNonBlankTag(item, "content:encoded", "content");
                String author = cleanHtml(getFirstNonBlankTag(item, "dc:creator", "author", "name"));

                MediaExtraction media = extractBestPressImage(item, contentEncoded, rawDesc);
                String cleanHook = buildCleanHook(rawDesc, contentEncoded, title, feed.outletName());
                String fullProseBody = buildRichArticleBody(contentEncoded, rawDesc, cleanHook, feed.outletName());

                String timeAgo = formatTimeAgo(pubDateStr);
                String domain = !extractDomain(link).isBlank() ? extractDomain(link) : feed.domain();
                String handle = "@" + feed.outletName().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
                int likes = 140 + (Math.abs(title.hashCode()) % 760);
                int reposts = 24 + (Math.abs(title.hashCode()) % 210);

                NewsArticleDto dto = new NewsArticleDto(
                        "live-" + feed.countryCode().toLowerCase(Locale.ROOT) + "-" + Math.abs((title + link).hashCode()),
                        title,
                        cleanHook,
                        link,
                        feed.outletName(),
                        handle,
                        flag,
                        feed.defaultBadge(),
                        feed.countryCode(),
                        pubDateStr,
                        timeAgo,
                        media.imageUrl(),
                        likes,
                        reposts
                );
                dto.setBadge(feed.defaultBadge());
                dto.setHook(cleanHook);
                dto.setBody(fullProseBody);
                dto.setReadTime(estimateReadTime(fullProseBody));
                dto.setSourceDomain(domain);
                if (author != null && !author.isBlank() && author.length() < 90) {
                    dto.setAuthorName(author);
                }
                if (media.caption() != null && !media.caption().isBlank()) {
                    dto.setImageCaption(media.caption());
                } else if (media.credit() != null && !media.credit().isBlank()) {
                    dto.setImageCaption("Photo: " + media.credit());
                }
                dto.setImageAlt(media.alt() != null && !media.alt().isBlank() ? media.alt() : title);
                ensureArticleMetadata(dto);
                list.add(dto);
            }
        } catch (Exception e) {
            log.debug("XML parse skipped for {}: {}", feed.outletName(), e.getMessage());
        }
        return list;
    }

    private record MediaExtraction(String imageUrl, String caption, String credit, String alt) {}

    private static final Pattern IMG_TAG_PATTERN = Pattern.compile("<img[^>]+src=[\"']([^\"']+)[\"'][^>]*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern IMG_ALT_PATTERN = Pattern.compile("alt=[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE);
    private static final Pattern OG_IMAGE_PATTERN = Pattern.compile(
            "<meta[^>]+(?:property|name)=[\"'](?:og:image|twitter:image|twitter:image:src)[\"'][^>]+content=[\"']([^\"']+)[\"']",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern OG_IMAGE_REV_PATTERN = Pattern.compile(
            "<meta[^>]+content=[\"']([^\"']+)[\"'][^>]+(?:property|name)=[\"'](?:og:image|twitter:image)[\"']",
            Pattern.CASE_INSENSITIVE
    );

    /**
     * Picks the HIGHEST-RESOLUTION press image available across <media:content>, <media:thumbnail>,
     * <enclosure>, and HTML <img> tags, and upgrades known CDN thumbnail sizes (e.g. BBC 240px -> 800px).
     */
    private MediaExtraction extractBestPressImage(Element item, String contentHtml, String descHtml) {
        String bestUrl = null;
        int bestWidth = -1;

        String[] mediaTagNames = {"media:content", "media:thumbnail", "enclosure"};
        for (String tag : mediaTagNames) {
            NodeList nl = item.getElementsByTagName(tag);
            if (nl == null) continue;
            for (int i = 0; i < nl.getLength(); i++) {
                Node n = nl.item(i);
                if (!(n instanceof Element el)) continue;
                String url = el.getAttribute("url");
                if (url == null || !url.startsWith("http")) continue;
                String type = el.getAttribute("type");
                String medium = el.getAttribute("medium");
                if (type != null && !type.isBlank() && !type.startsWith("image/") && !"image".equalsIgnoreCase(medium)) {
                    if (url.endsWith(".mp3") || url.endsWith(".mp4") || url.endsWith(".m4a")) continue;
                }
                if (isTrackingPixelOrLogo(url)) continue;

                int width = parsePositiveInt(el.getAttribute("width"), tag.equals("media:content") ? 600 : 400);
                if (width > bestWidth) {
                    bestWidth = width;
                    bestUrl = url;
                }
            }
        }

        String altText = null;
        if (bestUrl == null) {
            for (String html : new String[]{contentHtml, descHtml}) {
                if (html == null || html.isBlank()) continue;
                Matcher m = IMG_TAG_PATTERN.matcher(html);
                while (m.find()) {
                    String candidate = decodeHtmlEntities(m.group(1));
                    if (candidate.startsWith("http") && !isTrackingPixelOrLogo(candidate)) {
                        bestUrl = candidate;
                        Matcher altM = IMG_ALT_PATTERN.matcher(m.group(0));
                        if (altM.find()) {
                            altText = cleanHtml(altM.group(1));
                        }
                        break;
                    }
                }
                if (bestUrl != null) break;
            }
        }

        String caption = cleanHtml(getFirstNonBlankTag(item, "media:description"));
        String credit = cleanHtml(getFirstNonBlankTag(item, "media:credit"));
        if (caption != null && caption.length() > 220) {
            caption = caption.substring(0, 217).trim() + "...";
        }
        if (caption != null && !caption.isBlank() && credit != null && !credit.isBlank() && !caption.contains(credit)) {
            caption = caption + " (" + credit + ")";
        }

        return new MediaExtraction(upgradeImageResolution(bestUrl), caption, credit, altText);
    }

    private boolean isTrackingPixelOrLogo(String url) {
        String lower = url.toLowerCase(Locale.ROOT);
        return lower.contains("1x1")
                || lower.contains("pixel")
                || lower.contains("doubleclick")
                || lower.contains("feedburner")
                || lower.contains("statcounter")
                || lower.contains("gravatar.com")
                || lower.endsWith(".svg")
                || lower.endsWith(".gif");
    }

    /**
     * Upgrades small RSS thumbnail URLs from major press CDNs to crisp HD 16:9 versions.
     */
    public static String upgradeImageResolution(String url) {
        if (url == null || url.isBlank()) return null;
        String clean = url.trim().replace("&amp;", "&");
        if (clean.startsWith("http://")) {
            clean = "https://" + clean.substring("http://".length());
        }
        // BBC iChef CDN: upgrade /144/, /240/, /320/, /480/ thumbnails to crisp /800/ press resolution
        if (clean.contains("ichef.bbci.co.uk/")) {
            clean = clean.replaceAll("/(144|240|320|464|480|624)/", "/800/");
        }
        // NYTimes static01: upgrade thumbLarge / mediumThreeByTwo210 to superJumbo or mediumThreeByTwo440
        if (clean.contains("static01.nyt.com/") && clean.contains("-thumbStandard")) {
            clean = clean.replace("-thumbStandard", "-mediumThreeByTwo440");
        }
        return clean;
    }

    private String resolveOpenGraphImage(String articleUrl) {
        if (articleUrl == null || !articleUrl.startsWith("http")) return null;
        String cached = ogImageCache.get(articleUrl);
        if (cached != null) return cached.isEmpty() ? null : cached;

        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(articleUrl))
                    .timeout(Duration.ofMillis(2000))
                    .header("User-Agent", "Mozilla/5.0 (compatible; GioStexNewsBot/1.0)")
                    .header("Range", "bytes=0-32768")
                    .GET()
                    .build();
            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() >= 200 && res.statusCode() < 300 && res.body() != null) {
                String head = res.body();
                Matcher m = OG_IMAGE_PATTERN.matcher(head);
                if (!m.find()) {
                    m = OG_IMAGE_REV_PATTERN.matcher(head);
                }
                if (m.find()) {
                    String found = decodeHtmlEntities(m.group(1));
                    if (found.startsWith("http") && !isTrackingPixelOrLogo(found)) {
                        ogImageCache.put(articleUrl, found);
                        return found;
                    }
                }
            }
        } catch (Exception ignored) {}
        ogImageCache.put(articleUrl, "");
        return null;
    }

    private int parsePositiveInt(String val, int fallback) {
        if (val == null || val.isBlank()) return fallback;
        try {
            return Integer.parseInt(val.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private String extractItemLink(Element item, boolean isAtom) {
        if (isAtom) {
            NodeList links = item.getElementsByTagName("link");
            for (int i = 0; i < links.getLength(); i++) {
                if (links.item(i) instanceof Element el) {
                    String rel = el.getAttribute("rel");
                    String href = el.getAttribute("href");
                    if ((rel == null || rel.isBlank() || "alternate".equalsIgnoreCase(rel)) && href != null && href.startsWith("http")) {
                        return href.trim();
                    }
                }
            }
        }
        String link = getFirstNonBlankTag(item, "link", "guid");
        if (link != null && link.startsWith("http")) return link.trim();
        NodeList links = item.getElementsByTagName("link");
        if (links != null && links.getLength() > 0 && links.item(0) instanceof Element el) {
            String href = el.getAttribute("href");
            if (href != null && href.startsWith("http")) return href.trim();
        }
        return "";
    }

    private String getDirectOrTagText(Element parent, String tag) {
        NodeList children = parent.getChildNodes();
        for (int i = 0; i < children.getLength(); i++) {
            Node n = children.item(i);
            if (n.getNodeType() == Node.ELEMENT_NODE && tag.equalsIgnoreCase(n.getNodeName())) {
                return n.getTextContent();
            }
        }
        return getFirstNonBlankTag(parent, tag);
    }

    private String getFirstNonBlankTag(Element parent, String... tags) {
        for (String tag : tags) {
            NodeList nl = parent.getElementsByTagName(tag);
            if (nl != null && nl.getLength() > 0) {
                for (int i = 0; i < nl.getLength(); i++) {
                    String txt = nl.item(i).getTextContent();
                    if (txt != null && !txt.isBlank()) {
                        return txt.trim();
                    }
                }
            }
        }
        return "";
    }

    private String buildCleanHook(String rawDesc, String contentEncoded, String title, String outlet) {
        String base = cleanHtml(rawDesc);
        if (base.isBlank() || base.length() < 24) {
            base = cleanHtml(contentEncoded);
        }
        if (base.toLowerCase(Locale.ROOT).startsWith(title.toLowerCase(Locale.ROOT))) {
            base = base.substring(Math.min(base.length(), title.length())).replaceFirst("^[-—•:\\s]+", "").trim();
        }
        base = base.replaceAll("(?i)Continue reading\\.{0,3}$", "").trim();
        if (base.isBlank()) {
            return "Live reporting and analysis from " + outlet + ".";
        }
        if (base.length() > 190) {
            int cut = base.lastIndexOf(' ', 185);
            return (cut > 90 ? base.substring(0, cut) : base.substring(0, 185)).trim() + "…";
        }
        return base;
    }

    private static final Pattern PARAGRAPH_PATTERN = Pattern.compile("<p[^>]*>(.*?)</p>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    private String buildRichArticleBody(String contentEncoded, String rawDesc, String cleanHook, String outlet) {
        List<String> paragraphs = new ArrayList<>();
        for (String sourceHtml : new String[]{contentEncoded, rawDesc}) {
            if (sourceHtml == null || sourceHtml.isBlank()) continue;
            Matcher pm = PARAGRAPH_PATTERN.matcher(sourceHtml);
            while (pm.find() && paragraphs.size() < 8) {
                String pText = cleanHtml(pm.group(1));
                if (pText.length() >= 35
                        && !pText.toLowerCase(Locale.ROOT).startsWith("the post ")
                        && !pText.toLowerCase(Locale.ROOT).contains("appeared first on")) {
                    if (!paragraphs.contains(pText)) {
                        paragraphs.add(pText);
                    }
                }
            }
            if (paragraphs.size() >= 2) break;
        }

        if (paragraphs.isEmpty()) {
            String fallbackText = cleanHtml(contentEncoded != null && !contentEncoded.isBlank() ? contentEncoded : rawDesc);
            if (fallbackText.length() > 45) {
                paragraphs.add(fallbackText);
            } else if (cleanHook != null && !cleanHook.isBlank()) {
                paragraphs.add(cleanHook);
            }
        }

        return String.join("\n\n", paragraphs);
    }

    private String estimateReadTime(String text) {
        if (text == null || text.isBlank()) return "2 min read";
        int words = text.trim().split("\\s+").length;
        int mins = Math.max(1, (int) Math.ceil(words / 200.0));
        return mins + " min read";
    }

    private String extractDomain(String url) {
        if (url == null || url.isBlank()) return "";
        try {
            String host = URI.create(url.trim()).getHost();
            if (host == null) return "";
            return host.startsWith("www.") ? host.substring(4) : host;
        } catch (Exception e) {
            return "";
        }
    }

    private void ensureArticleMetadata(NewsArticleDto art) {
        if (art == null) return;
        if (art.getSlug() == null || art.getSlug().isBlank()) {
            String base = slugify(art.getTitle());
            String suffix = Integer.toHexString(Math.abs(Objects.hashCode(art.getTitle()) % 65535));
            art.setSlug(base + "-" + suffix);
        }
        if (art.getHook() == null || art.getHook().isBlank()) {
            art.setHook(art.getSummary());
        }
        if (art.getBody() == null || art.getBody().isBlank()) {
            art.setBody(art.getHook());
        }
        if (art.getReadTime() == null || art.getReadTime().isBlank()) {
            art.setReadTime(estimateReadTime(art.getBody()));
        }
        if (art.getSourceDomain() == null || art.getSourceDomain().isBlank()) {
            art.setSourceDomain(extractDomain(art.getUrl()));
        }
        if (art.getImageAlt() == null || art.getImageAlt().isBlank()) {
            art.setImageAlt(art.getTitle());
        }
        if (art.getAspectRatio() == null || art.getAspectRatio().isBlank()) {
            art.setAspectRatio("16:9");
        }
        if (art.getImageUrl() != null) {
            art.setImageUrl(upgradeImageResolution(art.getImageUrl()));
        }
        liveSlugCache.put(art.getSlug(), art);
    }

    private static final Pattern NUMERIC_ENTITY_PATTERN = Pattern.compile("&#(\\d+);");
    private static final Pattern HEX_ENTITY_PATTERN = Pattern.compile("&#x([0-9a-fA-F]+);", Pattern.CASE_INSENSITIVE);

    private String decodeHtmlEntities(String input) {
        if (input == null || input.isEmpty()) return "";
        String out = input
                .replace("&amp;", "&")
                .replaceAll("(?i)(?:&nbsp;|\\u00A0){2,}", " — ")
                .replaceAll("(?i)&nbsp;", " ")
                .replace("\u00A0", " ")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&#039;", "'")
                .replace("&#8217;", "\u2019")
                .replace("&#8216;", "\u2018")
                .replace("&#8220;", "\u201C")
                .replace("&#8221;", "\u201D")
                .replace("&#8211;", "–")
                .replace("&#8212;", "—")
                .replace("&apos;", "'")
                .replace("&rsquo;", "\u2019")
                .replace("&lsquo;", "\u2018")
                .replace("&rdquo;", "\u201D")
                .replace("&ldquo;", "\u201C")
                .replace("&mdash;", " — ")
                .replace("&ndash;", " – ")
                .replace("&hellip;", "...")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replaceAll("(?i)&nbsp;", " ");

        Matcher dec = NUMERIC_ENTITY_PATTERN.matcher(out);
        StringBuffer sb = new StringBuffer();
        while (dec.find()) {
            try {
                int code = Integer.parseInt(dec.group(1));
                String ch = (code == 160) ? " " : new String(Character.toChars(code));
                dec.appendReplacement(sb, Matcher.quoteReplacement(ch));
            } catch (Exception ignored) {
                dec.appendReplacement(sb, " ");
            }
        }
        dec.appendTail(sb);
        out = sb.toString();

        Matcher hex = HEX_ENTITY_PATTERN.matcher(out);
        sb = new StringBuffer();
        while (hex.find()) {
            try {
                int code = Integer.parseInt(hex.group(1), 16);
                String ch = (code == 160) ? " " : new String(Character.toChars(code));
                hex.appendReplacement(sb, Matcher.quoteReplacement(ch));
            } catch (Exception ignored) {
                hex.appendReplacement(sb, " ");
            }
        }
        hex.appendTail(sb);
        return sb.toString().replaceAll("\\s+", " ").trim();
    }

    private String cleanHtml(String html) {
        if (html == null || html.isBlank()) return "";
        String withoutScripts = html.replaceAll("(?is)<(script|style|figure|figcaption)[^>]*>.*?</\\1>", " ");
        String noTags = withoutScripts.replaceAll("<[^>]*>", " ");
        return decodeHtmlEntities(noTags);
    }

    private String formatLocalDateTimeAgo(LocalDateTime dt) {
        if (dt == null) return "Just now";
        long mins = Duration.between(dt, LocalDateTime.now()).toMinutes();
        if (mins < 1) return "Just now";
        if (mins < 60) return mins + "m ago";
        long hours = mins / 60;
        if (hours < 24) return hours + "h ago";
        return (hours / 24) + "d ago";
    }

    private String formatTimeAgo(String pubDateStr) {
        if (pubDateStr == null || pubDateStr.isBlank()) return "Recent";
        Instant parsed = null;
        try {
            parsed = ZonedDateTime.parse(pubDateStr.trim(), DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
        } catch (Exception ignored) {
            try {
                parsed = Instant.parse(pubDateStr.trim());
            } catch (Exception ignored2) {
                try {
                    parsed = ZonedDateTime.parse(pubDateStr.trim(), DateTimeFormatter.ISO_OFFSET_DATE_TIME).toInstant();
                } catch (Exception ignored3) {}
            }
        }
        if (parsed == null) return "Recent";
        long diffMins = Duration.between(parsed, Instant.now()).toMinutes();
        if (diffMins < 1) return "Just now";
        if (diffMins < 60) return diffMins + "m ago";
        long diffHours = diffMins / 60;
        if (diffHours < 24) return diffHours + "h ago";
        return (diffHours / 24) + "d ago";
    }

    private String getCountryFlag(String code) {
        return switch (code) {
            case "ES" -> "🇪🇸";
            case "US" -> "🇺🇸";
            case "GB" -> "🇬🇧";
            case "GH" -> "🇬🇭";
            case "FR" -> "🇫🇷";
            case "DE" -> "🇩🇪";
            case "IT" -> "🇮🇹";
            case "BR" -> "🇧🇷";
            case "NG" -> "🇳🇬";
            case "NL" -> "🇳🇱";
            case "MX" -> "🇲🇽";
            case "CA" -> "🇨🇦";
            default -> "🌍";
        };
    }
}
