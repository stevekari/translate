package com.stevechat;

import com.stevechat.dto.NewsArticleDto;
import com.stevechat.repository.NewsRepository;
import com.stevechat.service.NewsService;
import com.stevechat.service.SupabaseService;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;

class NewsEditorialTest {

    @Test
    void seedsEditorialArticlesResolvesSlugsAndUpgradesPressPhotos() {
        assertEquals(
                "https://ichef.bbci.co.uk/ace/standard/800/cpsprodpb/abc/img.jpg",
                NewsService.upgradeImageResolution("http://ichef.bbci.co.uk/ace/standard/240/cpsprodpb/abc/img.jpg")
        );

        try (ConfigurableApplicationContext ctx = new SpringApplicationBuilder(GioChatApplication.class)
                .run("--server.port=0")) {
            SupabaseService supabase = ctx.getBean(SupabaseService.class);
            assertEquals("news-images", supabase.getNewsStorageBucket());

            NewsRepository repo = ctx.getBean(NewsRepository.class);
            NewsService newsService = ctx.getBean(NewsService.class);

            List<NewsArticleDto> editorials = newsService.getEditorialArticles("all");
            assertTrue(editorials.size() >= 3, "Expected at least 3 seeded test articles");
            assertTrue(repo.count() >= 3);

            NewsArticleDto first = editorials.get(0);
            assertNotNull(first.getSlug());
            assertNotNull(first.getBadge());
            assertNotNull(first.getHook());
            assertNotNull(first.getBody());
            assertNotNull(first.getReadTime());
            assertNotNull(first.getImageAlt());
            assertEquals("16:9", first.getAspectRatio());

            Optional<NewsArticleDto> resolved = newsService.getArticleBySlug(first.getSlug());
            assertTrue(resolved.isPresent());
            assertEquals(first.getTitle(), resolved.get().getTitle());
        }
    }
}
