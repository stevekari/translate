package com.stevechat.dto;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.stevechat.entity.User;
import java.time.LocalDateTime;

public class UserDto {
    private Long id;
    private String username;
    private String displayName;
    private String email;
    private String avatarUrl;
    private String bio;
    private String customStatus;
    private String preferredLanguage;
    private Boolean autoTranslate;
    @JsonFormat(shape = JsonFormat.Shape.STRING, pattern = "yyyy-MM-dd'T'HH:mm:ss'Z'", timezone = "UTC")
    private LocalDateTime lastSeen;
    private LocalDateTime createdAt;
    private String authProvider;
    private Boolean previouslyDeleted;
    private String birthDate;
    private Boolean birthdayToday;
    private String token;
    private String relationshipStatus;
    private Long conversationId;
    private Integer mutualFriendsCount;
    private Boolean newMember;

    public UserDto() {}

    /**
     * Public-safe constructor: hides email and birthDate unless explicitly authorized
     * (self or accepted mutual friend).
     */
    public UserDto(User user) {
        this(user, false, false);
    }

    /**
     * Self / owner constructor when includeEmail is true (includes own email & own birthDate).
     */
    public UserDto(User user, boolean includeEmail) {
        this(user, includeEmail, includeEmail);
    }

    public UserDto(User user, boolean includeEmail, boolean includeBirthDate) {
        if (user != null) {
            this.id = user.getId();
            this.username = user.getUsername();
            this.displayName = user.getDisplayName();
            if (includeEmail) {
                this.email = user.getEmail();
            }
            this.avatarUrl = user.getAvatarUrl();
            this.bio = user.getBio();
            this.customStatus = user.getCustomStatus();
            this.preferredLanguage = user.getPreferredLanguage();
            this.autoTranslate = user.getAutoTranslate() != null ? user.getAutoTranslate() : true;
            this.lastSeen = user.getLastSeen();
            this.createdAt = user.getCreatedAt();
            this.authProvider = user.getAuthProvider();
            this.previouslyDeleted = user.getPreviouslyDeleted();
            if (includeBirthDate) {
                this.birthDate = user.getBirthDate();
                this.birthdayToday = isBirthdayTodayValue(user.getBirthDate());
            } else {
                this.birthDate = null;
                this.birthdayToday = false;
            }
        }
    }

    public static UserDto forAcceptedFriend(User user) {
        return new UserDto(user, false, true);
    }

    public static UserDto forPublic(User user) {
        return new UserDto(user, false, false);
    }

    private boolean isBirthdayTodayValue(String dateStr) {
        if (dateStr == null || dateStr.length() < 10) return false;
        try {
            java.time.LocalDate dob = java.time.LocalDate.parse(dateStr.substring(0, 10));
            java.time.LocalDate today = java.time.LocalDate.now();
            return dob.getMonthValue() == today.getMonthValue() && dob.getDayOfMonth() == today.getDayOfMonth();
        } catch (Exception ignored) {
            return false;
        }
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getUsername() { return username; }
    public void setUsername(String username) { this.username = username; }

    public String getDisplayName() { return displayName; }
    public void setDisplayName(String displayName) { this.displayName = displayName; }

    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }

    public String getAvatarUrl() { return avatarUrl; }
    public void setAvatarUrl(String avatarUrl) { this.avatarUrl = avatarUrl; }

    public String getBio() { return bio; }
    public void setBio(String bio) { this.bio = bio; }

    public String getCustomStatus() { return customStatus; }
    public void setCustomStatus(String customStatus) { this.customStatus = customStatus; }

    public String getPreferredLanguage() { return preferredLanguage; }
    public void setPreferredLanguage(String preferredLanguage) { this.preferredLanguage = preferredLanguage; }

    public Boolean getAutoTranslate() { return autoTranslate == null || autoTranslate; }
    public void setAutoTranslate(Boolean autoTranslate) { this.autoTranslate = autoTranslate; }

    public LocalDateTime getLastSeen() { return lastSeen; }
    public void setLastSeen(LocalDateTime lastSeen) { this.lastSeen = lastSeen; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public String getAuthProvider() { return authProvider != null ? authProvider : "local"; }
    public void setAuthProvider(String authProvider) { this.authProvider = authProvider; }
    public Boolean getIsGoogleAccount() { return "google".equalsIgnoreCase(authProvider); }

    public Boolean getPreviouslyDeleted() { return previouslyDeleted != null ? previouslyDeleted : false; }
    public void setPreviouslyDeleted(Boolean previouslyDeleted) { this.previouslyDeleted = previouslyDeleted; }

    public String getBirthDate() { return birthDate; }
    public void setBirthDate(String birthDate) { this.birthDate = birthDate; }

    public Boolean getBirthdayToday() { return birthdayToday != null ? birthdayToday : false; }
    public void setBirthdayToday(Boolean birthdayToday) { this.birthdayToday = birthdayToday; }

    public String getToken() { return token; }
    public void setToken(String token) { this.token = token; }

    public String getRelationshipStatus() { return relationshipStatus; }
    public void setRelationshipStatus(String relationshipStatus) { this.relationshipStatus = relationshipStatus; }

    public Long getConversationId() { return conversationId; }
    public void setConversationId(Long conversationId) { this.conversationId = conversationId; }

    public Integer getMutualFriendsCount() { return mutualFriendsCount != null ? mutualFriendsCount : 0; }
    public void setMutualFriendsCount(Integer mutualFriendsCount) { this.mutualFriendsCount = mutualFriendsCount; }

    public Boolean getNewMember() { return newMember != null ? newMember : false; }
    public void setNewMember(Boolean newMember) { this.newMember = newMember; }
}
