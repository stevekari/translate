package com.stevechat.repository;

import com.stevechat.entity.NewsArticle;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface NewsRepository extends JpaRepository<NewsArticle, Long> {
    List<NewsArticle> findAllByOrderByPublishedAtDesc();
    Optional<NewsArticle> findBySlug(String slug);
    boolean existsBySlug(String slug);
}
