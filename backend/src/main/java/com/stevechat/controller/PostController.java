package com.stevechat.controller;

import com.stevechat.dto.CommentDto;
import com.stevechat.dto.PostDto;
import com.stevechat.entity.Conversation;
import com.stevechat.entity.Post;
import com.stevechat.entity.PostComment;
import com.stevechat.entity.User;
import com.stevechat.repository.BlockedUserRepository;
import com.stevechat.repository.ConversationRepository;
import com.stevechat.repository.PostCommentRepository;
import com.stevechat.repository.PostRepository;
import com.stevechat.repository.UserRepository;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping({"/posts", "/api/posts"})
@CrossOrigin(origins = "*", allowedHeaders = "*")
public class PostController {

    private final PostRepository postRepository;
    private final PostCommentRepository postCommentRepository;
    private final UserRepository userRepository;
    private final ConversationRepository conversationRepository;
    private final BlockedUserRepository blockedUserRepository;
    private final SimpMessagingTemplate messagingTemplate;

    public PostController(PostRepository postRepository,
                          PostCommentRepository postCommentRepository,
                          UserRepository userRepository,
                          ConversationRepository conversationRepository,
                          BlockedUserRepository blockedUserRepository,
                          SimpMessagingTemplate messagingTemplate) {
        this.postRepository = postRepository;
        this.postCommentRepository = postCommentRepository;
        this.userRepository = userRepository;
        this.conversationRepository = conversationRepository;
        this.blockedUserRepository = blockedUserRepository;
        this.messagingTemplate = messagingTemplate;
    }

    private User currentUser(Authentication auth) {
        return userRepository.findByUsername(auth.getName())
                .orElseThrow(() -> new RuntimeException("Authenticated user not found"));
    }

    private Map<Long, User> buildLikerMap(List<Post> posts) {
        if (posts == null || posts.isEmpty()) return Collections.emptyMap();
        Set<Long> allLikerIds = new HashSet<>();
        for (Post p : posts) {
            if (p != null && p.getLikedUserIds() != null) {
                allLikerIds.addAll(p.getLikedUserIds());
            }
        }
        if (allLikerIds.isEmpty()) return Collections.emptyMap();
        Map<Long, User> map = new HashMap<>();
        for (User u : userRepository.findAllById(allLikerIds)) {
            if (u != null && u.getId() != null) {
                map.put(u.getId(), u);
            }
        }
        return map;
    }

    private PostDto toPostDto(Post post, Long currentUserId) {
        return toPostDto(post, currentUserId, buildLikerMap(Collections.singletonList(post)));
    }

    private PostDto toPostDto(Post post, Long currentUserId, Map<Long, User> usersById) {
        PostDto dto = new PostDto();
        dto.setId(post.getId());
        if (post.getUser() != null) {
            dto.setUserId(post.getUser().getId());
            dto.setUsername(post.getUser().getUsername());
            dto.setDisplayName(post.getUser().getDisplayName());
            dto.setAvatarUrl(post.getUser().getAvatarUrl());
        }
        dto.setContent(post.getContent());
        dto.setMediaUrl(post.getMediaUrl());
        dto.setMediaType(post.getMediaType());
        dto.setLanguage(post.getLanguage());
        dto.setLikeCount(post.getLikeCount());
        dto.setLikedUserIds(post.getLikedUserIds());
        dto.setLikedByMe(post.getLikedUserIds() != null && currentUserId != null && post.getLikedUserIds().contains(currentUserId));
        if (post.getLikedUserIds() != null && !post.getLikedUserIds().isEmpty()) {
            List<PostDto.LikerSummary> likedUsers = post.getLikedUserIds().stream()
                    .map(usersById::get)
                    .filter(Objects::nonNull)
                    .map(u -> new PostDto.LikerSummary(
                            u.getId(),
                            u.getUsername(),
                            u.getDisplayName() != null ? u.getDisplayName() : u.getUsername(),
                            u.getAvatarUrl()
                    ))
                    .collect(Collectors.toList());
            dto.setLikedUsers(likedUsers);
        } else {
            dto.setLikedUsers(new ArrayList<>());
        }
        dto.setCommentsCount(post.getCommentsCount());
        dto.setCreatedAt(post.getCreatedAt());
        dto.setTargetUserId(post.getTargetUserId());
        dto.setTargetUsername(post.getTargetUsername());
        dto.setTargetDisplayName(post.getTargetDisplayName());
        dto.setPostType(post.getPostType());
        return dto;
    }

    private CommentDto toCommentDto(PostComment comment, Long currentUserId) {
        CommentDto dto = new CommentDto();
        dto.setId(comment.getId());
        dto.setPostId(comment.getPost().getId());
        if (comment.getUser() != null) {
            dto.setUserId(comment.getUser().getId());
            dto.setUsername(comment.getUser().getUsername());
            dto.setDisplayName(comment.getUser().getDisplayName());
            dto.setAvatarUrl(comment.getUser().getAvatarUrl());
        }
        dto.setContent(comment.getContent());
        dto.setParentCommentId(comment.getParentCommentId());
        dto.setReplyToUsername(comment.getReplyToUsername());
        dto.setLikeCount(comment.getLikeCount());
        dto.setLikedUserIds(comment.getLikedUserIds());
        dto.setLikedByMe(comment.getLikedUserIds() != null && currentUserId != null && comment.getLikedUserIds().contains(currentUserId));
        dto.setCreatedAt(comment.getCreatedAt());
        return dto;
    }

    private void sendNotification(Long targetUserId, Map<String, Object> payload) {
        if (targetUserId == null || messagingTemplate == null) return;
        try {
            messagingTemplate.convertAndSend("/topic/user." + targetUserId + ".notifications", payload);
        } catch (Exception e) {
            // Log & ignore websocket broadcast errors gracefully
        }
    }

    @GetMapping
    public ResponseEntity<List<PostDto>> getAllPosts(Authentication auth) {
        User me = currentUser(auth);

        // Find mutual friends: users with an ACCEPTED conversation and not blocked
        List<Conversation> myConvs = conversationRepository.findByUserAIdOrUserBId(me.getId(), me.getId());
        Set<Long> mutualFriendIds = new HashSet<>();
        mutualFriendIds.add(me.getId()); // User always sees their own posts

        for (Conversation c : myConvs) {
            if ("ACCEPTED".equalsIgnoreCase(c.getStatus())) {
                Long friendId = c.getUserAId().equals(me.getId()) ? c.getUserBId() : c.getUserAId();
                if (!blockedUserRepository.existsByBlockerIdAndBlockedId(me.getId(), friendId) &&
                    !blockedUserRepository.existsByBlockerIdAndBlockedId(friendId, me.getId())) {
                    mutualFriendIds.add(friendId);
                }
            }
        }

        List<Post> visiblePosts = postRepository.findAllByOrderByCreatedAtDesc().stream()
                .filter(p -> p.getUser() != null && (
                        mutualFriendIds.contains(p.getUser().getId()) ||
                        (p.getTargetUserId() != null && mutualFriendIds.contains(p.getTargetUserId()))
                ))
                .collect(Collectors.toList());
        Map<Long, User> likerMap = buildLikerMap(visiblePosts);
        List<PostDto> dtos = visiblePosts.stream()
                .map(p -> toPostDto(p, me.getId(), likerMap))
                .collect(Collectors.toList());
        return ResponseEntity.ok(dtos);
    }

    @GetMapping("/user/{id}")
    public ResponseEntity<?> getUserPosts(@PathVariable Long id, Authentication auth) {
        User me = currentUser(auth);
        User target = userRepository.findById(id).orElse(null);
        if (target == null) {
            return ResponseEntity.notFound().build();
        }

        boolean isSelf = me.getId().equals(target.getId());
        boolean isBlocked = blockedUserRepository.existsByBlockerIdAndBlockedId(me.getId(), target.getId()) ||
                blockedUserRepository.existsByBlockerIdAndBlockedId(target.getId(), me.getId());
        if (!isSelf && isBlocked) {
            return ResponseEntity.status(403).body(Map.of("error", "You cannot view this wall"));
        }

        if (!isSelf) {
            boolean areFriends = conversationRepository.findByUserAIdOrUserBId(me.getId(), me.getId()).stream()
                    .anyMatch(c -> c != null && "ACCEPTED".equalsIgnoreCase(c.getStatus())
                            && ((c.getUserAId().equals(me.getId()) && c.getUserBId().equals(target.getId()))
                                || (c.getUserBId().equals(me.getId()) && c.getUserAId().equals(target.getId()))));
            if (!areFriends) {
                return ResponseEntity.status(403).body(Map.of("error", "Become friends to view this wall"));
            }
        }

        List<Post> targetPosts = postRepository.findAllByOrderByCreatedAtDesc().stream()
                .filter(post -> post.getUser() != null && (
                        post.getUser().getId().equals(target.getId()) ||
                        (post.getTargetUserId() != null && post.getTargetUserId().equals(target.getId()))
                ))
                .collect(Collectors.toList());
        Map<Long, User> likerMap = buildLikerMap(targetPosts);
        List<PostDto> dtos = targetPosts.stream()
                .map(post -> toPostDto(post, me.getId(), likerMap))
                .collect(Collectors.toList());
        return ResponseEntity.ok(dtos);
    }

    @PostMapping
    public ResponseEntity<?> createPost(@RequestBody Map<String, Object> request, Authentication auth) {
        User me = currentUser(auth);
        String content = request.get("content") != null ? String.valueOf(request.get("content")) : null;
        if (content == null || content.trim().isEmpty()) {
            return ResponseEntity.badRequest().build();
        }
        String mediaUrl = request.get("mediaUrl") != null ? String.valueOf(request.get("mediaUrl")) : null;
        String mediaType = request.get("mediaType") != null ? String.valueOf(request.get("mediaType")) : null;
        String language = request.get("language") != null ? String.valueOf(request.get("language")) : null;
        String postType = request.get("postType") != null ? String.valueOf(request.get("postType")).trim() : "normal";

        Long targetUserId = null;
        if (request.get("targetUserId") != null && !String.valueOf(request.get("targetUserId")).isBlank()) {
            try {
                targetUserId = Long.valueOf(String.valueOf(request.get("targetUserId")));
            } catch (NumberFormatException ignored) {}
        }

        Post post = new Post(me, content.trim(), mediaUrl, mediaType, language);
        post.setPostType(postType);

        if (targetUserId != null && !targetUserId.equals(me.getId())) {
            final Long resolvedTargetId = targetUserId;
            User targetUser = userRepository.findById(resolvedTargetId).orElse(null);
            if (targetUser == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Target friend not found"));
            }
            boolean isBlocked = blockedUserRepository.existsByBlockerIdAndBlockedId(me.getId(), resolvedTargetId) ||
                    blockedUserRepository.existsByBlockerIdAndBlockedId(resolvedTargetId, me.getId());
            boolean areFriends = conversationRepository.findByUserAIdOrUserBId(me.getId(), me.getId()).stream()
                    .anyMatch(c -> c != null && "ACCEPTED".equalsIgnoreCase(c.getStatus())
                            && ((c.getUserAId().equals(me.getId()) && c.getUserBId().equals(resolvedTargetId))
                                || (c.getUserBId().equals(me.getId()) && c.getUserAId().equals(resolvedTargetId))));
            if (isBlocked || !areFriends) {
                return ResponseEntity.status(403).body(Map.of("error", "You can only post on accepted friends' walls"));
            }
            if ("birthday_wish".equalsIgnoreCase(postType) && !isBirthdayWithinOneDay(targetUser.getBirthDate())) {
                return ResponseEntity.badRequest().body(Map.of("error", "Happy Birthday wishes can only be posted on your friend's birthday"));
            }
            post.setTargetUserId(targetUser.getId());
            post.setTargetUsername(targetUser.getUsername());
            post.setTargetDisplayName(targetUser.getDisplayName() != null ? targetUser.getDisplayName() : targetUser.getUsername());
            if ("normal".equalsIgnoreCase(postType)) {
                post.setPostType("wall_post");
            }
        }

        Post saved = postRepository.save(post);

        if (saved.getTargetUserId() != null && !saved.getTargetUserId().equals(me.getId())) {
            boolean isBday = "birthday_wish".equalsIgnoreCase(saved.getPostType());
            Map<String, Object> notif = new HashMap<>();
            notif.put("type", isBday ? "BIRTHDAY_WISH" : "WALL_POST");
            notif.put("postId", saved.getId());
            notif.put("senderId", me.getId());
            notif.put("senderName", me.getDisplayName() != null ? me.getDisplayName() : me.getUsername());
            notif.put("senderUsername", me.getUsername());
            notif.put("senderAvatarUrl", me.getAvatarUrl());
            notif.put("snippet", saved.getContent().length() > 60 ? saved.getContent().substring(0, 60) + "..." : saved.getContent());
            notif.put("message", (me.getDisplayName() != null ? me.getDisplayName() : me.getUsername())
                    + (isBday ? " wished you Happy Birthday on your wall! 🎂🎉" : " posted on your wall 💬"));
            notif.put("timestamp", LocalDateTime.now().toString());
            sendNotification(saved.getTargetUserId(), notif);
        }

        return ResponseEntity.ok(toPostDto(saved, me.getId()));
    }

    @PostMapping("/{id}/like")
    public ResponseEntity<PostDto> toggleLike(@PathVariable Long id, Authentication auth) {
        User me = currentUser(auth);
        Post post = postRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Post not found"));

        boolean isLiked;
        if (post.getLikedUserIds().contains(me.getId())) {
            post.getLikedUserIds().remove(me.getId());
            isLiked = false;
        } else {
            post.getLikedUserIds().add(me.getId());
            isLiked = true;
        }

        Post saved = postRepository.save(post);

        // Send real-time top notification if liked by a friend
        if (isLiked && post.getUser() != null && !post.getUser().getId().equals(me.getId())) {
            Map<String, Object> notif = new HashMap<>();
            notif.put("type", "POST_LIKE");
            notif.put("postId", post.getId());
            notif.put("senderId", me.getId());
            notif.put("senderName", me.getDisplayName() != null ? me.getDisplayName() : me.getUsername());
            notif.put("senderUsername", me.getUsername());
            notif.put("senderAvatarUrl", me.getAvatarUrl());
            notif.put("snippet", post.getContent() != null && post.getContent().length() > 50 
                    ? post.getContent().substring(0, 50) + "..." : post.getContent());
            notif.put("message", (me.getDisplayName() != null ? me.getDisplayName() : me.getUsername()) + " liked your post ❤️");
            notif.put("timestamp", LocalDateTime.now().toString());
            sendNotification(post.getUser().getId(), notif);
        }

        return ResponseEntity.ok(toPostDto(saved, me.getId()));
    }

    @GetMapping("/{id}/comments")
    public ResponseEntity<List<CommentDto>> getComments(@PathVariable Long id, Authentication auth) {
        User me = currentUser(auth);
        Post post = postRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Post not found"));
        List<PostComment> comments = postCommentRepository.findByPostOrderByCreatedAtAsc(post);
        List<CommentDto> dtos = comments.stream().map(c -> toCommentDto(c, me.getId())).collect(Collectors.toList());
        return ResponseEntity.ok(dtos);
    }

    @PostMapping("/{id}/comments")
    public ResponseEntity<CommentDto> addComment(@PathVariable Long id,
                                                 @RequestBody Map<String, Object> request,
                                                 Authentication auth) {
        User me = currentUser(auth);
        Post post = postRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Post not found"));

        String content = request.get("content") != null ? String.valueOf(request.get("content")) : null;
        if (content == null || content.trim().isEmpty()) {
            return ResponseEntity.badRequest().build();
        }

        Long parentCommentId = null;
        if (request.get("parentCommentId") != null) {
            try {
                parentCommentId = Long.valueOf(String.valueOf(request.get("parentCommentId")));
            } catch (Exception ignored) {}
        }

        String replyToUsername = request.get("replyToUsername") != null 
                ? String.valueOf(request.get("replyToUsername")).trim() : null;

        PostComment comment = new PostComment(post, me, content.trim(), parentCommentId, replyToUsername);
        PostComment savedComment = postCommentRepository.save(comment);

        post.setCommentsCount(post.getCommentsCount() + 1);
        postRepository.save(post);

        // If this is a reply to another user's comment, notify that user
        if (parentCommentId != null) {
            PostComment parent = postCommentRepository.findById(parentCommentId).orElse(null);
            if (parent != null && parent.getUser() != null && !parent.getUser().getId().equals(me.getId())) {
                Map<String, Object> notif = new HashMap<>();
                notif.put("type", "COMMENT_REPLY");
                notif.put("postId", post.getId());
                notif.put("commentId", savedComment.getId());
                notif.put("senderId", me.getId());
                notif.put("senderName", me.getDisplayName() != null ? me.getDisplayName() : me.getUsername());
                notif.put("senderUsername", me.getUsername());
                notif.put("senderAvatarUrl", me.getAvatarUrl());
                notif.put("snippet", comment.getContent().length() > 50 
                        ? comment.getContent().substring(0, 50) + "..." : comment.getContent());
                notif.put("message", (me.getDisplayName() != null ? me.getDisplayName() : me.getUsername()) + " replied to your comment 💬");
                notif.put("timestamp", LocalDateTime.now().toString());
                sendNotification(parent.getUser().getId(), notif);
            }
        }

        // Notify post owner (if not current user and not already notified as parent commenter)
        if (post.getUser() != null && !post.getUser().getId().equals(me.getId())) {
            Map<String, Object> notif = new HashMap<>();
            notif.put("type", "POST_COMMENT");
            notif.put("postId", post.getId());
            notif.put("commentId", savedComment.getId());
            notif.put("senderId", me.getId());
            notif.put("senderName", me.getDisplayName() != null ? me.getDisplayName() : me.getUsername());
            notif.put("senderUsername", me.getUsername());
            notif.put("senderAvatarUrl", me.getAvatarUrl());
            notif.put("snippet", comment.getContent().length() > 50 
                    ? comment.getContent().substring(0, 50) + "..." : comment.getContent());
            notif.put("message", (me.getDisplayName() != null ? me.getDisplayName() : me.getUsername()) + " commented on your post 💬");
            notif.put("timestamp", LocalDateTime.now().toString());
            sendNotification(post.getUser().getId(), notif);
        }

        return ResponseEntity.ok(toCommentDto(savedComment, me.getId()));
    }

    @PostMapping({"/{postId}/comments/{commentId}/like", "/api/posts/{postId}/comments/{commentId}/like"})
    public ResponseEntity<CommentDto> toggleCommentLike(@PathVariable Long postId,
                                                        @PathVariable Long commentId,
                                                        Authentication auth) {
        User me = currentUser(auth);
        PostComment comment = postCommentRepository.findById(commentId)
                .orElseThrow(() -> new RuntimeException("Comment not found"));

        boolean isLiked;
        if (comment.getLikedUserIds().contains(me.getId())) {
            comment.getLikedUserIds().remove(me.getId());
            isLiked = false;
        } else {
            comment.getLikedUserIds().add(me.getId());
            isLiked = true;
        }

        PostComment saved = postCommentRepository.save(comment);

        // Send notification to comment owner if liked by someone else
        if (isLiked && comment.getUser() != null && !comment.getUser().getId().equals(me.getId())) {
            Map<String, Object> notif = new HashMap<>();
            notif.put("type", "COMMENT_LIKE");
            notif.put("postId", postId);
            notif.put("commentId", comment.getId());
            notif.put("senderId", me.getId());
            notif.put("senderName", me.getDisplayName() != null ? me.getDisplayName() : me.getUsername());
            notif.put("senderUsername", me.getUsername());
            notif.put("senderAvatarUrl", me.getAvatarUrl());
            notif.put("snippet", comment.getContent().length() > 50 
                    ? comment.getContent().substring(0, 50) + "..." : comment.getContent());
            notif.put("message", (me.getDisplayName() != null ? me.getDisplayName() : me.getUsername()) + " liked your comment ❤️");
            notif.put("timestamp", LocalDateTime.now().toString());
            sendNotification(comment.getUser().getId(), notif);
        }

        return ResponseEntity.ok(toCommentDto(saved, me.getId()));
    }

    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<?> deletePost(@PathVariable Long id, Authentication auth) {
        User me = currentUser(auth);
        Post post = postRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Post not found"));

        if (!post.getUser().getId().equals(me.getId())) {
            return ResponseEntity.status(403).body(Map.of("error", "Not authorized to delete this post"));
        }

        postCommentRepository.deleteByPost(post);
        postRepository.delete(post);
        return ResponseEntity.ok(Map.of("message", "Post deleted successfully"));
    }

    private boolean isBirthdayWithinOneDay(String birthDate) {
        if (birthDate == null || birthDate.length() < 10) return false;
        try {
            java.time.LocalDate dob = java.time.LocalDate.parse(birthDate.substring(0, 10));
            java.time.LocalDate today = java.time.LocalDate.now();
            for (int offset = -1; offset <= 1; offset++) {
                java.time.LocalDate candidate = today.plusDays(offset);
                if (dob.getMonthValue() == candidate.getMonthValue()
                        && dob.getDayOfMonth() == candidate.getDayOfMonth()) {
                    return true;
                }
            }
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }
}
