package com.stevechat.repository;

import com.stevechat.entity.Poll;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface PollRepository extends JpaRepository<Poll, Long> {
    Optional<Poll> findBySlug(String slug);
    List<Poll> findAllByOrderByCreatedAtDesc();
}
