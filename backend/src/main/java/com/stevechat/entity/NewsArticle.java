package com.stevechat.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "news", indexes = {
        @Index(name = "idx_news_slug", columnList = "slug", unique = true),
        @Index(name = "idx_news_published_at", columnList = "publishedAt")
})
public class NewsArticle {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 200)
    private String slug;

    @Column(nullable = false, length = 300)
    private String title;

    @Column(length = 380)
    private String hook;

    @Column(columnDefinition = "TEXT")
    private String body;

    @Column(nullable = false, length = 40)
    private String badge = "Community"; // Community, Update, Global, Tech, Sports, Health

    @Column(name = "image_url", length = 2048)
    private String imageUrl;

    @Column(name = "image_alt", length = 400)
    private String imageAlt;

    @Column(name = "aspect_ratio", length = 16)
    private String aspectRatio = "16:9"; // "16:9" or "4:3"

    @Column(name = "image_caption", length = 400)
    private String imageCaption;

    @Column(length = 120)
    private String source = "GioStex Newsroom";

    @Column(name = "author_name", length = 120)
    private String authorName = "GioStex Team";

    @Column(name = "author_id")
    private Long authorId;

    @Column(name = "external_url", length = 2048)
    private String externalUrl;

    @Column(length = 16)
    private String country = "ALL";

    private int likes = 128;

    private int reposts = 34;

    private LocalDateTime publishedAt = LocalDateTime.now();

    private LocalDateTime updatedAt = LocalDateTime.now();

    public NewsArticle() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getSlug() { return slug; }
    public void setSlug(String slug) { this.slug = slug; }

    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }

    public String getHook() { return hook; }
    public void setHook(String hook) { this.hook = hook; }

    public String getBody() { return body; }
    public void setBody(String body) { this.body = body; }

    public String getBadge() { return badge; }
    public void setBadge(String badge) { this.badge = badge; }

    public String getImageUrl() { return imageUrl; }
    public void setImageUrl(String imageUrl) { this.imageUrl = imageUrl; }

    public String getImageAlt() { return imageAlt; }
    public void setImageAlt(String imageAlt) { this.imageAlt = imageAlt; }

    public String getAspectRatio() {
        return (aspectRatio == null || aspectRatio.isBlank()) ? "16:9" : aspectRatio;
    }
    public void setAspectRatio(String aspectRatio) {
        this.aspectRatio = ("4:3".equals(aspectRatio)) ? "4:3" : "16:9";
    }

    public String getImageCaption() { return imageCaption; }
    public void setImageCaption(String imageCaption) { this.imageCaption = imageCaption; }

    public String getSource() { return source; }
    public void setSource(String source) { this.source = source; }

    public String getAuthorName() { return authorName; }
    public void setAuthorName(String authorName) { this.authorName = authorName; }

    public Long getAuthorId() { return authorId; }
    public void setAuthorId(Long authorId) { this.authorId = authorId; }

    public String getExternalUrl() { return externalUrl; }
    public void setExternalUrl(String externalUrl) { this.externalUrl = externalUrl; }

    public String getCountry() { return country; }
    public void setCountry(String country) { this.country = country; }

    public int getLikes() { return likes; }
    public void setLikes(int likes) { this.likes = likes; }

    public int getReposts() { return reposts; }
    public void setReposts(int reposts) { this.reposts = reposts; }

    public LocalDateTime getPublishedAt() { return publishedAt; }
    public void setPublishedAt(LocalDateTime publishedAt) { this.publishedAt = publishedAt; }

    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
