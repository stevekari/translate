package com.stevechat.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "community_polls")
public class Poll {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(unique = true, length = 120)
    private String slug;

    @Column(nullable = false, length = 30)
    private String category = "WORLD"; // WORLD | HEALTH | SPORTS

    @Column(length = 320)
    private String headlineContext;

    @Column(length = 120)
    private String sourceName;

    @Column(length = 1024)
    private String articleUrl;

    @Column(nullable = false, length = 300)
    private String question;

    @Column(nullable = false, length = 2000)
    private String optionsJson; // JSON array of { "label": "...", "seedVotes": 0 }

    @Column(length = 100)
    private String createdBy = "GioStex News Desk";

    private LocalDateTime createdAt = LocalDateTime.now();

    private LocalDateTime expiresAt = LocalDateTime.now().plusDays(5);

    public Poll() {}

    public Poll(String slug,
                String category,
                String headlineContext,
                String sourceName,
                String articleUrl,
                String question,
                String optionsJson,
                String createdBy) {
        this.slug = slug;
        this.category = category;
        this.headlineContext = headlineContext;
        this.sourceName = sourceName;
        this.articleUrl = articleUrl;
        this.question = question;
        this.optionsJson = optionsJson;
        this.createdBy = createdBy != null ? createdBy : "GioStex News Desk";
        this.createdAt = LocalDateTime.now();
        this.expiresAt = LocalDateTime.now().plusDays(5);
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getSlug() { return slug; }
    public void setSlug(String slug) { this.slug = slug; }

    public String getCategory() { return category; }
    public void setCategory(String category) { this.category = category; }

    public String getHeadlineContext() { return headlineContext; }
    public void setHeadlineContext(String headlineContext) { this.headlineContext = headlineContext; }

    public String getSourceName() { return sourceName; }
    public void setSourceName(String sourceName) { this.sourceName = sourceName; }

    public String getArticleUrl() { return articleUrl; }
    public void setArticleUrl(String articleUrl) { this.articleUrl = articleUrl; }

    public String getQuestion() { return question; }
    public void setQuestion(String question) { this.question = question; }

    public String getOptionsJson() { return optionsJson; }
    public void setOptionsJson(String optionsJson) { this.optionsJson = optionsJson; }

    public String getCreatedBy() { return createdBy; }
    public void setCreatedBy(String createdBy) { this.createdBy = createdBy; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public LocalDateTime getExpiresAt() { return expiresAt; }
    public void setExpiresAt(LocalDateTime expiresAt) { this.expiresAt = expiresAt; }
}
