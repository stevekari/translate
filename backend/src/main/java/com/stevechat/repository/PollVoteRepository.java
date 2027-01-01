package com.stevechat.repository;

import com.stevechat.entity.PollVote;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface PollVoteRepository extends JpaRepository<PollVote, Long> {
    List<PollVote> findByPollId(Long pollId);
    List<PollVote> findByPollIdIn(List<Long> pollIds);
    Optional<PollVote> findByPollIdAndVoterKey(Long pollId, String voterKey);
}
