package com.stevechat.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stevechat.dto.NewsArticleDto;
import com.stevechat.entity.Poll;
import com.stevechat.entity.PollVote;
import com.stevechat.entity.User;
import com.stevechat.repository.PollRepository;
import com.stevechat.repository.PollVoteRepository;
import com.stevechat.repository.UserRepository;
import com.stevechat.service.NewsService;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

@RestController
@RequestMapping({"/api/polls", "/polls"})
@CrossOrigin(origins = "*", allowedHeaders = "*")
public class PollController {

    private final PollRepository pollRepository;
    private final PollVoteRepository pollVoteRepository;
    private final UserRepository userRepository;
    private final NewsService newsService;
    private final ObjectMapper objectMapper;
    private final SimpMessagingTemplate messagingTemplate;

    public PollController(PollRepository pollRepository,
                          PollVoteRepository pollVoteRepository,
                          UserRepository userRepository,
                          NewsService newsService,
                          ObjectMapper objectMapper,
                          SimpMessagingTemplate messagingTemplate) {
        this.pollRepository = pollRepository;
        this.pollVoteRepository = pollVoteRepository;
        this.userRepository = userRepository;
        this.newsService = newsService;
        this.objectMapper = objectMapper;
        this.messagingTemplate = messagingTemplate;
    }

    private synchronized void ensureTrendingPollsSeeded() {
        String todayTag = LocalDate.now().toString();

        // 1. Live World News Trending Poll (pulls latest real global headline when available)
        String worldSlug = "trending-world-" + todayTag;
        if (pollRepository.findBySlug(worldSlug).isEmpty()) {
            NewsArticleDto worldTop = pickFirstHeadline("ALL", "World");
            String headline = worldTop != null && worldTop.getTitle() != null
                    ? worldTop.getTitle()
                    : "Global economies expand clean energy, digital trade, and cross-border mobility agreements";
            String source = worldTop != null && worldTop.getSource() != null ? worldTop.getSource() : "World News";
            String url = worldTop != null ? worldTop.getUrl() : null;

            saveSeedPoll(
                    worldSlug,
                    "WORLD",
                    headline,
                    source,
                    url,
                    "What global issue deserves the highest world attention right now?",
                    List.of(
                            Map.of("label", "Cost of living & jobs", "seedVotes", 46),
                            Map.of("label", "Peace & global diplomacy", "seedVotes", 38),
                            Map.of("label", "Clean energy & climate", "seedVotes", 27),
                            Map.of("label", "AI & digital education", "seedVotes", 24)
                    )
            );
        }

        // 2. Live Breaking Headline Reaction Poll (direct vote on today's #1 world headline)
        String breakingSlug = "breaking-reaction-" + todayTag;
        if (pollRepository.findBySlug(breakingSlug).isEmpty()) {
            NewsArticleDto topAll = pickFirstHeadline("ALL", "all");
            if (topAll != null && topAll.getTitle() != null && !topAll.getTitle().isBlank()) {
                saveSeedPoll(
                        breakingSlug,
                        "WORLD",
                        topAll.getTitle(),
                        topAll.getSource() != null ? topAll.getSource() : "Breaking World News",
                        topAll.getUrl(),
                        "How will this trending world story affect everyday people?",
                        List.of(
                                Map.of("label", "Positive step forward", "seedVotes", 31),
                                Map.of("label", "Mixed — depends on country", "seedVotes", 42),
                                Map.of("label", "Concerning — needs action", "seedVotes", 29),
                                Map.of("label", "Too early to tell", "seedVotes", 16)
                        )
                );
            }
        }

        // 3. Live Health & Wellness Trending Poll
        String healthSlug = "trending-health-" + todayTag;
        if (pollRepository.findBySlug(healthSlug).isEmpty()) {
            NewsArticleDto healthTop = pickFirstHeadline("ALL", "Health");
            String headline = healthTop != null && healthTop.getTitle() != null
                    ? healthTop.getTitle()
                    : "Doctors highlight sleep, preventive checkups, and daily movement as top longevity drivers";
            String source = healthTop != null && healthTop.getSource() != null ? healthTop.getSource() : "Global Health";
            String url = healthTop != null ? healthTop.getUrl() : null;

            saveSeedPoll(
                    healthSlug,
                    "HEALTH",
                    headline,
                    source,
                    url,
                    "Which health priority makes the biggest difference in daily life?",
                    List.of(
                            Map.of("label", "Quality sleep & mental peace", "seedVotes", 52),
                            Map.of("label", "Healthy food & hydration", "seedVotes", 41),
                            Map.of("label", "Daily exercise & walking", "seedVotes", 34),
                            Map.of("label", "Affordable preventive care", "seedVotes", 39)
                    )
            );
        }

        // 4. Live Sports & Football Trending Poll
        String sportsSlug = "trending-sports-" + todayTag;
        if (pollRepository.findBySlug(sportsSlug).isEmpty()) {
            NewsArticleDto sportsTop = pickFirstHeadline("ALL", "Football");
            String headline = sportsTop != null && sportsTop.getTitle() != null
                    ? sportsTop.getTitle()
                    : "International fixtures and top European & African stars headline this week's football action";
            String source = sportsTop != null && sportsTop.getSource() != null ? sportsTop.getSource() : "Sports Desk";
            String url = sportsTop != null ? sportsTop.getUrl() : null;

            saveSeedPoll(
                    sportsSlug,
                    "SPORTS",
                    headline,
                    source,
                    url,
                    "What makes live sports most exciting for fans right now?",
                    List.of(
                            Map.of("label", "International & World Cup qualifiers", "seedVotes", 49),
                            Map.of("label", "Champions League & club rivalries", "seedVotes", 58),
                            Map.of("label", "Rising young local & African stars", "seedVotes", 37),
                            Map.of("label", "Fairer VAR & refereeing technology", "seedVotes", 22)
                    )
            );
        }
    }

    private NewsArticleDto pickFirstHeadline(String country, String category) {
        try {
            List<NewsArticleDto> items = newsService.getLiveNews(country, category, false);
            if (items != null && !items.isEmpty()) {
                return items.get(0);
            }
        } catch (Exception ignored) {}
        return null;
    }

    private void saveSeedPoll(String slug,
                              String category,
                              String headline,
                              String source,
                              String url,
                              String question,
                              List<Map<String, Object>> options) {
        try {
            String json = objectMapper.writeValueAsString(options);
            Poll poll = new Poll(slug, category, headline, source, url, question, json, "GioStex Trending Desk");
            pollRepository.save(poll);
        } catch (Exception ignored) {}
    }

    private String resolveVoterKey(Authentication auth, String clientVoterId) {
        if (auth != null && auth.getName() != null && !auth.getName().isBlank()) {
            Optional<User> u = userRepository.findByUsername(auth.getName());
            if (u.isPresent()) {
                return "user:" + u.get().getId();
            }
        }
        if (clientVoterId != null && !clientVoterId.isBlank()) {
            return "anon:" + clientVoterId.trim().substring(0, Math.min(80, clientVoterId.trim().length()));
        }
        return null;
    }

    private Map<String, Object> toPollResponse(Poll poll, List<PollVote> votesForPoll, String viewerVoterKey) {
        List<Map<String, Object>> parsedOptions = new ArrayList<>();
        try {
            parsedOptions = objectMapper.readValue(
                    poll.getOptionsJson(),
                    new TypeReference<List<Map<String, Object>>>() {}
            );
        } catch (Exception ignored) {}

        int optCount = parsedOptions.size();
        int[] counts = new int[optCount];
        for (int i = 0; i < optCount; i++) {
            Object seedObj = parsedOptions.get(i).get("seedVotes");
            int seed = seedObj instanceof Number ? ((Number) seedObj).intValue() : 0;
            counts[i] = Math.max(0, seed);
        }

        Integer viewerOptionIndex = null;
        for (PollVote v : votesForPoll) {
            int idx = v.getOptionIndex() != null ? v.getOptionIndex() : -1;
            if (idx >= 0 && idx < optCount) {
                counts[idx]++;
            }
            if (viewerVoterKey != null && viewerVoterKey.equals(v.getVoterKey())) {
                viewerOptionIndex = idx;
            }
        }

        int totalVotes = 0;
        for (int c : counts) totalVotes += c;

        // Calculate exact percentages summing cleanly to 100%
        int[] percentages = new int[optCount];
        if (totalVotes > 0 && optCount > 0) {
            int allocated = 0;
            int maxIdx = 0;
            for (int i = 0; i < optCount; i++) {
                percentages[i] = (int) Math.round((counts[i] * 100.0) / totalVotes);
                allocated += percentages[i];
                if (counts[i] > counts[maxIdx]) maxIdx = i;
            }
            int drift = 100 - allocated;
            if (drift != 0 && percentages[maxIdx] + drift >= 0) {
                percentages[maxIdx] += drift;
            }
        }

        List<Map<String, Object>> optionDtos = new ArrayList<>();
        for (int i = 0; i < optCount; i++) {
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("index", i);
            o.put("label", String.valueOf(parsedOptions.get(i).getOrDefault("label", "Option " + (i + 1))));
            o.put("votes", counts[i]);
            o.put("percentage", percentages[i]);
            optionDtos.add(o);
        }

        long daysLeft = 3;
        if (poll.getExpiresAt() != null) {
            long d = Duration.between(LocalDateTime.now(), poll.getExpiresAt()).toDays();
            daysLeft = Math.max(1, d);
        }

        Map<String, Object> dto = new LinkedHashMap<>();
        dto.put("id", poll.getId());
        dto.put("slug", poll.getSlug());
        dto.put("category", poll.getCategory() != null ? poll.getCategory() : "WORLD");
        dto.put("headlineContext", poll.getHeadlineContext());
        dto.put("sourceName", poll.getSourceName());
        dto.put("articleUrl", poll.getArticleUrl());
        dto.put("question", poll.getQuestion());
        dto.put("createdBy", poll.getCreatedBy());
        dto.put("totalVotes", totalVotes);
        dto.put("daysLeft", daysLeft);
        dto.put("myOptionIndex", viewerOptionIndex);
        dto.put("hasVoted", viewerOptionIndex != null);
        dto.put("options", optionDtos);
        return dto;
    }

    @GetMapping
    public ResponseEntity<List<Map<String, Object>>> listPolls(
            @RequestParam(required = false, defaultValue = "ALL") String category,
            @RequestParam(required = false) String voterId,
            Authentication auth) {
        ensureTrendingPollsSeeded();
        String viewerKey = resolveVoterKey(auth, voterId);

        List<Poll> allPolls = pollRepository.findAllByOrderByCreatedAtDesc();
        if (category != null && !category.isBlank() && !"ALL".equalsIgnoreCase(category)) {
            String targetCat = category.trim().toUpperCase(Locale.ROOT);
            allPolls = allPolls.stream()
                    .filter(p -> targetCat.equalsIgnoreCase(p.getCategory()))
                    .toList();
        }

        List<Long> ids = allPolls.stream().map(Poll::getId).toList();
        Map<Long, List<PollVote>> votesByPoll = new HashMap<>();
        if (!ids.isEmpty()) {
            for (PollVote v : pollVoteRepository.findByPollIdIn(ids)) {
                votesByPoll.computeIfAbsent(v.getPollId(), k -> new ArrayList<>()).add(v);
            }
        }

        List<Map<String, Object>> response = allPolls.stream()
                .limit(20)
                .map(p -> toPollResponse(p, votesByPoll.getOrDefault(p.getId(), List.of()), viewerKey))
                .toList();
        return ResponseEntity.ok(response);
    }

    @PostMapping("/{id}/vote")
    public ResponseEntity<?> castVote(
            @PathVariable Long id,
            @RequestBody Map<String, Object> body,
            Authentication auth) {
        Poll poll = pollRepository.findById(id).orElse(null);
        if (poll == null) {
            return ResponseEntity.notFound().build();
        }

        Object optObj = body != null ? body.get("optionIndex") : null;
        if (optObj == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "optionIndex is required"));
        }
        int optionIndex;
        try {
            optionIndex = Integer.parseInt(String.valueOf(optObj));
        } catch (NumberFormatException e) {
            return ResponseEntity.badRequest().body(Map.of("error", "Invalid optionIndex"));
        }

        List<Map<String, Object>> parsedOptions = new ArrayList<>();
        try {
            parsedOptions = objectMapper.readValue(
                    poll.getOptionsJson(),
                    new TypeReference<List<Map<String, Object>>>() {}
            );
        } catch (Exception ignored) {}
        if (optionIndex < 0 || optionIndex >= parsedOptions.size()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Option out of range"));
        }

        String clientVoterId = body != null && body.get("voterId") != null ? String.valueOf(body.get("voterId")) : null;
        String voterKey = resolveVoterKey(auth, clientVoterId);
        if (voterKey == null) {
            voterKey = "anon:" + UUID.randomUUID();
        }

        PollVote vote = pollVoteRepository.findByPollIdAndVoterKey(id, voterKey).orElse(null);
        if (vote == null) {
            vote = new PollVote(id, voterKey, optionIndex);
        } else {
            vote.setOptionIndex(optionIndex);
            vote.setVotedAt(LocalDateTime.now());
        }
        pollVoteRepository.save(vote);

        List<PollVote> allVotes = pollVoteRepository.findByPollId(id);
        Map<String, Object> updatedDto = toPollResponse(poll, allVotes, voterKey);

        // Broadcast public vote count update to all connected clients
        Map<String, Object> publicBroadcast = new LinkedHashMap<>(updatedDto);
        publicBroadcast.remove("myOptionIndex");
        publicBroadcast.remove("hasVoted");
        try {
            messagingTemplate.convertAndSend("/topic/polls", publicBroadcast);
        } catch (Exception ignored) {}

        return ResponseEntity.ok(updatedDto);
    }

    @PostMapping
    public ResponseEntity<?> createCommunityPoll(
            @RequestBody Map<String, Object> body,
            Authentication auth) {
        String question = body != null && body.get("question") != null
                ? String.valueOf(body.get("question")).trim()
                : "";
        if (question.length() < 6) {
            return ResponseEntity.badRequest().body(Map.of("error", "Please enter a clear poll question."));
        }

        String category = body.get("category") != null
                ? String.valueOf(body.get("category")).trim().toUpperCase(Locale.ROOT)
                : "WORLD";
        if (!Set.of("WORLD", "HEALTH", "SPORTS").contains(category)) {
            category = "WORLD";
        }

        String headline = body.get("headlineContext") != null
                ? String.valueOf(body.get("headlineContext")).trim()
                : "";

        @SuppressWarnings("unchecked")
        List<Object> rawOpts = body.get("options") instanceof List<?> ? (List<Object>) body.get("options") : List.of();
        List<Map<String, Object>> cleanOpts = new ArrayList<>();
        for (Object item : rawOpts) {
            String label = String.valueOf(item == null ? "" : item).trim();
            if (!label.isEmpty() && cleanOpts.size() < 5) {
                cleanOpts.add(Map.of("label", label, "seedVotes", 0));
            }
        }
        if (cleanOpts.size() < 2) {
            return ResponseEntity.badRequest().body(Map.of("error", "Please provide at least 2 poll options."));
        }

        String authorName = "GioStex Member";
        if (auth != null && auth.getName() != null) {
            User u = userRepository.findByUsername(auth.getName()).orElse(null);
            if (u != null) {
                authorName = u.getDisplayName() != null ? u.getDisplayName() : "@" + u.getUsername();
            }
        }

        try {
            String optionsJson = objectMapper.writeValueAsString(cleanOpts);
            Poll poll = new Poll(
                    "community-" + System.currentTimeMillis(),
                    category,
                    headline.isEmpty() ? null : headline,
                    "Community Poll",
                    null,
                    question,
                    optionsJson,
                    authorName
            );
            Poll saved = pollRepository.save(poll);
            String viewerKey = resolveVoterKey(auth, body.get("voterId") != null ? String.valueOf(body.get("voterId")) : null);
            Map<String, Object> dto = toPollResponse(saved, List.of(), viewerKey);
            try {
                messagingTemplate.convertAndSend("/topic/polls", dto);
            } catch (Exception ignored) {}
            return ResponseEntity.ok(dto);
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", "Could not create poll."));
        }
    }
}
