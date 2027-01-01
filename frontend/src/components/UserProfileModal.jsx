import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { getUserProfile, getMutualFriends, blockUser, unblockUser, checkIsBlocked } from '../api/userApi';
import {
  startConversation,
  sendFriendRequest,
  resendChatRequest,
  getConversationWithUser,
  acceptChatRequest,
  declineChatRequest,
  cancelChatRequest,
  deleteConversationWithUser,
} from '../api/conversationApi';
import { createPortal } from 'react-dom';
import { getUserPosts, createPost, toggleLikePost, getPostComments, addPostComment } from '../api/postApi';
import { formatJoinedDate, formatLastSeenText, formatTimeAgo, useRelativeTimeTick } from '../utils/timeAgo';
import { isReelPost } from '../utils/reelsData';
import { unmarkFriendDeleted } from '../utils/deletedFriends';
import { resolveAvatarUrl, handleAvatarError, getInitials } from '../utils/avatarUrl';
import { resolveBackendUrl } from '../utils/apiBaseUrl';
import { getFriendFamilyProfile } from '../utils/familyProfiles';
import { getLanguageInfo } from '../utils/languages';
import { isBirthdayToday } from '../utils/birthday';
import '../styles/profileModal.css';

export default function UserProfileModal({ user, userId, onClose, onStartCall }) {
  useRelativeTimeTick(30000);
  const navigate = useNavigate();
  const currentUser = useSelector((state) => state.auth?.user);
  const [activeProfileOverride, setActiveProfileOverride] = useState(null);
  const activeUserProp = activeProfileOverride || user;
  const activeUserIdProp = activeProfileOverride?.id || activeProfileOverride?.userId || userId;
  const [profile, setProfile] = useState(activeUserProp || null);
  const [loading, setLoading] = useState(!activeUserProp && Boolean(activeUserIdProp));
  const [relationship, setRelationship] = useState({ exists: false, status: 'NONE', isInitiator: false, conversationId: null });
  const [relLoading, setRelLoading] = useState(false);
  const [actionSuccessMsg, setActionSuccessMsg] = useState('');
  const [isBlocked, setIsBlocked] = useState(false);
  const [blockLoading, setBlockLoading] = useState(false);
  const [wallPosts, setWallPosts] = useState([]);
  const [wallLoading, setWallLoading] = useState(false);
  const [wallLocked, setWallLocked] = useState(false);
  const [mutualFriends, setMutualFriends] = useState([]);
  const [mutualLoading, setMutualLoading] = useState(false);
  const [wallComposerText, setWallComposerText] = useState('');
  const [postingWall, setPostingWall] = useState(false);
  const [showFriendsMenu, setShowFriendsMenu] = useState(false);
  const [activeTab, setActiveTab] = useState('posts'); // 'posts' | 'photos' | 'mutual' | 'about'
  const [sharingPostId, setSharingPostId] = useState(null);
  const [sharedPostIds, setSharedPostIds] = useState({});
  const [shareFeedback, setShareFeedback] = useState('');
  const [wallComments, setWallComments] = useState({});
  const [wallCommentInputs, setWallCommentInputs] = useState({});
  const [photoViewer, setPhotoViewer] = useState(null); // { src, caption, time, post, isAvatar }
  const [photoZoomed, setPhotoZoomed] = useState(false);

  const targetId = String(activeUserProp?.id || activeUserProp?.userId || activeUserIdProp);
  const isOwnProfile = Boolean(currentUser && String(currentUser.userId || currentUser.id) === String(targetId));
  const presenceState = useSelector((state) => state.presence?.userStatuses?.[targetId]);
  const chatConversations = useSelector((state) => state.chat?.conversations || {});
  const knownConv = useMemo(() => {
    const matched = Object.values(chatConversations).filter(
      (c) => String(c?.otherUser?.id || c?.otherUser?.userId) === String(targetId)
    );
    return (
      matched.find((c) => c?.status === 'ACCEPTED') ||
      matched.find((c) => c?.status === 'PENDING') ||
      matched[0] ||
      null
    );
  }, [chatConversations, targetId]);
  const isOnline = presenceState?.online ?? (presenceState?.status && presenceState?.status !== 'offline');
  const statusStr = presenceState?.status || profile?.customStatus || (isOnline ? 'online' : 'offline');
  const lastSeenVal = presenceState?.lastSeen || profile?.lastSeen;

  useEffect(() => {
    setActiveProfileOverride(null);
  }, [user, userId]);

  useEffect(() => {
    setProfile(activeUserProp || null);
    setActiveTab('posts');
    if (activeUserIdProp && (!activeUserProp || !activeUserProp.bio || !activeUserProp.birthDate)) {
      setLoading(!activeUserProp);
      getUserProfile(activeUserIdProp)
        .then((data) => setProfile(data))
        .catch(() => {})
        .finally(() => setLoading(false));
    }
  }, [activeUserIdProp, activeUserProp]);

  useEffect(() => {
    if (isOwnProfile) {
      setRelationship({ exists: false, status: 'SELF', isInitiator: false, conversationId: null });
      return undefined;
    }

    if (knownConv?.status === 'ACCEPTED') {
      setRelationship((prev) => ({
        exists: true,
        status: 'ACCEPTED',
        isInitiator: false,
        conversationId: knownConv.conversationId || prev.conversationId || null,
      }));
    }

    const friendId = profile?.id || activeUserIdProp;
    if (friendId) {
      const syncRel = () => {
        getConversationWithUser(friendId)
          .then((rel) => {
            if (rel && rel.status) {
              if (knownConv?.status === 'ACCEPTED' && rel.status !== 'ACCEPTED') {
                setRelationship({
                  exists: true,
                  status: 'ACCEPTED',
                  isInitiator: false,
                  conversationId: knownConv.conversationId || rel.conversationId || null,
                });
              } else {
                setRelationship(rel);
              }
            }
          })
          .catch(() => {});
      };

      syncRel();

      checkIsBlocked(friendId)
        .then((res) => {
          if (res && res.blockedByMe !== undefined) {
            setIsBlocked(Boolean(res.blockedByMe));
          }
        })
        .catch(() => {});

      window.addEventListener('giochat-conversations-updated', syncRel);
      return () => window.removeEventListener('giochat-conversations-updated', syncRel);
    }
  }, [profile, activeUserIdProp, isOwnProfile, knownConv?.status, knownConv?.conversationId]);

  const canViewWall = isOwnProfile || relationship.status === 'ACCEPTED' || knownConv?.status === 'ACCEPTED';

  useEffect(() => {
    const wallUserId = profile?.id || profile?.userId || activeUserIdProp;
    if (!wallUserId) return;

    if (canViewWall) {
      setWallLoading(true);
      setWallLocked(false);
      getUserPosts(wallUserId)
        .then((posts) => {
          setWallPosts(Array.isArray(posts) ? posts.filter((p) => !isReelPost(p)) : []);
        })
        .catch((err) => {
          setWallPosts([]);
          if (err?.response?.status === 403) {
            setWallLocked(true);
          }
        })
        .finally(() => setWallLoading(false));
    } else {
      setWallPosts([]);
      setWallLocked(true);
      setWallLoading(false);
    }

    setMutualLoading(true);
    getMutualFriends(wallUserId)
      .then((list) => setMutualFriends(Array.isArray(list) ? list : []))
      .catch(() => setMutualFriends([]))
      .finally(() => setMutualLoading(false));
  }, [profile, activeUserIdProp, canViewWall]);

  if (!profile && !loading) return null;

  const displayName = profile?.displayName || profile?.username || 'User';
  const username = profile?.username || '';
  const avatarUrl = profile?.avatarUrl;
  const resolvedAvatarSrc = avatarUrl ? resolveAvatarUrl(avatarUrl, displayName || username) : null;
  const bio = profile?.bio || 'No bio provided yet.';
  const joinedText = formatJoinedDate(profile?.createdAt);
  const statusText = formatLastSeenText(isOnline, lastSeenVal, statusStr);
  const languageInfo = getLanguageInfo(profile?.preferredLanguage || 'en');
  const familyProfile = getFriendFamilyProfile(targetId);

  const handleWriteOnWall = async (customText = null, postType = 'wall_post') => {
    const wallUserId = profile?.id || profile?.userId || activeUserIdProp;
    const text = (customText ?? wallComposerText).trim();
    if (!wallUserId || !text || postingWall) return;
    try {
      setPostingWall(true);
      const created = await createPost({
        content: text,
        targetUserId: wallUserId,
        postType,
        language: profile?.preferredLanguage || 'en',
      });
      setWallPosts((prev) => [created, ...prev]);
      if (customText == null) setWallComposerText('');
      setShareFeedback(
        postType === 'birthday_wish'
          ? `🎂 Happy Birthday wish posted on ${displayName}'s wall!`
          : `Posted on ${displayName}'s wall!`
      );
      window.dispatchEvent(new CustomEvent('giochat-posts-updated', { detail: created }));
    } catch (err) {
      setShareFeedback(err?.response?.data?.error || 'Could not post to wall right now.');
    } finally {
      setPostingWall(false);
    }
  };

  const formatBirthdayDisplay = (dateStr) => {
    if (!dateStr || dateStr.length < 10) return null;
    try {
      const parsed = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
      return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch {
      return dateStr;
    }
  };
  const canSeeBirthday = relationship.status === 'SELF' || relationship.status === 'ACCEPTED';
  const birthdayDisplay = canSeeBirthday ? formatBirthdayDisplay(profile?.birthDate) : null;
  const birthdayIsToday = canSeeBirthday ? isBirthdayToday(profile) : false;

  const isVideoPost = (post) =>
    post?.mediaType === 'video' || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(post?.mediaUrl || '');

  const isImagePost = (post) =>
    Boolean(post?.mediaUrl) && !isVideoPost(post);

  const photoPosts = wallPosts.filter(isImagePost);
  const coverPhotoSrc = photoPosts[0]?.mediaUrl ? resolveBackendUrl(photoPosts[0].mediaUrl) : null;

  const openPhotoViewer = (item) => {
    setPhotoZoomed(false);
    setPhotoViewer(item);
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (photoViewer) {
          setPhotoViewer(null);
        } else {
          onClose?.();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [photoViewer, onClose]);

  useEffect(() => {
    if (!shareFeedback) return undefined;
    const timer = window.setTimeout(() => setShareFeedback(''), 3500);
    return () => window.clearTimeout(timer);
  }, [shareFeedback]);

  const handleSharePostToWall = async (post, fallbackSrc = null) => {
    const shareKey = post?.id ? String(post.id) : 'profile-photo';
    if (sharingPostId === shareKey) return;
    try {
      setSharingPostId(shareKey);
      const authorLabel =
        displayName && username && displayName.trim().toLowerCase() !== username.trim().toLowerCase()
          ? `${displayName} (@${username})`
          : `@${username || displayName}`;
      const originalText = (post?.content || '').trim();
      const rawMediaUrl = post?.mediaUrl || fallbackSrc || null;
      const mediaKind = post?.mediaType || (rawMediaUrl ? (isVideoPost(post) ? 'video' : 'image') : 'text');
      const sharedContent = originalText
        ? `🔁 Shared from ${authorLabel}:\n\n${originalText}`
        : `🔁 Shared ${mediaKind === 'video' ? 'a video' : 'a photo'} from ${authorLabel}`;

      const created = await createPost({
        content: sharedContent,
        mediaUrl: rawMediaUrl,
        mediaType: mediaKind,
        language: post?.language || profile?.preferredLanguage || 'en',
      });

      setSharedPostIds((prev) => ({ ...prev, [shareKey]: true }));
      setShareFeedback(`Shared ${displayName}'s update to your wall!`);
      window.dispatchEvent(new CustomEvent('giochat-posts-updated', { detail: created }));
    } catch (err) {
      console.error('Failed to share to wall:', err);
      setShareFeedback('Could not share right now. Please try again.');
    } finally {
      setSharingPostId(null);
    }
  };

  const handleToggleWallLike = async (postId) => {
    setWallPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const willLike = !p.likedByMe;
        return {
          ...p,
          likedByMe: willLike,
          likeCount: willLike ? (p.likeCount || 0) + 1 : Math.max(0, (p.likeCount || 0) - 1),
        };
      })
    );
    try {
      const updated = await toggleLikePost(postId);
      setWallPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)));
    } catch (err) {
      console.error('Failed toggling like:', err);
    }
  };

  const handleToggleWallComments = async (postId) => {
    const curr = wallComments[postId];
    if (curr?.open) {
      setWallComments((prev) => ({ ...prev, [postId]: { ...prev[postId], open: false } }));
      return;
    }
    setWallComments((prev) => ({
      ...prev,
      [postId]: { open: true, loading: true, list: prev[postId]?.list || [] },
    }));
    try {
      const list = await getPostComments(postId);
      setWallComments((prev) => ({
        ...prev,
        [postId]: { open: true, loading: false, list: Array.isArray(list) ? list : [] },
      }));
    } catch {
      setWallComments((prev) => ({
        ...prev,
        [postId]: { open: true, loading: false, list: [] },
      }));
    }
  };

  const handleAddWallComment = async (postId) => {
    const text = (wallCommentInputs[postId] || '').trim();
    if (!text) return;
    try {
      const newComment = await addPostComment(postId, text);
      setWallCommentInputs((prev) => ({ ...prev, [postId]: '' }));
      setWallComments((prev) => ({
        ...prev,
        [postId]: {
          open: true,
          loading: false,
          list: [...(prev[postId]?.list || []), newComment],
        },
      }));
      setWallPosts((prev) =>
        prev.map((p) =>
          p.id === postId ? { ...p, commentsCount: (p.commentsCount || 0) + 1 } : p
        )
      );
    } catch (err) {
      console.error('Failed adding comment:', err);
    }
  };

  const handleSendFriendRequest = async () => {
    const friendIdToUse = profile?.id || profile?.userId || userId;
    if (!friendIdToUse || isAccepted) return;
    try {
      setRelLoading(true);
      unmarkFriendDeleted(friendIdToUse, username);
      const res = await sendFriendRequest(friendIdToUse);
      const nextStatus = res?.status || 'PENDING';
      setRelationship({
        exists: true,
        status: nextStatus,
        isInitiator: nextStatus === 'PENDING',
        conversationId: res?.conversationId || relationship?.conversationId,
      });
      setActionSuccessMsg(nextStatus === 'ACCEPTED' ? 'You are already friends!' : 'Friend request sent!');
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
      setTimeout(() => setActionSuccessMsg(''), 3500);
    } catch (err) {
      console.error('Failed to send friend request', err);
    } finally {
      setRelLoading(false);
    }
  };

  const handleUnfriend = async () => {
    const friendIdToUse = profile?.id || profile?.userId || userId;
    if (!friendIdToUse) return;
    try {
      setRelLoading(true);
      setShowFriendsMenu(false);
      await deleteConversationWithUser(friendIdToUse);
      setRelationship({
        exists: false,
        status: 'NONE',
        isInitiator: false,
        conversationId: null,
      });
      setActionSuccessMsg('Removed from Friends');
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
      setTimeout(() => setActionSuccessMsg(''), 3500);
    } catch (err) {
      console.error('Failed to unfriend user', err);
    } finally {
      setRelLoading(false);
    }
  };

  const handleAcceptRequest = async () => {
    try {
      setRelLoading(true);
      await acceptChatRequest(relationship.conversationId);
      setRelationship((prev) => ({ ...prev, status: 'ACCEPTED' }));
      setActionSuccessMsg('Request accepted!');
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
      setTimeout(() => setActionSuccessMsg(''), 3500);
    } catch (err) {
      console.error('Failed to accept request', err);
    } finally {
      setRelLoading(false);
    }
  };

  const handleDeclineRequest = async () => {
    try {
      setRelLoading(true);
      await declineChatRequest(relationship.conversationId);
      setRelationship((prev) => ({ ...prev, status: 'DECLINED' }));
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
    } catch (err) {
      console.error('Failed to decline request', err);
    } finally {
      setRelLoading(false);
    }
  };

  const handleCancelRequest = async () => {
    try {
      setRelLoading(true);
      await cancelChatRequest(relationship.conversationId);
      setRelationship((prev) => ({ ...prev, status: 'DECLINED', isInitiator: false }));
      setActionSuccessMsg('Friend request cancelled');
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
      setTimeout(() => setActionSuccessMsg(''), 3000);
    } catch (err) {
      console.error('Failed to cancel friend request', err);
    } finally {
      setRelLoading(false);
    }
  };

  const handleResendRequest = async () => {
    const friendIdToUse = profile?.id || profile?.userId || userId;
    if (!friendIdToUse) return;
    try {
      setRelLoading(true);
      await resendChatRequest(relationship.conversationId || undefined, friendIdToUse);
      setRelationship((prev) => ({ ...prev, status: 'PENDING', isInitiator: true }));
      setActionSuccessMsg('Friend request re-sent!');
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
      setTimeout(() => setActionSuccessMsg(''), 3500);
    } catch (err) {
      console.error('Failed to re-send friend request', err);
    } finally {
      setRelLoading(false);
    }
  };

  const handleSendMessage = async () => {
    const friendIdToUse = profile?.id || profile?.userId || userId;
    if (!friendIdToUse) return;
    unmarkFriendDeleted(friendIdToUse, profile?.username);
    try {
      const res = await startConversation(friendIdToUse);
      onClose();
      navigate(`/chat/${res.conversationId}`, { state: { friend: profile } });
    } catch (err) {
      console.error('Failed to start chat', err);
    }
  };

  const handleToggleBlock = async () => {
    const friendIdToUse = profile?.id || profile?.userId || userId;
    if (!friendIdToUse) return;
    setBlockLoading(true);
    try {
      if (isBlocked) {
        await unblockUser(friendIdToUse);
        setIsBlocked(false);
        setActionSuccessMsg('User unblocked');
      } else {
        await blockUser(friendIdToUse);
        setIsBlocked(true);
        setActionSuccessMsg('User blocked');
      }
      setTimeout(() => setActionSuccessMsg(''), 3000);
    } catch (err) {
      console.error('Failed to toggle block:', err);
    } finally {
      setBlockLoading(false);
    }
  };

  const handleStartCall = (type) => {
    onClose();
    if (onStartCall) {
      onStartCall(profile, type);
    } else {
      handleSendMessage();
    }
  };

  const isAccepted = !isOwnProfile && relationship.status === 'ACCEPTED';
  const isPending = !isOwnProfile && relationship.status === 'PENDING';
  const isDeclined = !isOwnProfile && relationship.status === 'DECLINED';
  const isNone = !isOwnProfile && (!relationship.exists || relationship.status === 'NONE');

  const renderActionButtons = () => {
    if (isOwnProfile) return null;
    return (
    <div className="profile-modal-actions">
      {/* STATE 1: ALREADY FRIENDS (Facebook-style Friends badge + Message / Voice / Video) */}
      {isAccepted && (
        <div className="profile-actions-row profile-actions-accepted-wrap">
          <div className="profile-friends-menu-wrap">
            <button
              type="button"
              className="profile-fb-btn secondary friends-status-btn"
              onClick={() => setShowFriendsMenu((prev) => !prev)}
              disabled={relLoading}
              aria-expanded={showFriendsMenu}
            >
              <i className="fa-solid fa-user-check"></i>
              <span>Friends</span>
              <i className="fa-solid fa-caret-down" style={{ fontSize: '0.72rem', opacity: 0.8 }}></i>
            </button>
            {showFriendsMenu && (
              <div className="profile-friends-dropdown" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="profile-friends-dropdown-item danger"
                  onClick={handleUnfriend}
                  disabled={relLoading}
                >
                  <i className="fa-solid fa-user-minus"></i>
                  <span>Unfriend</span>
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            className="profile-fb-btn primary message-btn"
            onClick={handleSendMessage}
          >
            <i className="fa-solid fa-comment-dots"></i>
            <span>Message</span>
          </button>
          <button
            type="button"
            className="profile-fb-btn secondary icon-btn"
            onClick={() => handleStartCall('voice')}
            title="Voice Call"
            aria-label="Voice Call"
          >
            <i className="fa-solid fa-phone"></i>
            <span>Voice</span>
          </button>
          <button
            type="button"
            className="profile-fb-btn secondary icon-btn"
            onClick={() => handleStartCall('video')}
            title="Video Call"
            aria-label="Video Call"
          >
            <i className="fa-solid fa-video"></i>
            <span>Video</span>
          </button>
        </div>
      )}

      {/* STATE 2: INCOMING REQUEST -> CONFIRM / DELETE */}
      {isPending && !relationship.isInitiator && (
        <div className="profile-actions-row">
          <button
            type="button"
            className="profile-fb-btn primary"
            onClick={handleAcceptRequest}
            disabled={relLoading}
          >
            <i className="fa-solid fa-user-check"></i>
            <span>Confirm</span>
          </button>
          <button
            type="button"
            className="profile-fb-btn secondary"
            onClick={handleDeclineRequest}
            disabled={relLoading}
          >
            <i className="fa-solid fa-xmark"></i>
            <span>Delete</span>
          </button>
        </div>
      )}

      {/* STATE 3: OUTGOING REQUEST -> PENDING */}
      {isPending && relationship.isInitiator && (
        <div className="profile-actions-col">
          <div className="profile-actions-row">
            <button
              type="button"
              className="profile-fb-btn secondary pending-btn"
              onClick={handleResendRequest}
              disabled={relLoading}
            >
              <i className="fa-solid fa-rotate-right"></i>
              <span>Re-send</span>
            </button>
            <button
              type="button"
              className="profile-fb-btn secondary pending-btn"
              onClick={handleCancelRequest}
              disabled={relLoading}
            >
              <i className="fa-solid fa-xmark"></i>
              <span>Cancel</span>
            </button>
          </div>
          <span className="profile-pending-hint">Waiting for @{username} to accept in their Friends list before messaging</span>
        </div>
      )}

      {/* STATE 4: NOT FRIENDS (Add Friend only — messaging unlocks once accepted) */}
      {(isNone || isDeclined) && !isOwnProfile && (
        <div className="profile-actions-row">
          <button
            type="button"
            className="profile-fb-btn primary"
            onClick={handleSendFriendRequest}
            disabled={relLoading}
          >
            <i className="fa-solid fa-user-plus"></i>
            <span>Add Friend</span>
          </button>
        </div>
      )}
    </div>
  );
  };

  const modalMarkup = (
    <div className="profile-modal-backdrop" onClick={onClose}>
      <div className="profile-modal-card fb-friend-profile-card" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="profile-modal-close-btn" onClick={onClose} aria-label="Close">
            <i className="fa-solid fa-xmark"></i>
          </button>

          {/* Facebook Friends Cover Banner */}
          <div
            className={`profile-fb-cover ${coverPhotoSrc ? 'has-cover-img clickable' : ''}`}
            style={coverPhotoSrc ? { backgroundImage: `url(${coverPhotoSrc})` } : undefined}
            onClick={() => {
              if (coverPhotoSrc && photoPosts[0]) {
                openPhotoViewer({
                  src: coverPhotoSrc,
                  caption: photoPosts[0].content || `${displayName}'s photo`,
                  time: formatTimeAgo(photoPosts[0].createdAt),
                  post: photoPosts[0],
                  isAvatar: false,
                });
              }
            }}
            title={coverPhotoSrc ? 'Click to view featured photo & details' : undefined}
          >
            <div className="profile-fb-cover-overlay" />
            <div className="profile-fb-cover-badge">
              {isOwnProfile ? (
                <span><i className="fa-solid fa-user"></i> Your Profile</span>
              ) : isAccepted ? (
                <span><i className="fa-solid fa-user-check"></i> Friends</span>
              ) : isPending ? (
                <span><i className="fa-solid fa-clock"></i> Friend Request</span>
              ) : (
                <span><i className="fa-solid fa-earth-americas"></i> GioStex Profile</span>
              )}
            </div>
          </div>

          {/* Facebook Identity Row (Overlapping Clickable Avatar + Name + Status) */}
          <div className="profile-fb-identity-row">
            <button
              type="button"
              className="profile-modal-avatar-wrapper profile-avatar-click-btn"
              onClick={() =>
                openPhotoViewer({
                  src: resolvedAvatarSrc || resolveAvatarUrl(null, displayName || username),
                  caption: profile?.bio || `${displayName} (@${username})`,
                  time: statusText,
                  post: null,
                  isAvatar: true,
                })
              }
              title={`Click to enlarge ${displayName}'s picture & see details`}
            >
              {resolvedAvatarSrc ? (
                <img
                  src={resolvedAvatarSrc}
                  alt={displayName}
                  className="profile-modal-avatar"
                  onError={(e) => handleAvatarError(e, displayName || username)}
                />
              ) : (
                <div className="profile-modal-avatar-fallback">
                  {getInitials(displayName || username)}
                </div>
              )}
              <span className={`profile-modal-status-badge ${isOnline ? (statusStr === 'busy' ? 'busy' : 'online') : 'offline'}`} />
              <span className="profile-avatar-zoom-badge" aria-hidden="true">
                <i className="fa-solid fa-expand"></i>
              </span>
            </button>

            <div className="profile-fb-identity-text">
              <div className="profile-fb-name-line">
                <h2 className="profile-modal-name">{displayName}</h2>
                {familyProfile?.roleLabel && (
                  <span className="profile-family-pill">
                    <i className={familyProfile.roleIcon || 'fa-solid fa-people-roof'} />
                    <span>{familyProfile.roleLabel}</span>
                  </span>
                )}
              </div>
              <p className="profile-modal-handle">
                @{username} • {wallPosts.length} {wallPosts.length === 1 ? 'post' : 'posts'} • {photoPosts.length} {photoPosts.length === 1 ? 'photo' : 'photos'}
              </p>
              <div className={`profile-modal-status-pill ${isOnline ? (statusStr === 'busy' ? 'busy' : 'online') : 'offline'}`}>
                <span className="profile-status-dot" />
                <span>{statusText}</span>
              </div>
            </div>
          </div>

          {/* Facebook Primary Actions (Message, Call, Add/Confirm Friend) */}
          {renderActionButtons()}

          {(actionSuccessMsg || shareFeedback) && (
            <div className="profile-share-toast" role="status">
              <i className="fa-solid fa-circle-check"></i>
              <span>{shareFeedback || actionSuccessMsg}</span>
            </div>
          )}

          {activeProfileOverride && (
            <div style={{ padding: '6px 16px 0' }}>
              <button
                type="button"
                className="profile-intro-more-link"
                onClick={() => setActiveProfileOverride(null)}
              >
                ← Back to {user?.displayName || user?.username || 'previous profile'}
              </button>
            </div>
          )}

          {/* Facebook Friends Profile Navigation Tabs */}
          <div className="profile-fb-tabs" role="tablist" aria-label="Friend profile sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'posts'}
              className={`profile-fb-tab ${activeTab === 'posts' ? 'active' : ''}`}
              onClick={() => setActiveTab('posts')}
            >
              <i className="fa-regular fa-newspaper"></i>
              <span>News &amp; Wall</span>
              <span className="profile-tab-count">{wallPosts.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'photos'}
              className={`profile-fb-tab ${activeTab === 'photos' ? 'active' : ''}`}
              onClick={() => setActiveTab('photos')}
            >
              <i className="fa-regular fa-images"></i>
              <span>Photos</span>
              <span className="profile-tab-count">{photoPosts.length + (resolvedAvatarSrc ? 1 : 0)}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mutual'}
              className={`profile-fb-tab ${activeTab === 'mutual' ? 'active' : ''}`}
              onClick={() => setActiveTab('mutual')}
            >
              <i className="fa-solid fa-user-group"></i>
              <span>Mutual</span>
              <span className="profile-tab-count">{mutualFriends.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'about'}
              className={`profile-fb-tab ${activeTab === 'about' ? 'active' : ''}`}
              onClick={() => setActiveTab('about')}
            >
              <i className="fa-solid fa-circle-info"></i>
              <span>Details</span>
            </button>
          </div>

          {/* Tab Panel Content */}
          <div className="profile-modal-body fb-profile-body">
            {activeTab === 'posts' && (
              <>
                {/* Facebook Intro Card */}
                <div className="profile-fb-intro-card">
                  <div className="profile-fb-intro-header">
                    <span className="profile-modal-section-title">Intro &amp; Details</span>
                    <button
                      type="button"
                      className="profile-intro-more-link"
                      onClick={() => setActiveTab('about')}
                    >
                      Full details
                    </button>
                  </div>
                  <p className="profile-modal-bio">{bio}</p>
                  <div className="profile-fb-intro-chips">
                    <span className="profile-intro-chip">
                      <i className="fa-regular fa-calendar"></i> {joinedText}
                    </span>
                    <span className="profile-intro-chip">
                      <span>{languageInfo.flag}</span> Speaks {languageInfo.name}
                    </span>
                    {birthdayDisplay && (
                      <span className="profile-intro-chip">
                        🎂 {birthdayIsToday ? 'Birthday Today!' : `Birthday: ${birthdayDisplay}`}
                      </span>
                    )}
                    {photoPosts.length > 0 && (
                      <button
                        type="button"
                        className="profile-intro-chip interactive"
                        onClick={() => setActiveTab('photos')}
                      >
                        <i className="fa-regular fa-images"></i> {photoPosts.length} Photos
                      </button>
                    )}
                  </div>
                </div>

                {/* Friend's News & Wall Feed */}
                <div className="profile-modal-wall">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                    <span className="profile-modal-section-title" style={{ marginBottom: 0 }}>
                      {displayName}&apos;s Wall &amp; Activity
                    </span>
                    {isAccepted && birthdayIsToday && (
                      <button
                        type="button"
                        disabled={postingWall}
                        onClick={() =>
                          handleWriteOnWall(
                            `Happy Birthday ${displayName}! 🎂🎉🥳 Wishing you happiness, health, and an amazing year ahead!`,
                            'birthday_wish'
                          )
                        }
                        style={{
                          background: 'linear-gradient(135deg, #f59e0b, #ec4899)',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '9999px',
                          padding: '6px 12px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        🎂 Wish Happy Birthday
                      </button>
                    )}
                  </div>

                  {(isAccepted || isOwnProfile) && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleWriteOnWall(null, isOwnProfile ? 'normal' : 'wall_post');
                      }}
                      style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}
                    >
                      <input
                        type="text"
                        className="fb-input"
                        style={{ flex: 1, padding: '8px 12px', fontSize: '0.88rem' }}
                        value={wallComposerText}
                        onChange={(e) => setWallComposerText(e.target.value)}
                        placeholder={isOwnProfile ? 'Share an update on your wall...' : `Write something on ${displayName}'s wall...`}
                      />
                      <button
                        type="submit"
                        disabled={postingWall || !wallComposerText.trim()}
                        style={{
                          padding: '8px 14px',
                          borderRadius: '10px',
                          border: 'none',
                          background: '#1877f2',
                          color: '#fff',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {postingWall ? '...' : 'Post'}
                      </button>
                    </form>
                  )}
                  {wallLoading ? (
                    <p className="profile-modal-wall-empty">
                      <i className="fa-solid fa-spinner fa-spin"></i> Loading wall news...
                    </p>
                  ) : wallLocked && !isAccepted && !isOwnProfile ? (
                    <p className="profile-modal-wall-empty">
                      <i className="fa-solid fa-lock"></i> Become friends to view this wall.
                    </p>
                  ) : wallPosts.length === 0 ? (
                    <p className="profile-modal-wall-empty">
                      No news or wall posts yet from {displayName}.
                    </p>
                  ) : (
                    <div className="profile-modal-wall-list">
                      {wallPosts.map((post) => {
                        const mediaSrc = post.mediaUrl ? resolveBackendUrl(post.mediaUrl) : null;
                        const isVideo = isVideoPost(post);
                        const isShared = Boolean(sharedPostIds[String(post.id)]);
                        const isSharing = sharingPostId === String(post.id);
                        const cState = wallComments[post.id] || { open: false, loading: false, list: [] };
                        const postAuthorName = post.displayName || post.username || displayName;
                        const postAuthorAvatar = post.avatarUrl
                          ? resolveAvatarUrl(post.avatarUrl, postAuthorName)
                          : (resolvedAvatarSrc || resolveAvatarUrl(null, postAuthorName));

                        return (
                          <article className="profile-fb-post-card" key={post.id}>
                            <header className="profile-fb-post-header">
                              <button
                                type="button"
                                className="profile-fb-post-author-btn"
                                onClick={() =>
                                  openPhotoViewer({
                                    src: postAuthorAvatar,
                                    caption: post.content || `${postAuthorName}'s profile`,
                                    time: formatTimeAgo(post.createdAt),
                                    post,
                                    isAvatar: true,
                                  })
                                }
                                title="Click picture to view friend details"
                              >
                                <img
                                  src={postAuthorAvatar}
                                  alt={postAuthorName}
                                  className="profile-fb-post-avatar"
                                  onError={(e) => handleAvatarError(e, postAuthorName)}
                                />
                              </button>
                              <div className="profile-fb-post-meta">
                                <div className="profile-fb-post-name">
                                  {postAuthorName}
                                  {post.targetUsername && String(post.targetUserId) !== String(post.userId) && (
                                    <span style={{ fontWeight: 500, color: '#94a3b8', marginLeft: 6, fontSize: '0.84rem' }}>
                                      ▸ @{post.targetUsername}
                                    </span>
                                  )}
                                  {post.postType === 'birthday_wish' && (
                                    <span style={{ marginLeft: 8, padding: '2px 8px', borderRadius: 9999, background: 'rgba(236,72,153,0.18)', color: '#f472b6', fontSize: '0.72rem', fontWeight: 700 }}>
                                      🎂 Birthday Wish
                                    </span>
                                  )}
                                </div>
                                <div className="profile-fb-post-sub">
                                  <span>{formatTimeAgo(post.createdAt)}</span>
                                  {post.language && (
                                    <>
                                      <span>•</span>
                                      <span className="profile-fb-post-lang">
                                        {getLanguageInfo(post.language).flag} {post.language.toUpperCase()}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </header>

                            {post.content && (
                              <p className="profile-fb-post-text">{post.content}</p>
                            )}

                            {mediaSrc && isVideo && (
                              <div className="profile-fb-post-media-wrap">
                                <video src={mediaSrc} controls playsInline className="profile-fb-post-video" />
                              </div>
                            )}

                            {mediaSrc && !isVideo && (
                              <button
                                type="button"
                                className="profile-fb-post-media-btn"
                                onClick={() =>
                                  openPhotoViewer({
                                    src: mediaSrc,
                                    caption: post.content || '',
                                    time: formatTimeAgo(post.createdAt),
                                    post,
                                    isAvatar: false,
                                  })
                                }
                                title="Click picture to see photo & friend details"
                              >
                                <img src={mediaSrc} alt={post.content || displayName} className="profile-modal-wall-media" />
                                <span className="profile-media-detail-pill">
                                  <i className="fa-solid fa-magnifying-glass-plus"></i> View Details
                                </span>
                              </button>
                            )}

                            {(post.likeCount > 0 || (Array.isArray(post.likedUsers) && post.likedUsers.length > 0)) && (() => {
                              const likers = Array.isArray(post.likedUsers) ? post.likedUsers : [];
                              const total = Math.max(post.likeCount || 0, likers.length);
                              const myId = currentUser?.userId || currentUser?.id;
                              const first = likers[0];
                              const firstName = first
                                ? myId != null && String(first.id) === String(myId)
                                  ? 'You'
                                  : first.displayName || `@${first.username}`
                                : post.likedByMe
                                ? 'You'
                                : null;
                              const label = firstName
                                ? total === 1
                                  ? `Liked by ${firstName}`
                                  : `Liked by ${firstName} & ${total - 1} ${total - 1 === 1 ? 'other' : 'others'}`
                                : `${total} ${total === 1 ? 'person liked this' : 'people liked this'}`;
                              return (
                                <div className="profile-fb-post-likes-summary">
                                  <i className="fa-solid fa-heart" style={{ color: '#ef4444' }} />
                                  <span>{label}</span>
                                </div>
                              );
                            })()}

                            <footer className="profile-fb-post-footer">
                              <button
                                type="button"
                                className={`profile-fb-post-action ${post.likedByMe ? 'liked' : ''}`}
                                onClick={() => handleToggleWallLike(post.id)}
                              >
                                <i className={`${post.likedByMe ? 'fa-solid' : 'fa-regular'} fa-heart`}></i>
                                <span>{post.likeCount || 0}</span>
                              </button>

                              <button
                                type="button"
                                className={`profile-fb-post-action ${cState.open ? 'active' : ''}`}
                                onClick={() => handleToggleWallComments(post.id)}
                              >
                                <i className="fa-regular fa-comment"></i>
                                <span>{post.commentsCount || 0}</span>
                              </button>

                              <button
                                type="button"
                                className={`profile-fb-post-action share-wall-btn ${isShared ? 'shared' : ''}`}
                                onClick={() => handleSharePostToWall(post)}
                                disabled={isSharing}
                                title="Share this post to your own wall"
                              >
                                <i className={`fa-solid ${isSharing ? 'fa-spinner fa-spin' : isShared ? 'fa-check' : 'fa-share'}`}></i>
                                <span>{isShared ? 'Shared to Wall' : 'Share to Wall'}</span>
                              </button>
                            </footer>

                            {cState.open && (
                              <div className="profile-fb-comments-box">
                                {cState.loading ? (
                                  <p className="profile-fb-comments-empty">Loading comments...</p>
                                ) : cState.list.length === 0 ? (
                                  <p className="profile-fb-comments-empty">No comments yet. Say hello!</p>
                                ) : (
                                  <div className="profile-fb-comments-list">
                                    {cState.list.map((c) => (
                                      <div key={c.id} className="profile-fb-comment-item">
                                        <strong>{c.displayName || c.username}</strong>
                                        <span>{c.content}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                <div className="profile-fb-comment-form">
                                  <input
                                    type="text"
                                    placeholder={`Comment on ${displayName}'s post...`}
                                    value={wallCommentInputs[post.id] || ''}
                                    onChange={(e) =>
                                      setWallCommentInputs((prev) => ({ ...prev, [post.id]: e.target.value }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleAddWallComment(post.id);
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleAddWallComment(post.id)}
                                    disabled={!(wallCommentInputs[post.id] || '').trim()}
                                  >
                                    Post
                                  </button>
                                </div>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}

            {activeTab === 'photos' && (
              <div className="profile-fb-photos-section">
                <span className="profile-modal-section-title">
                  Photos of {displayName}
                </span>
                <div className="profile-fb-photos-grid">
                  {resolvedAvatarSrc && (
                    <button
                      type="button"
                      className="profile-fb-photo-tile"
                      onClick={() =>
                        openPhotoViewer({
                          src: resolvedAvatarSrc,
                          caption: `${displayName}'s Profile Picture • ${bio}`,
                          time: statusText,
                          post: null,
                          isAvatar: true,
                        })
                      }
                      title="View profile picture & friend details"
                    >
                      <img
                        src={resolvedAvatarSrc}
                        alt={`${displayName} profile`}
                        onError={(e) => handleAvatarError(e, displayName || username)}
                      />
                      <span className="profile-photo-tile-tag">Profile Photo</span>
                    </button>
                  )}

                  {photoPosts.map((post) => {
                    const mediaSrc = resolveBackendUrl(post.mediaUrl);
                    return (
                      <button
                        type="button"
                        key={post.id}
                        className="profile-fb-photo-tile"
                        onClick={() =>
                          openPhotoViewer({
                            src: mediaSrc,
                            caption: post.content || `${displayName}'s photo`,
                            time: formatTimeAgo(post.createdAt),
                            post,
                            isAvatar: false,
                          })
                        }
                        title="View picture & details"
                      >
                        <img src={mediaSrc} alt={post.content || displayName} />
                      </button>
                    );
                  })}
                </div>
                {photoPosts.length === 0 && (
                  <p className="profile-modal-wall-empty" style={{ marginTop: '10px' }}>
                    No shared wall photos yet from {displayName}.
                  </p>
                )}
              </div>
            )}

            {activeTab === 'mutual' && (
              <div className="profile-modal-wall">
                <span className="profile-modal-section-title">
                  Mutual Friends with {displayName} ({mutualFriends.length})
                </span>
                {mutualLoading ? (
                  <p className="profile-modal-wall-empty">
                    <i className="fa-solid fa-spinner fa-spin"></i> Loading mutual friends...
                  </p>
                ) : mutualFriends.length === 0 ? (
                  <p className="profile-modal-wall-empty">
                    No mutual friends in common yet.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                    {mutualFriends.map((mf) => {
                      const mfName = mf.displayName || mf.username;
                      return (
                        <button
                          key={mf.id}
                          type="button"
                          onClick={() => setActiveProfileOverride(mf)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            padding: '10px 12px',
                            borderRadius: '12px',
                            border: '1px solid rgba(255,255,255,0.08)',
                            background: 'rgba(255,255,255,0.04)',
                            color: '#fff',
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                        >
                          <img
                            src={resolveAvatarUrl(mf.avatarUrl, mfName)}
                            alt={mfName}
                            style={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover' }}
                            onError={(e) => handleAvatarError(e, mfName)}
                          />
                          <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                              {mfName} {isBirthdayToday(mf) ? '🎂' : ''}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                              @{mf.username} • Tap to view wall &amp; activities
                            </div>
                          </div>
                          <i className="fa-solid fa-chevron-right" style={{ color: '#64748b' }} />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'about' && (
              <div className="profile-fb-about-section">
                <span className="profile-modal-section-title">Details about {displayName}</span>
                <div className="profile-fb-about-list">
                  <div className="profile-fb-about-row">
                    <i className="fa-solid fa-user"></i>
                    <div>
                      <strong>Full Name &amp; Handle</strong>
                      <span>{displayName} (@{username})</span>
                    </div>
                  </div>
                  <div className="profile-fb-about-row">
                    <i className="fa-solid fa-quote-left"></i>
                    <div>
                      <strong>Bio</strong>
                      <span>{bio}</span>
                    </div>
                  </div>
                  <div className="profile-fb-about-row">
                    <i className="fa-solid fa-globe"></i>
                    <div>
                      <strong>Preferred Language</strong>
                      <span>{languageInfo.flag} {languageInfo.name} ({languageInfo.nativeName})</span>
                    </div>
                  </div>
                  <div className="profile-fb-about-row">
                    <i className="fa-solid fa-signal"></i>
                    <div>
                      <strong>Activity Status</strong>
                      <span>{statusText}</span>
                    </div>
                  </div>
                  {birthdayDisplay && (
                    <div className="profile-fb-about-row">
                      <i className="fa-solid fa-cake-candles"></i>
                      <div>
                        <strong>Birthday</strong>
                        <span>{birthdayDisplay}{birthdayIsToday ? ' • Celebrating Today 🎂' : ''}</span>
                      </div>
                    </div>
                  )}
                  <div className="profile-fb-about-row">
                    <i className="fa-regular fa-calendar"></i>
                    <div>
                      <strong>Member Since</strong>
                      <span>{joinedText}</span>
                    </div>
                  </div>
                  {familyProfile?.roleLabel && (
                    <div className="profile-fb-about-row">
                      <i className={familyProfile.roleIcon || 'fa-solid fa-people-roof'}></i>
                      <div>
                        <strong>Relationship Note</strong>
                        <span>{familyProfile.roleLabel} {familyProfile.tone ? `• ${familyProfile.tone}` : ''}</span>
                      </div>
                    </div>
                  )}
                </div>

                {!isOwnProfile && (
                  <div className="profile-modal-block-wrap">
                    <button
                      type="button"
                      className={`profile-compact-block-btn ${isBlocked ? 'is-blocked' : ''}`}
                      onClick={handleToggleBlock}
                      disabled={blockLoading}
                      title={isBlocked ? 'Unblock user' : 'Block user'}
                    >
                      <i className={`fa-solid ${isBlocked ? 'fa-user-check' : 'fa-ban'}`}></i>
                      <span>{isBlocked ? 'Unblock User' : 'Block User'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
  );

  return (
    <>
      {typeof document !== 'undefined' ? createPortal(modalMarkup, document.body) : modalMarkup}

      {/* Facebook-style Interactive Photo + Friend Details Lightbox */}
      {photoViewer &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="profile-photo-lightbox-backdrop"
            onClick={() => setPhotoViewer(null)}
            role="dialog"
            aria-modal="true"
            aria-label={`${displayName} picture details`}
          >
            <div className="profile-photo-lightbox-card" onClick={(e) => e.stopPropagation()}>
              <div className="profile-photo-lightbox-stage">
                <button
                  type="button"
                  className="profile-photo-lb-close"
                  onClick={() => setPhotoViewer(null)}
                  aria-label="Close photo details"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
                <img
                  src={photoViewer.src}
                  alt={photoViewer.caption || displayName}
                  className={`profile-photo-lb-img ${photoZoomed ? 'zoomed' : ''}`}
                  onClick={() => setPhotoZoomed((z) => !z)}
                  title={photoZoomed ? 'Click to reset zoom' : 'Click to zoom in'}
                />
              </div>

              <aside className="profile-photo-lightbox-details">
                <div className="profile-photo-lb-author">
                  <img
                    src={resolvedAvatarSrc || resolveAvatarUrl(null, displayName || username)}
                    alt={displayName}
                    className="profile-photo-lb-avatar"
                    onError={(e) => handleAvatarError(e, displayName || username)}
                  />
                  <div>
                    <strong>{displayName}</strong>
                    <span>@{username} • {photoViewer.time || statusText}</span>
                  </div>
                </div>

                {photoViewer.caption && (
                  <p className="profile-photo-lb-caption">{photoViewer.caption}</p>
                )}

                <div className="profile-photo-lb-person-details">
                  <span className="profile-modal-section-title">Friend Details</span>
                  <div className="profile-photo-lb-meta-row">
                    <i className="fa-solid fa-circle-dot"></i>
                    <span>{statusText}</span>
                  </div>
                  <div className="profile-photo-lb-meta-row">
                    <i className="fa-solid fa-globe"></i>
                    <span>{languageInfo.flag} Speaks {languageInfo.name}</span>
                  </div>
                  <div className="profile-photo-lb-meta-row">
                    <i className="fa-regular fa-calendar"></i>
                    <span>{joinedText}</span>
                  </div>
                  {bio && (
                    <div className="profile-photo-lb-meta-row">
                      <i className="fa-solid fa-quote-left"></i>
                      <span>{bio}</span>
                    </div>
                  )}
                </div>

                <div className="profile-photo-lb-actions">
                  <button
                    type="button"
                    className="profile-fb-btn primary"
                    onClick={() =>
                      handleSharePostToWall(
                        photoViewer.post || { content: photoViewer.caption, mediaType: 'image' },
                        photoViewer.post?.mediaUrl || avatarUrl || null
                      )
                    }
                    disabled={sharingPostId === (photoViewer.post?.id ? String(photoViewer.post.id) : 'profile-photo')}
                  >
                    <i className="fa-solid fa-share"></i>
                    <span>
                      {sharedPostIds[photoViewer.post?.id ? String(photoViewer.post.id) : 'profile-photo']
                        ? 'Shared to Wall ✓'
                        : 'Share to My Wall'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="profile-fb-btn secondary"
                    onClick={() => {
                      setPhotoViewer(null);
                      handleSendMessage();
                    }}
                  >
                    <i className="fa-solid fa-comment-dots"></i>
                    <span>Message</span>
                  </button>
                </div>
              </aside>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

