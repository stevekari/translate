package com.stevechat.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(
    name = "community_poll_votes",
    uniqueConstraints = @UniqueConstraint(columnNames = {"poll_id", "voter_key"})
)
public class PollVote {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "poll_id", nullable = false)
    private Long pollId;

    @Column(name = "voter_key", nullable = false, length = 120)
    private String voterKey;

    @Column(name = "option_index", nullable = false)
    private Integer optionIndex;

    private LocalDateTime votedAt = LocalDateTime.now();

    public PollVote() {}

    public PollVote(Long pollId, String voterKey, Integer optionIndex) {
        this.pollId = pollId;
        this.voterKey = voterKey;
        this.optionIndex = optionIndex;
        this.votedAt = LocalDateTime.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getPollId() { return pollId; }
    public void setPollId(Long pollId) { this.pollId = pollId; }

    public String getVoterKey() { return voterKey; }
    public void setVoterKey(String voterKey) { this.voterKey = voterKey; }

    public Integer getOptionIndex() { return optionIndex; }
    public void setOptionIndex(Integer optionIndex) { this.optionIndex = optionIndex; }

    public LocalDateTime getVotedAt() { return votedAt; }
    public void setVotedAt(LocalDateTime votedAt) { this.votedAt = votedAt; }
}
