package com.stevechat.repository;

import com.stevechat.entity.Conversation;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ConversationRepository extends JpaRepository<Conversation, Long> {

    Optional<Conversation> findByUserAIdAndUserBId(Long userAId, Long userBId);

    @Query("SELECT c FROM Conversation c WHERE (c.userAId = :u1 AND c.userBId = :u2) OR (c.userAId = :u2 AND c.userBId = :u1) ORDER BY c.id DESC")
    List<Conversation> findAllBetweenUsers(@Param("u1") Long u1, @Param("u2") Long u2);

    List<Conversation> findByUserAIdOrUserBId(Long userAId, Long userBId);
}
