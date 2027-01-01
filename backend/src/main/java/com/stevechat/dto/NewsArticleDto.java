package com.stevechat.dto;

public class NewsArticleDto {
    private String id;
    private Long dbId;
    private String slug;
    private String title;
    private String hook;
    private String summary;
    private String body;
    private String badge;
    private String url;
    private String source;
    private String sourceDomain;
    private String readTime;
    private String authorName;
    private String handle;
    private String sourceLogo;
    private String category;
    private String country;
    private String pubDate;
    private String timeAgo;
    private String imageUrl;
    private String imageAlt;
    private String aspectRatio;
    private String imageCaption;
    private boolean editorial;
    private int likes;
    private int reposts;

    public NewsArticleDto() {}

    public NewsArticleDto(String id, String title, String summary, String url, String source,
                          String handle, String sourceLogo, String category, String country,
                          String pubDate, String timeAgo, String imageUrl, int likes, int reposts) {
        this.id = id;
        this.title = title;
        this.summary = summary;
        this.hook = summary;
        this.url = url;
        this.source = source;
        this.handle = handle;
        this.sourceLogo = sourceLogo;
        this.category = category;
        this.badge = mapBadgeFromCategory(category, country);
        this.country = country;
        this.pubDate = pubDate;
        this.timeAgo = timeAgo;
        this.imageUrl = imageUrl;
        this.imageAlt = title;
        this.aspectRatio = "16:9";
        this.likes = likes;
        this.reposts = reposts;
    }

    private static String mapBadgeFromCategory(String category, String country) {
        if (category != null) {
            String c = category.trim().toLowerCase();
            if (c.contains("community")) return "Community";
            if (c.contains("update")) return "Update";
            if (c.contains("tech")) return "Tech";
            if (c.contains("foot") || c.contains("sport")) return "Sports";
            if (c.contains("health")) return "Health";
            if (c.contains("world") || c.contains("global") || c.equals("all")) return "Global";
        }
        if (country != null && !"ALL".equalsIgnoreCase(country) && !"WORLD".equalsIgnoreCase(country)) {
            return country.toUpperCase();
        }
        return "Global";
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public Long getDbId() { return dbId; }
    public void setDbId(Long dbId) { this.dbId = dbId; }

    public String getSlug() { return slug; }
    public void setSlug(String slug) { this.slug = slug; }

    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }

    public String getHook() { return hook; }
    public void setHook(String hook) { this.hook = hook; }

    public String getSummary() { return summary; }
    public void setSummary(String summary) { this.summary = summary; }

    public String getBody() { return body; }
    public void setBody(String body) { this.body = body; }

    public String getBadge() { return badge; }
    public void setBadge(String badge) { this.badge = badge; }

    public String getUrl() { return url; }
    public void setUrl(String url) { this.url = url; }

    public String getSource() { return source; }
    public void setSource(String source) { this.source = source; }

    public String getSourceDomain() { return sourceDomain; }
    public void setSourceDomain(String sourceDomain) { this.sourceDomain = sourceDomain; }

    public String getReadTime() { return readTime; }
    public void setReadTime(String readTime) { this.readTime = readTime; }

    public String getAuthorName() { return authorName; }
    public void setAuthorName(String authorName) { this.authorName = authorName; }

    public String getHandle() { return handle; }
    public void setHandle(String handle) { this.handle = handle; }

    public String getSourceLogo() { return sourceLogo; }
    public void setSourceLogo(String sourceLogo) { this.sourceLogo = sourceLogo; }

    public String getCategory() { return category; }
    public void setCategory(String category) { this.category = category; }

    public String getCountry() { return country; }
    public void setCountry(String country) { this.country = country; }

    public String getPubDate() { return pubDate; }
    public void setPubDate(String pubDate) { this.pubDate = pubDate; }

    public String getTimeAgo() { return timeAgo; }
    public void setTimeAgo(String timeAgo) { this.timeAgo = timeAgo; }

    public String getImageUrl() { return imageUrl; }
    public void setImageUrl(String imageUrl) { this.imageUrl = imageUrl; }

    public String getImageAlt() { return imageAlt; }
    public void setImageAlt(String imageAlt) { this.imageAlt = imageAlt; }

    public String getAspectRatio() { return aspectRatio != null ? aspectRatio : "16:9"; }
    public void setAspectRatio(String aspectRatio) { this.aspectRatio = aspectRatio; }

    public String getImageCaption() { return imageCaption; }
    public void setImageCaption(String imageCaption) { this.imageCaption = imageCaption; }

    public boolean isEditorial() { return editorial; }
    public void setEditorial(boolean editorial) { this.editorial = editorial; }

    public int getLikes() { return likes; }
    public void setLikes(int likes) { this.likes = likes; }

    public int getReposts() { return reposts; }
    public void setReposts(int reposts) { this.reposts = reposts; }
}
