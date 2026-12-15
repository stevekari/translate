import { useDispatch, useSelector } from 'react-redux';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';
import { getFriendFamilyProfile } from '../utils/familyProfiles';
import { parseMessageContent } from '../utils/messageContent';
import { formatLastSeenText, getUserActivitySummary, useRelativeTimeTick } from '../utils/timeAgo';
import { useLanguage } from '../contexts/LanguageContext';
import { markAsRead } from '../store/slices/chatSlice';

function formatPreview(raw, t) {
  if (!raw) return t('startConversation');
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const content = parsed.type ? parsed : parseMessageContent(typeof raw === 'string' ? raw : JSON.stringify(raw));

    if (content.type === 'audio') return t('voiceMessage');
    if (content.type === 'image') return `📷 ${t('photo')}`;
    if (content.type === 'document' || content.type === 'file') return `📄 ${content.fileName || 'Document'}`;
    if (content.type === 'call') return '';
    if (content.text) return content.text;
    return raw;
  } catch {
  }
  return raw;
}

export default function FriendCard({
  friend,
  lastMessage,
  lastMessageAt,
  unreadCount = 0,
  conversationId,
  status,
  initiatorId,
  currentUserId,
  onClick,
  onAvatarClick,
  onProfileClick,
  onMessageClick,
  onDelete,
  onContextMenu,
  onVoiceCallClick,
  onVideoCallClick,
  active = false
}) {
  const dispatch = useDispatch();
  useRelativeTimeTick(30000);
  const friendId = friend?.userId || friend?._id || friend?.id;
  const userStatuses = useSelector((s) => s.presence?.userStatuses || {});
  const onlineIds = useSelector((s) => s.presence?.onlineIds || []);
  const typingMap = useSelector((s) => s.presence?.typing || {});
  const lastSeenMap = useSelector((s) => s.presence?.lastSeen || {});
  const storedConversation = useSelector((state) => conversationId ? state.chat?.conversations?.[String(conversationId)] : null);
  const familyProfile = getFriendFamilyProfile(friendId);
  const { t } = useLanguage();

  const presenceObj = userStatuses[String(friendId)] || {};
  const isExplicitPresent = onlineIds.some((i) => String(i) === String(friendId));
  const isOnline = presenceObj.online ?? isExplicitPresent;
  const statusStr = presenceObj.status || (isOnline ? 'online' : 'offline');
  const isBusy = statusStr === 'busy';

  const statusType = isBusy ? 'busy' : isOnline ? 'online' : 'offline';
  const statusLabel = isBusy ? t('busy') : isOnline ? t('online') : t('offline');

  const typingState = conversationId != null ? typingMap[String(conversationId)] : null;
  const isTypingFresh = typingState?.timestamp ? Date.now() - typingState.timestamp < 4000 : false;
  const isTyping = Boolean(
    isOnline &&
    typingState?.isTyping &&
    isTypingFresh &&
    friendId != null &&
    String(typingState.userId) === String(friendId)
  );

  const avatarSrc = resolveAvatarUrl(friend?.avatarUrl || friend?.avatar, friend?.username);
  const displayName = friend?.displayName || presenceObj?.displayName || friend?.username || 'User';
  const visibleLastMessage = storedConversation?.lastMessage ?? lastMessage;
  const visibleLastMessageAt = storedConversation?.lastMessageAt ?? lastMessageAt;

  const time = visibleLastMessageAt ? new Date(visibleLastMessageAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

  const lastSeenTimestamp = presenceObj.lastSeen || lastSeenMap[String(friendId)] || friend?.lastSeen;
  const lastSeenRelative = !isOnline && lastSeenTimestamp ? formatLastSeenText(false, lastSeenTimestamp, statusStr) : null;
  const offlineActivity = !isOnline ? getUserActivitySummary(false, lastSeenTimestamp, statusStr) : null;

  const handleClick = (e) => {
    if (conversationId) {
      dispatch(markAsRead(conversationId));
    }
    onClick?.(e);
  };

  const handleAvatarClick = (e) => {
    if (onAvatarClick) {
      e.stopPropagation();
      onAvatarClick(friend);
    }
  };

  return (
    <div
      className={`friend-card ${active ? 'active' : ''}`}
      onClick={handleClick}
      onContextMenu={(e) => {
        if (onContextMenu) {
          e.preventDefault();
          e.stopPropagation();
          onContextMenu(e, friend, conversationId);
        }
      }}
    >
      <div className="friend-avatar-wrap" onClick={handleAvatarClick} title="View profile">
        <img
          className="friend-avatar"
          src={avatarSrc}
          alt={displayName}
          onError={(e) => handleAvatarError(e, displayName || friend?.username)}
        />
        <span
          className={`online-dot ${statusType}`}
          aria-label={statusLabel}
          title={statusLabel}
        ></span>
      </div>

      <div className="friend-info">
        <div className="friend-top">
          <div className="friend-name-wrap">
            <span className="friend-name">{displayName}</span>
            {familyProfile?.roleLabel && (
              <span className="family-role-badge-tag" title={`Family Role: ${familyProfile.roleLabel}`}>
                <i className={familyProfile.roleIcon || 'fa-solid fa-people-roof'} />
                <span>{familyProfile.roleLabel}</span>
              </span>
            )}
            {friend?.username && friend.username !== displayName && (
              <span className="friend-username-sub">@{friend.username}</span>
            )}
          </div>
          {time && <div className="friend-time">{time}</div>}
          {(onMessageClick || onProfileClick || onDelete || onVoiceCallClick || onVideoCallClick) && (
            <div className="friend-card-quick-actions">
              {onMessageClick && (
                <button
                  type="button"
                  className="friend-card-msg-btn"
                  title={`Message @${friend?.username || ''}`}
                  aria-label={`Message ${displayName}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMessageClick(friend, e, conversationId);
                  }}
                >
                  <i className="fa-solid fa-comment-dots"></i>
                </button>
              )}
              {onVoiceCallClick && (
                <button
                  type="button"
                  className="whatsapp-call-btn voice"
                  title={`Voice call ${displayName}`}
                  aria-label={`Voice call ${displayName}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onVoiceCallClick(friend, e, conversationId);
                  }}
                >
                  <i className="fa-solid fa-phone"></i>
                </button>
              )}
              {onVideoCallClick && (
                <button
                  type="button"
                  className="whatsapp-call-btn video"
                  title={`Video call ${displayName}`}
                  aria-label={`Video call ${displayName}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onVideoCallClick(friend, e, conversationId);
                  }}
                >
                  <i className="fa-solid fa-video"></i>
                </button>
              )}
              {onProfileClick && (
                <button
                  type="button"
                  className="friend-card-profile-btn"
                  title={`Check ${displayName}'s profile`}
                  aria-label={`View ${displayName} profile`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onProfileClick(friend, e, conversationId);
                  }}
                >
                  <i className="fa-regular fa-user"></i>
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  className="friend-card-trash-btn"
                  title={`Delete friend @${friend?.username || ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(friend, e, conversationId);
                  }}
                >
                  <i className="fa-solid fa-trash-can"></i>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="friend-bottom">
          <div className={`friend-preview ${isTyping ? 'typing' : ''}`}>
            {isTyping ? (
              <span className="typing-text">
                <span className="typing-dots"><span>.</span><span>.</span><span>.</span></span> {t('typing')}
              </span>
            ) : (visibleLastMessage && formatPreview(visibleLastMessage, t)) ? (
              formatPreview(visibleLastMessage, t)
            ) : (
              <span className={`friend-status-pill ${statusType}`}>
                {isOnline ? statusLabel : (offlineActivity?.label || statusLabel)}
              </span>
            )}
          </div>
        </div>

        {!isOnline && !isTyping && lastSeenRelative && (
          <div className="last-seen" title={offlineActivity?.statusText || lastSeenRelative}>
            <i className="fa-regular fa-clock" style={{ marginRight: '4px', fontSize: '0.75rem' }}></i>
            {lastSeenRelative}
          </div>
        )}
      </div>
    </div>
  );
}