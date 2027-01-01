import { useEffect, useMemo, useState, useCallback } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { searchUsers, getPresenceMap, blockUser } from "../api/userApi";
import { getMyConversations, startConversation, acceptChatRequest, declineChatRequest, deleteConversation, deleteConversationWithUser } from "../api/conversationApi";
import FriendCard from "../components/FriendCard";
import UserProfileModal from "../components/UserProfileModal";
import DiscoverPeopleStrip from "../components/DiscoverPeopleStrip";
import FriendContextMenu from "../components/FriendContextMenu";
import WhatsAppDeleteModal from "../components/WhatsAppDeleteModal";
import FamilyHubModal from "../components/FamilyHubModal";
import { isFriendDeleted, markFriendAsDeleted, unmarkFriendDeleted } from "../utils/deletedFriends";
import { getMessagePreview, parseMessageContent } from "../utils/messageContent";
import { resolveAvatarUrl, handleAvatarError } from "../utils/avatarUrl";
import { getUserActivitySummary, parseDateSafe, useRelativeTimeTick } from "../utils/timeAgo";
import { useLanguage } from '../contexts/LanguageContext';
import { useDispatch, useSelector } from 'react-redux';
import { setConversations as setConversationState } from '../store/slices/chatSlice';
import { setUserStatuses } from '../store/slices/presenceSlice';
import { useAuth } from '../hooks/useAuth';

export default function FriendsList() {
  useRelativeTimeTick(30000);
  const { user } = useAuth();
  const currentUserId = user?.userId || user?.id;
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [selectedProfileUser, setSelectedProfileUser] = useState(null);
  const [showFamilyHub, setShowFamilyHub] = useState(false);
  const [friendTab, setFriendTab] = useState('chats'); // 'chats', 'all', 'requests', 'sent'
  const [requestFeedback, setRequestFeedback] = useState({});
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const urlQuery = params.get('search');
    const urlTab = params.get('tab');
    if (urlQuery && urlQuery.trim()) {
      setSearch(urlQuery.trim());
      setSearchFocused(true);
    }
    if (urlTab && ['chats', 'all', 'discover', 'requests', 'sent'].includes(urlTab)) {
      setFriendTab(urlTab);
    }
  }, [location.search]);
  const liveConversations = useSelector((state) => state.chat.conversations);
  const onlineIds = useSelector((state) => state.presence?.onlineIds || []);
  const userStatuses = useSelector((state) => state.presence?.userStatuses || {});
  const { t } = useLanguage();

  const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, friend: null, conversationId: null });

  const handleContextMenu = (e, friend, conversationId) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      visible: true,
      x: e.clientX,
      y: e.clientY,
      friend,
      conversationId
    });
  };

  const [deleteModalTarget, setDeleteModalTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteFriend = (friend, e, conversationId) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setDeleteModalTarget({ friend, conversationId });
  };

  const handleConfirmDelete = async (friend, deleteMedia) => {
    const target = friend || deleteModalTarget?.friend;
    if (!target) return;
    setIsDeleting(true);

    const fId = target.id || target.userId || target._id;
    const cId = deleteModalTarget?.conversationId;

    // 1. Mark permanently deleted so they NEVER return on refresh
    markFriendAsDeleted(fId, target.username);

    // 2. Optimistically remove immediately from conversations & search results
    setConversations((prev) => prev.filter((c) => c.conversationId !== cId && c.otherUser?.id !== fId && c.otherUser?.userId !== fId));
    setSearchResults((prev) => prev.filter((u) => u.id !== fId && u.userId !== fId));

    try {
      const calls = [];
      if (cId) calls.push(deleteConversation(cId));
      if (fId) calls.push(deleteConversationWithUser(fId));
      await Promise.allSettled(calls);
    } catch (err) {
      console.warn('Backend delete completed:', err);
    } finally {
      setIsDeleting(false);
      setDeleteModalTarget(null);
    }
  };

  const handleBlockFriend = async (targetFriend) => {
    const fId = targetFriend?.id || targetFriend?.userId;
    if (!fId) return;
    try {
      await blockUser(fId);
      setConversations((prev) => prev.filter((c) => c.otherUser?.id !== fId && c.otherUser?.userId !== fId));
    } catch (err) {
      console.error('Failed to block friend:', err);
    }
  };

  const fetchConversations = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    try {
      const items = await getMyConversations();
      const filtered = Array.isArray(items)
        ? items.filter((c) => {
            if (!c?.otherUser || isFriendDeleted(c.otherUser)) return false;
            const otherId = c.otherUser.id || c.otherUser.userId;
            if (otherId && currentUserId && String(otherId) === String(currentUserId)) return false;
            if (c.otherUser.username && user?.username && c.otherUser.username.trim().toLowerCase() === user.username.trim().toLowerCase()) return false;
            return true;
          })
        : [];
      setConversations(filtered);
      dispatch(setConversationState(filtered));
    } catch (err) {
      console.warn('Failed to fetch conversations:', err);
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [currentUserId, dispatch, user?.username]);

  // Initial load on mount
  useEffect(() => {
    fetchConversations(true);

    getPresenceMap()
      .then((presence) => {
        if (presence && typeof presence === 'object') {
          dispatch(setUserStatuses(presence));
        }
      })
      .catch(() => {});
  }, [fetchConversations, dispatch]);

  // Real-time synchronization: listen for live friend requests and updates without page refresh
  useEffect(() => {
    const handleUpdated = (e) => {
      const items = e?.detail;
      if (Array.isArray(items)) {
        const filtered = items.filter((c) => {
          if (!c?.otherUser || isFriendDeleted(c.otherUser)) return false;
          const otherId = c.otherUser.id || c.otherUser.userId;
          if (otherId && currentUserId && String(otherId) === String(currentUserId)) return false;
          if (c.otherUser.username && user?.username && c.otherUser.username.trim().toLowerCase() === user.username.trim().toLowerCase()) return false;
          return true;
        });
        setConversations(filtered);
      } else {
        fetchConversations(false);
      }
    };

    window.addEventListener('giochat-conversations-updated', handleUpdated);

    // Background poll every 4 seconds to guarantee zero-refresh friend request reception
    const pollInterval = setInterval(() => {
      fetchConversations(false);
    }, 4000);

    return () => {
      window.removeEventListener('giochat-conversations-updated', handleUpdated);
      clearInterval(pollInterval);
    };
  }, [fetchConversations, currentUserId, user?.username]);

  const sortedConversations = useMemo(() => {
    return [...conversations]
      .filter((c) => {
        if (!c?.otherUser || isFriendDeleted(c.otherUser)) return false;
        const otherId = c.otherUser.id || c.otherUser.userId;
        if (otherId && currentUserId && String(otherId) === String(currentUserId)) return false;
        if (c.otherUser.username && user?.username && c.otherUser.username.trim().toLowerCase() === user.username.trim().toLowerCase()) return false;
        return true;
      })
      .sort((a, b) => {
        const timeA = new Date(liveConversations[a.conversationId]?.lastMessageAt ?? a.lastMessageTime ?? a.createdAt ?? 0).getTime();
        const timeB = new Date(liveConversations[b.conversationId]?.lastMessageAt ?? b.lastMessageTime ?? b.createdAt ?? 0).getTime();
        return timeB - timeA;
      });
  }, [conversations, liveConversations, currentUserId, user?.username]);

  const trimmedSearch = search.trim();

  useEffect(() => {
    if (trimmedSearch.length < 2) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    setSearchLoading(true);
    const timer = setTimeout(() => {
      Promise.all([searchUsers(trimmedSearch), getPresenceMap().catch(() => ({}))])
        .then(([results, presence]) => {
          if (!cancelled) {
            if (presence && typeof presence === 'object') {
              dispatch(setUserStatuses(presence));
            }
            const filtered = (results || []).filter((u) => {
              const uId = u.id || u.userId;
              if (uId && currentUserId && String(uId) === String(currentUserId)) return false;
              if (u.username && user?.username && u.username.trim().toLowerCase() === user.username.trim().toLowerCase()) return false;
              return true;
            });
            setSearchResults(filtered);
          }
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedSearch, dispatch, currentUserId, user?.username]);

  const incomingRequests = useMemo(() => {
    return sortedConversations.filter(
      (c) => c.status === 'PENDING' && c.initiatorId != null && String(c.initiatorId) !== String(currentUserId)
    );
  }, [sortedConversations, currentUserId]);

  const outgoingRequests = useMemo(() => {
    return sortedConversations.filter(
      (c) => c.status === 'PENDING' && c.initiatorId != null && String(c.initiatorId) === String(currentUserId)
    );
  }, [sortedConversations, currentUserId]);

  const mutualFriendsConversations = useMemo(() => {
    return sortedConversations.filter((c) => c.status === 'ACCEPTED');
  }, [sortedConversations]);

  const isRealChatMessage = useCallback((rawContent) => {
    if (!rawContent || !String(rawContent).trim()) return false;
    return parseMessageContent(String(rawContent)).type !== 'call';
  }, []);

  // Only friends we have already chatted with before (has previous real message, excluding call logs)
  const chattedFriendsConversations = useMemo(() => {
    return mutualFriendsConversations.filter((c) => {
      const live = liveConversations[c.conversationId];
      const msg = live?.lastMessage ?? c.lastMessage;
      const hasRealLocalMessages =
        Array.isArray(live?.messages) && live.messages.some((m) => isRealChatMessage(m?.content));
      return hasRealLocalMessages || isRealChatMessage(msg);
    });
  }, [mutualFriendsConversations, liveConversations, isRealChatMessage]);

  // Messenger-style Active Friends horizontal rail (online friends first)
  const messengerRailFriends = useMemo(() => {
    return [...mutualFriendsConversations]
      .map((conv) => {
        const friend = conv.otherUser || {};
        const friendId = friend.id || friend.userId;
        const presenceObj = userStatuses[String(friendId)] || {};
        const isOnline = presenceObj.online ?? onlineIds.some((id) => String(id) === String(friendId));
        const lastSeen = presenceObj.lastSeen || friend.lastSeen;
        const activity = getUserActivitySummary(isOnline, lastSeen, presenceObj.status || friend.customStatus);
        let compactAgo = null;
        if (!isOnline && lastSeen) {
          const parsed = parseDateSafe(lastSeen);
          if (parsed && !Number.isNaN(parsed.getTime())) {
            const diffMin = Math.max(1, Math.floor((Date.now() - parsed.getTime()) / 60000));
            if (diffMin < 60) compactAgo = `${diffMin}m`;
            else if (diffMin < 1440) compactAgo = `${Math.floor(diffMin / 60)}h`;
            else compactAgo = `${Math.floor(diffMin / 1440)}d`;
          }
        }
        return { conv, friend, friendId, isOnline, activity, compactAgo };
      })
      .sort((a, b) => Number(b.isOnline) - Number(a.isOnline));
  }, [mutualFriendsConversations, userStatuses, onlineIds]);

  const onlineFriendsCount = useMemo(
    () => messengerRailFriends.filter((item) => item.isOnline).length,
    [messengerRailFriends]
  );

  const handleQuickAccept = async (e, convId) => {
    e.stopPropagation();
    try {
      await acceptChatRequest(convId);
      setConversations((prev) =>
        prev.map((c) => (c.conversationId === convId ? { ...c, status: 'ACCEPTED' } : c))
      );
      setRequestFeedback((prev) => ({ ...prev, [convId]: 'accepted' }));
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
    } catch (err) {
      console.error('Failed to accept request:', err);
    }
  };

  const handleQuickDecline = async (e, convId) => {
    e.stopPropagation();
    try {
      await declineChatRequest(convId);
      setConversations((prev) =>
        prev.map((c) => (c.conversationId === convId ? { ...c, status: 'DECLINED' } : c))
      );
      setRequestFeedback((prev) => ({ ...prev, [convId]: 'declined' }));
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
    } catch (err) {
      console.error('Failed to decline request:', err);
    }
  };

  const handleCancelOutgoing = async (e, convId) => {
    e.stopPropagation();
    try {
      await deleteConversation(convId);
      setConversations((prev) => prev.filter((c) => c.conversationId !== convId));
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
    } catch (err) {
      console.error('Failed to cancel request:', err);
    }
  };

  const openChat = async (friend) => {
    unmarkFriendDeleted(friend.id || friend.userId, friend.username);
    try {
      const { conversationId } = await startConversation(friend.id);
      navigate(`/chat/${conversationId}`, { state: { friend } });
    } catch (e) {
      console.error(e);
    }
  };

  const handleSelectFromSearch = (friend) => {
    unmarkFriendDeleted(friend.id || friend.userId, friend.username);
    setSearch("");
    setSearchFocused(false);
    setSelectedProfileUser(friend);
  };

  const showSearchPopup = searchFocused && trimmedSearch.length >= 2;

  const handleStartCall = async (friend, type, existingConversationId = null) => {
    unmarkFriendDeleted(friend.id || friend.userId, friend.username);
    if (existingConversationId) {
      navigate(`/chat/${existingConversationId}`, {
        state: { friend, startCallType: type, startCallOnMount: type }
      });
      return;
    }
    try {
      const { conversationId } = await startConversation(friend.id || friend.userId);
      navigate(`/chat/${conversationId}`, {
        state: { friend, startCallType: type, startCallOnMount: type }
      });
    } catch (e) {
      console.error(e);
    }
  };

  if (loading) return <div className="page-loading">{t('loadingFriends')}</div>;

  return (
    <div className="friends-page-layout">
      <aside className="chat-sidebar friends-sidebar messenger-shell">
        <div className="messenger-sidebar-header">
          <h2>
            {friendTab === 'chats' ? t('chats') : t('friends')}{' '}
            {friendTab !== 'chats' && (
              <span className="friends-count">
                ({t('friendsCount', { count: mutualFriendsConversations.length })})
              </span>
            )}
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="family-hub-launch-pill"
              onClick={() => setShowFamilyHub(true)}
              title="Open Family Connection Hub (Groups, One-Touch Calls, Birthdays & Announcements)"
            >
              <i className="fa-solid fa-people-roof" />
              <span>Family</span>
            </button>
            {mutualFriendsConversations.length > 0 && (
              <span className="messenger-online-pill" title="Friends currently active">
                <span className="messenger-online-pill-dot" />
                <span>{onlineFriendsCount > 0 ? `${onlineFriendsCount} active` : `${mutualFriendsConversations.length} friends`}</span>
              </span>
            )}
          </div>
        </div>

        <div className="friends-search">
          <div className="search-bar">
            <input
              type="text"
              placeholder={`${t('search')} (name, @username, or email)`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
            />
            {search && (
              <button
                className="search-clear"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setSearch("")}
                aria-label={t('clearSearch')}
              >
                ×
              </button>
            )}
          </div>

          {searchFocused && trimmedSearch.length < 2 && (
            <div className="search-popup">
              <DiscoverPeopleStrip
                currentUser={user}
                variant="compact-list"
                onSelectProfile={(person) => {
                  setSearchFocused(false);
                  setSelectedProfileUser(person);
                }}
              />
            </div>
          )}

          {showSearchPopup && (
            <div className="search-popup">
              {searchLoading && (
                <div className="search-popup-empty">{t('searching')}</div>
              )}
              {!searchLoading && searchResults.length === 0 && (
                <div className="search-popup-empty">{t('noFriendsFound')}</div>
              )}
              {!searchLoading &&
                searchResults.map((friend, index) => (
                  <div
                    key={friend.id}
                    className="search-popup-item"
                    style={{ animationDelay: `${index * 30}ms` }}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectFromSearch(friend)}
                  >
                    <FriendCard
                      friend={friend}
                      onAvatarClick={(f) => handleSelectFromSearch(f)}
                      onContextMenu={(e, f) => handleContextMenu(e, f)}
                      onDelete={(f, e) => handleDeleteFriend(f, e)}
                    />
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* Navigation Tabs: Chats (chatted before) / All Friends / Requests / Sent */}
        <div className="fb-requests-nav-tabs">
          <button
            type="button"
            className={`fb-req-tab-btn ${friendTab === 'chats' ? 'active' : ''}`}
            onClick={() => setFriendTab('chats')}
          >
            <i className="fa-solid fa-comments" />
            <span>{t('chats')}</span>
          </button>
          <button
            type="button"
            className={`fb-req-tab-btn ${friendTab === 'all' ? 'active' : ''}`}
            onClick={() => setFriendTab('all')}
          >
            <i className="fa-solid fa-user-group" />
            <span>{t('friends')} ({mutualFriendsConversations.length})</span>
          </button>
          <button
            type="button"
            className={`fb-req-tab-btn ${friendTab === 'discover' ? 'active' : ''}`}
            onClick={() => setFriendTab('discover')}
          >
            <i className="fa-solid fa-compass" />
            <span>Discover</span>
          </button>
          <button
            type="button"
            className={`fb-req-tab-btn ${friendTab === 'requests' ? 'active' : ''}`}
            onClick={() => setFriendTab('requests')}
          >
            <i className="fa-solid fa-user-plus" />
            <span>Requests</span>
            {incomingRequests.length > 0 && (
              <span className="fb-badge-alert">{incomingRequests.length}</span>
            )}
          </button>
          <button
            type="button"
            className={`fb-req-tab-btn ${friendTab === 'sent' ? 'active' : ''}`}
            onClick={() => setFriendTab('sent')}
          >
            <i className="fa-solid fa-paper-plane" />
            <span>Sent ({outgoingRequests.length})</span>
          </button>
        </div>

        {friendTab !== 'discover' && (
          <DiscoverPeopleStrip
            currentUser={user}
            variant="sidebar"
            onSelectProfile={(person) => setSelectedProfileUser(person)}
          />
        )}

        {/* Facebook Messenger Horizontal Friends / Active Strip */}
        {(friendTab === 'chats' || friendTab === 'all') && messengerRailFriends.length > 0 && (
          <div className="messenger-active-rail-wrap">
            <div className="messenger-active-rail" aria-label="Friends status">
              {messengerRailFriends.map(({ conv, friend, isOnline, activity, compactAgo }) => {
                const name = friend.displayName || friend.username || 'Friend';
                const shortName = name.split(' ')[0];
                const avatarSrc = resolveAvatarUrl(friend.avatarUrl, name);
                return (
                  <button
                    key={`rail-${conv.conversationId}`}
                    type="button"
                    className="messenger-active-bubble"
                    title={friendTab === 'chats' ? `Check ${name} (${activity.statusText})` : `Message ${name} (${activity.statusText})`}
                    onClick={() => {
                      if (friendTab === 'chats') {
                        setSelectedProfileUser(friend);
                      } else {
                        navigate(`/chat/${conv.conversationId}`, { state: { friend } });
                      }
                    }}
                  >
                    <div className={`messenger-active-avatar-box ${isOnline ? 'online' : ''}`}>
                      <img
                        src={avatarSrc}
                        alt={name}
                        className="messenger-active-avatar"
                        onError={(e) => handleAvatarError(e, name)}
                      />
                      {isOnline ? (
                        <span className="messenger-active-dot" />
                      ) : compactAgo ? (
                        <span className="messenger-active-ago-pill">{compactAgo}</span>
                      ) : null}
                    </div>
                    <span className="messenger-active-name">{shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 1. Requests Tab View */}
        {friendTab === 'requests' && (
          <div className="fb-requests-stream">
            {incomingRequests.length === 0 ? (
              <div className="no-chats-box">
                <i className="fa-solid fa-user-check no-chats-icon" style={{ color: '#1877f2' }} />
                <h3 className="no-chats-title">No Pending Requests</h3>
                <p className="no-chats-desc">When someone sends you a friend request on GioStex, it will appear here.</p>
              </div>
            ) : (
              incomingRequests.map((req) => {
                const reqDisplayName = req.otherUser?.displayName || req.otherUser?.username || 'User';
                const statusFeedback = requestFeedback[req.conversationId];
                return (
                  <div key={req.conversationId} className="fb-request-card">
                    <div
                      className="fb-request-avatar-wrap"
                      onClick={() => setSelectedProfileUser(req.otherUser)}
                      title="View Profile"
                    >
                      <img
                        src={resolveAvatarUrl(req.otherUser?.avatarUrl, reqDisplayName)}
                        alt={reqDisplayName}
                        className="fb-request-avatar"
                        onError={(e) => handleAvatarError(e, reqDisplayName)}
                      />
                    </div>
                    <div className="fb-request-body">
                      <div className="fb-request-name-row">
                        <strong
                          className="fb-request-name"
                          onClick={() => setSelectedProfileUser(req.otherUser)}
                        >
                          {reqDisplayName}
                        </strong>
                        <span className="fb-request-handle">@{req.otherUser?.username}</span>
                      </div>
                      <span className="fb-request-meta-text">
                        <i className="fa-solid fa-user-clock" /> Sent you a friend request
                      </span>

                      {statusFeedback === 'accepted' ? (
                        <div className="fb-request-status-banner">
                          <span className="fb-status-msg-accepted">
                            <i className="fa-solid fa-circle-check" /> Request Confirmed!
                          </span>
                          <button
                            type="button"
                            className="fb-btn-jump-chat"
                            onClick={() =>
                              navigate(`/chat/${req.conversationId}`, {
                                state: { friend: req.otherUser },
                              })
                            }
                          >
                            <i className="fa-solid fa-message" /> Message
                          </button>
                        </div>
                      ) : statusFeedback === 'declined' ? (
                        <div className="fb-request-status-banner">
                          <span className="fb-status-msg-deleted">Request removed</span>
                        </div>
                      ) : (
                        <div className="fb-request-actions-row">
                          <button
                            type="button"
                            className="fb-btn-confirm"
                            onClick={(e) => handleQuickAccept(e, req.conversationId)}
                          >
                            <i className="fa-solid fa-check" /> Confirm
                          </button>
                          <button
                            type="button"
                            className="fb-btn-delete"
                            onClick={(e) => handleQuickDecline(e, req.conversationId)}
                          >
                            <i className="fa-solid fa-xmark" /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* 2. Sent Tab View */}
        {friendTab === 'sent' && (
          <div className="fb-requests-stream">
            {outgoingRequests.length === 0 ? (
              <div className="no-chats-box">
                <i className="fa-solid fa-paper-plane no-chats-icon" />
                <h3 className="no-chats-title">No Sent Requests</h3>
                <p className="no-chats-desc">Use search above to find users and connect with friends.</p>
              </div>
            ) : (
              outgoingRequests.map((req) => (
                <div key={req.conversationId} className="fb-request-card">
                  <div
                    className="fb-request-avatar-wrap"
                    onClick={() => setSelectedProfileUser(req.otherUser)}
                  >
                    <img
                      src={resolveAvatarUrl(req.otherUser?.avatarUrl, req.otherUser?.displayName || req.otherUser?.username)}
                      alt={req.otherUser?.username}
                      className="fb-request-avatar"
                      onError={(e) => handleAvatarError(e, req.otherUser?.displayName || req.otherUser?.username)}
                    />
                  </div>
                  <div className="fb-request-body">
                    <div className="fb-request-name-row">
                      <strong className="fb-request-name">{req.otherUser?.displayName || req.otherUser?.username}</strong>
                      <span className="fb-request-handle">@{req.otherUser?.username}</span>
                    </div>
                    <span className="fb-request-meta-text" style={{ color: '#f59e0b' }}>
                      <i className="fa-solid fa-clock" /> Waiting for response
                    </span>
                    <div className="fb-request-actions-row">
                      <button
                        type="button"
                        className="fb-btn-cancel-req"
                        onClick={(e) => handleCancelOutgoing(e, req.conversationId)}
                      >
                        Cancel Request
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* 3. Chats Tab View (ONLY friends we already chatted before -> direct message on tap) */}
        {friendTab === 'chats' && (
          <>
            {chattedFriendsConversations.length === 0 ? (
              <div className="no-chats-box">
                <i className="fa-solid fa-comments no-chats-icon" />
                <h3 className="no-chats-title">No Recent Chats Yet</h3>
                <p className="no-chats-desc">
                  Friends you have chatted with before appear here. Tap Friends to message any of your {mutualFriendsConversations.length} friends.
                </p>
                {mutualFriendsConversations.length > 0 && (
                  <button
                    type="button"
                    className="fb-friend-dir-btn primary"
                    style={{ marginTop: '10px', padding: '0 16px' }}
                    onClick={() => setFriendTab('all')}
                  >
                    See All Friends ({mutualFriendsConversations.length})
                  </button>
                )}
              </div>
            ) : (
              <div className="friends-list">
                {chattedFriendsConversations.map((conv) => (
                  <FriendCard
                    key={conv.conversationId}
                    friend={conv.otherUser}
                    conversationId={conv.conversationId}
                    lastMessage={getMessagePreview(liveConversations[conv.conversationId]?.lastMessage ?? conv.lastMessage)}
                    lastMessageAt={liveConversations[conv.conversationId]?.lastMessageAt ?? conv.lastMessageTime}
                    status={conv.status}
                    initiatorId={conv.initiatorId}
                    currentUserId={currentUserId}
                    onAvatarClick={(friend) => setSelectedProfileUser(friend)}
                    onProfileClick={(friend) => setSelectedProfileUser(friend)}
                    onContextMenu={(e, friend, cId) => handleContextMenu(e, friend, cId)}
                    onDelete={(friend, e, cId) => handleDeleteFriend(friend, e, cId)}
                    onClick={() =>
                      navigate(`/chat/${conv.conversationId}`, {
                        state: { friend: conv.otherUser },
                      })
                    }
                  />
                ))}
              </div>
            )}
          </>
        )}

        {/* 4. All Friends Tab View (Shows ALL mutual friends cleanly on mobile & desktop) */}
        {friendTab === 'all' && (
          <>
            {mutualFriendsConversations.length === 0 && (
              <div className="no-chats-box">
                <i className="fa-solid fa-user-group no-chats-icon" />
                <h3 className="no-chats-title">No Mutual Friends Yet</h3>
                <p className="no-chats-desc">Only accepted mutual friends appear here. Use search above to find usernames and connect.</p>
              </div>
            )}

            <div className="friends-list">
              {mutualFriendsConversations.map((conv) => (
                <FriendCard
                  key={conv.conversationId}
                  friend={conv.otherUser}
                  conversationId={conv.conversationId}
                  lastMessage={getMessagePreview(liveConversations[conv.conversationId]?.lastMessage ?? conv.lastMessage)}
                  lastMessageAt={liveConversations[conv.conversationId]?.lastMessageAt ?? conv.lastMessageTime}
                  status={conv.status}
                  initiatorId={conv.initiatorId}
                  currentUserId={currentUserId}
                  onAvatarClick={(friend) => setSelectedProfileUser(friend)}
                  onContextMenu={(e, friend, cId) => handleContextMenu(e, friend, cId)}
                  onDelete={(friend, e, cId) => handleDeleteFriend(friend, e, cId)}
                  onVoiceCallClick={(friend, e, cId) => handleStartCall(friend, 'voice', cId)}
                  onVideoCallClick={(friend, e, cId) => handleStartCall(friend, 'video', cId)}
                  onMessageClick={() =>
                    navigate(`/chat/${conv.conversationId}`, {
                      state: { friend: conv.otherUser },
                    })
                  }
                  onClick={() => setSelectedProfileUser(conv.otherUser)}
                />
              ))}
            </div>
          </>
        )}
        {/* 5. Open Discover Tab View (Browse newly registered & open members on mobile & desktop) */}
        {friendTab === 'discover' && (
          <div style={{ padding: '10px 12px' }}>
            <DiscoverPeopleStrip
              currentUser={user}
              variant="grid"
              onSelectProfile={(person) => setSelectedProfileUser(person)}
            />
          </div>
        )}
      </aside>

      <section className="friends-placeholder friends-fb-hub">
        {friendTab === 'discover' || mutualFriendsConversations.length === 0 ? (
          <div className="fb-friends-directory">
            <DiscoverPeopleStrip
              currentUser={user}
              variant="grid"
              onSelectProfile={(person) => setSelectedProfileUser(person)}
            />
          </div>
        ) : (
          <div className="fb-friends-directory">
            <div className="fb-friends-directory-header">
              <div>
                <h2>
                  <i className="fa-solid fa-user-group"></i> Your Friends
                </h2>
                <p>Click any friend or photo to view their profile, news, and share updates to your wall.</p>
              </div>
              <span className="fb-friends-total-pill">
                {mutualFriendsConversations.length} {mutualFriendsConversations.length === 1 ? 'Friend' : 'Friends'}
              </span>
            </div>

            <div className="fb-friends-cards-grid">
              {mutualFriendsConversations.map((conv) => {
                const friend = conv.otherUser || {};
                const friendId = friend.id || friend.userId;
                const displayName = friend.displayName || friend.username || 'Friend';
                const avatarSrc = resolveAvatarUrl(friend.avatarUrl, displayName);
                const isOnline = onlineIds.some((id) => String(id) === String(friendId));
                const presenceObj = userStatuses[String(friendId)] || {};
                const friendLastSeen = presenceObj.lastSeen || friend.lastSeen;
                const activity = getUserActivitySummary(isOnline, friendLastSeen, presenceObj.status || friend.customStatus);
                return (
                  <article key={conv.conversationId} className="fb-friend-dir-card">
                    <button
                      type="button"
                      className="fb-friend-dir-photo-btn"
                      onClick={() => setSelectedProfileUser(friend)}
                      title={`View ${displayName}'s profile, photos & news`}
                    >
                      <img
                        src={avatarSrc}
                        alt={displayName}
                        className="fb-friend-dir-photo"
                        onError={(e) => handleAvatarError(e, displayName)}
                      />
                      <span
                        className={`fb-friend-dir-status ${isOnline ? 'online' : 'offline'}`}
                        title={activity.statusText}
                      >
                        {isOnline ? '🟢 Online' : activity.label}
                      </span>
                    </button>

                    <div className="fb-friend-dir-body">
                      <button
                        type="button"
                        className="fb-friend-dir-name-btn"
                        onClick={() => setSelectedProfileUser(friend)}
                      >
                        <strong>{displayName}</strong>
                        <span>@{friend.username}</span>
                      </button>

                      <div className="fb-friend-dir-actions">
                        <button
                          type="button"
                          className="fb-friend-dir-btn primary"
                          onClick={() => setSelectedProfileUser(friend)}
                        >
                          <i className="fa-regular fa-newspaper"></i>
                          <span>View Profile</span>
                        </button>
                        <button
                          type="button"
                          className="fb-friend-dir-btn secondary"
                          onClick={() =>
                            navigate(`/chat/${conv.conversationId}`, {
                              state: { friend },
                            })
                          }
                        >
                          <i className="fa-solid fa-comment-dots"></i>
                          <span>Message</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {selectedProfileUser && (
        <UserProfileModal
          user={selectedProfileUser}
          userId={selectedProfileUser.id || selectedProfileUser.userId}
          onClose={() => setSelectedProfileUser(null)}
          onStartCall={(friend, type) => handleStartCall(friend, type)}
        />
      )}

      {contextMenu.visible && (
        <FriendContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          friend={contextMenu.friend}
          conversationId={contextMenu.conversationId}
          onClose={() => setContextMenu({ visible: false, x: 0, y: 0, friend: null, conversationId: null })}
          onDelete={(friend, cId) => handleDeleteFriend(friend, null, cId)}
          onOpenChat={(friend, cId) => {
            if (cId) {
              navigate(`/chat/${cId}`, { state: { friend } });
            } else {
              startConversation(friend.id).then((c) => {
                navigate(`/chat/${c.conversationId}`, { state: { friend } });
              }).catch(() => {});
            }
          }}
          onViewProfile={(friend) => setSelectedProfileUser(friend)}
          onBlock={(friend) => handleBlockFriend(friend)}
        />
      )}

      {/* WhatsApp-Style Delete Modal */}
      <WhatsAppDeleteModal
        isOpen={Boolean(deleteModalTarget)}
        friend={deleteModalTarget?.friend}
        isDeleting={isDeleting}
        onClose={() => !isDeleting && setDeleteModalTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      <FamilyHubModal
        isOpen={showFamilyHub}
        onClose={() => setShowFamilyHub(false)}
        conversations={conversations}
        onStartCall={(friend, type, cId) => handleStartCall(friend, type, cId)}
        onOpenChat={(friend, cId) => {
          if (cId) {
            navigate(`/chat/${cId}`, { state: { friend } });
          } else {
            openChat(friend);
          }
        }}
      />
    </div>
  );
}