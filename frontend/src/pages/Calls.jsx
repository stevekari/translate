import { useEffect, useState, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { getCalls, getMyConversations, getMessages, startConversation } from '../api/conversationApi';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';
import { useLanguage } from '../contexts/LanguageContext';
import { setUserStatuses } from '../store/slices/presenceSlice';
import { getPresenceMap } from '../api/userApi';
import { runWebRtcRelayDiagnostic } from '../hooks/useWebRTCCall';
import '../styles/calls.css';

export default function Calls({ currentUserId }) {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { t } = useLanguage();

  const [calls, setCalls] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all'); // 'all' | 'missed' | 'received' | 'outgoing'
  const [search, setSearch] = useState('');
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagReport, setDiagReport] = useState(null);

  const onlineIds = useSelector((state) => state.presence?.onlineIds || []);
  const userStatuses = useSelector((state) => state.presence?.userStatuses || {});

  const getFriendPresence = useCallback(
    (friend) => {
      const friendId = friend?.id || friend?.userId;
      if (!friendId) return { isOnline: false, isBusy: false, statusClass: 'offline' };
      const presenceObj = userStatuses[String(friendId)];
      const isPresent = onlineIds.some((id) => String(id) === String(friendId));
      const isOnline =
        typeof presenceObj === 'object' && presenceObj !== null
          ? (presenceObj.online ?? isPresent)
          : typeof presenceObj === 'string'
          ? presenceObj !== 'offline'
          : isPresent;
      const rawStatus =
        typeof presenceObj === 'object' && presenceObj !== null
          ? presenceObj.status
          : typeof presenceObj === 'string'
          ? presenceObj
          : isOnline
          ? 'online'
          : 'offline';
      const isBusy = rawStatus === 'busy';
      const statusClass = isBusy ? 'busy' : isOnline ? 'online' : 'offline';
      return { isOnline, isBusy, statusClass };
    },
    [onlineIds, userStatuses]
  );

  const handleRunCallDiagnostic = async () => {
    if (diagReport && !diagRunning) {
      setDiagReport(null);
      return;
    }
    setDiagRunning(true);
    try {
      const report = await runWebRtcRelayDiagnostic();
      setDiagReport(report);
    } finally {
      setDiagRunning(false);
    }
  };

  const fetchCallsData = useCallback(async () => {
    setLoading(true);
    try {
      const conversations = await getMyConversations().catch(() => []);
      const safeConvs = Array.isArray(conversations) ? conversations : [];
      const acceptedFriends = safeConvs
        .filter((c) => (c.status || 'ACCEPTED') === 'ACCEPTED' && c.otherUser)
        .map((c) => ({
          conversationId: c.conversationId,
          friend: c.otherUser,
        }));
      setContacts(acceptedFriends);

      let callList = [];
      try {
        const apiCalls = await getCalls();
        if (Array.isArray(apiCalls)) {
          callList = apiCalls;
        }
      } catch {
        const aggregatedCalls = [];
        for (const conv of safeConvs) {
          try {
            const msgs = await getMessages(conv.conversationId);
            for (const msg of msgs) {
              if (msg.content && msg.content.includes('"type":"call"')) {
                try {
                  const parsed = JSON.parse(msg.content);
                  if (parsed.type === 'call') {
                    const isCaller = String(parsed.callerId || msg.senderId) === String(currentUserId);
                    let direction = 'missed';
                    if (isCaller) {
                      direction = 'outgoing';
                    } else if (parsed.status === 'completed') {
                      direction = 'received';
                    }
                    aggregatedCalls.push({
                      id: msg.id || `${conv.conversationId}-${msg.timestamp}`,
                      conversationId: conv.conversationId,
                      otherUser: conv.otherUser,
                      senderId: msg.senderId,
                      callerId: parsed.callerId || msg.senderId,
                      mediaType: parsed.mediaType || 'voice',
                      status: parsed.status || 'missed',
                      timestamp: msg.timestamp,
                      direction,
                    });
                  }
                } catch {}
              }
            }
          } catch {}
        }
        callList = aggregatedCalls;
      }

      callList.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
      setCalls(callList);
    } catch (err) {
      console.error('Error fetching calls:', err);
    } finally {
      setLoading(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    fetchCallsData();
    getPresenceMap()
      .then((presence) => {
        if (presence && typeof presence === 'object') {
          dispatch(setUserStatuses(presence));
        }
      })
      .catch(() => {});
  }, [fetchCallsData, dispatch]);

  const handleStartCall = async (friend, callType = 'voice', existingConversationId = null) => {
    const friendId = friend?.id || friend?.userId;
    if (!friendId && !existingConversationId) return;

    if (existingConversationId) {
      navigate(`/chat/${existingConversationId}`, {
        state: { friend, startCallType: callType },
      });
      return;
    }

    try {
      const res = await startConversation(friendId);
      navigate(`/chat/${res.conversationId}`, {
        state: { friend, startCallType: callType },
      });
    } catch (err) {
      console.error('Failed to initiate call conversation:', err);
    }
  };

  const sortedContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...contacts]
      .filter(({ friend }) => {
        if (!q) return true;
        return (
          friend?.username?.toLowerCase().includes(q) ||
          friend?.displayName?.toLowerCase().includes(q) ||
          friend?.email?.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aOnline = getFriendPresence(a.friend).isOnline ? 1 : 0;
        const bOnline = getFriendPresence(b.friend).isOnline ? 1 : 0;
        return bOnline - aOnline;
      });
  }, [contacts, search, getFriendPresence]);

  const missedCallsCount = useMemo(
    () => calls.filter((c) => c.direction === 'missed').length,
    [calls]
  );

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return calls.filter((c) => {
      const matchesFilter =
        filter === 'all' ||
        (filter === 'missed' && c.direction === 'missed') ||
        (filter === 'received' && c.direction === 'received') ||
        (filter === 'outgoing' && c.direction === 'outgoing');

      const matchesSearch =
        !q ||
        c.otherUser?.username?.toLowerCase().includes(q) ||
        c.otherUser?.displayName?.toLowerCase().includes(q) ||
        c.otherUser?.email?.toLowerCase().includes(q);

      return matchesFilter && matchesSearch;
    });
  }, [calls, filter, search]);

  const formatCallTime = (timestamp) => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();

    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (isToday) return timeStr;

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) {
      return `Yesterday, ${timeStr}`;
    }

    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
  };

  return (
    <div className="calls-page-container">
      <div className="calls-card">
        {/* Header */}
        <div className="calls-header">
          <div className="calls-header-top">
            <div className="calls-title-group">
              <div className="calls-title-icon">
                <i className="fa-solid fa-phone-volume" />
              </div>
              <div>
                <h2 className="calls-title">{t('calls') || 'Calls'}</h2>
                <span className="calls-subtitle">HD Voice &amp; Video across any network</span>
              </div>
            </div>

            <button
              type="button"
              className={`calls-network-pill ${diagReport ? 'is-active' : ''}`}
              onClick={handleRunCallDiagnostic}
              disabled={diagRunning}
              title="Check voice & video call readiness"
            >
              <i
                className={`fa-solid ${
                  diagRunning
                    ? 'fa-circle-notch fa-spin'
                    : diagReport
                    ? 'fa-circle-check'
                    : 'fa-signal'
                }`}
              />
              <span>{diagRunning ? 'Checking...' : diagReport ? 'Hide Check' : 'Signal Check'}</span>
            </button>
          </div>

          {diagReport && (
            <div
              className={`calls-diag-result ${
                diagReport.isSecureContext && diagReport.micPermissionOk ? 'ok' : 'warn'
              }`}
            >
              <div className="calls-diag-badges">
                <span>
                  <i
                    className={`fa-solid ${
                      diagReport.isSecureContext ? 'fa-lock' : 'fa-triangle-exclamation'
                    }`}
                  />{' '}
                  {diagReport.isSecureContext ? 'Secure Call Ready' : 'HTTPS Needed'}
                </span>
                <span>
                  <i
                    className={`fa-solid ${
                      diagReport.micPermissionOk ? 'fa-microphone' : 'fa-microphone-slash'
                    }`}
                  />{' '}
                  {diagReport.micPermissionOk ? 'Mic Ready' : 'Allow Mic Access'}
                </span>
                <span>
                  <i className="fa-solid fa-globe" />{' '}
                  {diagReport.relayCandidates > 0 ? 'Global Relay Active' : 'Direct / Cloud Call Ready'}
                </span>
              </div>
            </div>
          )}

          {/* Search */}
          <div className="calls-search-wrap">
            <i className="fa-solid fa-magnifying-glass calls-search-icon" />
            <input
              type="text"
              placeholder={`${t('search') || 'Search'} contacts or calls...`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="calls-search-input"
            />
            {search && (
              <button
                type="button"
                className="calls-search-clear"
                onClick={() => setSearch('')}
                aria-label={t('clearSearch') || 'Clear search'}
              >
                <i className="fa-solid fa-xmark" />
              </button>
            )}
          </div>

          {/* Segmented Filter Tabs */}
          <div className="calls-filter-tabs" role="tablist" aria-label="Filter calls">
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              className={`calls-filter-tab ${filter === 'all' ? 'active' : ''}`}
              onClick={() => setFilter('all')}
            >
              <span>{t('allCalls') || 'All'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'missed'}
              className={`calls-filter-tab ${filter === 'missed' ? 'active' : ''}`}
              onClick={() => setFilter('missed')}
            >
              <span>{t('missedCalls') || 'Missed'}</span>
              {missedCallsCount > 0 && (
                <span className="calls-filter-badge">{missedCallsCount}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'received'}
              className={`calls-filter-tab ${filter === 'received' ? 'active' : ''}`}
              onClick={() => setFilter('received')}
            >
              <span>{t('received') || 'Received'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'outgoing'}
              className={`calls-filter-tab ${filter === 'outgoing' ? 'active' : ''}`}
              onClick={() => setFilter('outgoing')}
            >
              <span>{t('outgoing') || 'Outgoing'}</span>
            </button>
          </div>
        </div>

        {/* Quick-Call Friends Horizontal Strip */}
        {!loading && sortedContacts.length > 0 && (
          <div className="calls-quick-rail-section">
            <div className="calls-section-caption">
              <span>Start a Call</span>
              <small>{sortedContacts.length} contacts</small>
            </div>
            <div className="calls-quick-rail">
              {sortedContacts.slice(0, 14).map(({ conversationId, friend }) => {
                const name = friend?.displayName || friend?.username || 'Friend';
                const firstName = name.split(' ')[0];
                const { statusClass } = getFriendPresence(friend);
                const avatarSrc = resolveAvatarUrl(friend?.avatarUrl, name);
                return (
                  <button
                    key={`quick-${conversationId}`}
                    type="button"
                    className="calls-quick-person"
                    onClick={() => handleStartCall(friend, 'voice', conversationId)}
                    title={`Call ${name}`}
                  >
                    <div className="calls-quick-avatar-wrap">
                      <img
                        src={avatarSrc}
                        alt={name}
                        className="calls-quick-avatar"
                        onError={(e) => handleAvatarError(e, name)}
                      />
                      <span className={`online-dot ${statusClass}`} />
                      <span className="calls-quick-phone-mini">
                        <i className="fa-solid fa-phone" />
                      </span>
                    </div>
                    <span className="calls-quick-name">{firstName}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Call List Content */}
        <div className="calls-list-content">
          {loading && (
            <div className="calls-loading-state">
              <i className="fa-solid fa-circle-notch fa-spin" />
              <span>{t('loadingFriends') || 'Loading calls...'}</span>
            </div>
          )}

          {!loading && filteredCalls.length > 0 && (
            <>
              <div className="calls-section-caption calls-history-caption">
                <span>Recent Calls</span>
                <small>{filteredCalls.length}</small>
              </div>
              <div className="calls-items-list">
                {filteredCalls.map((callItem) => {
                  const friend = callItem.otherUser;
                  const friendName = friend?.displayName || friend?.username || 'User';
                  const { statusClass } = getFriendPresence(friend);

                  const isMissed = callItem.direction === 'missed';
                  const isOutgoing = callItem.direction === 'outgoing';
                  const defaultCallType = callItem.mediaType || 'voice';
                  const isVideo = defaultCallType === 'video';

                  return (
                    <div
                      key={callItem.id}
                      className="call-item-row"
                      onClick={() => handleStartCall(friend, defaultCallType, callItem.conversationId)}
                      role="button"
                      tabIndex={0}
                    >
                      <div
                        className="friend-avatar-wrap call-row-avatar-wrap"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/chat/${callItem.conversationId}`, { state: { friend } });
                        }}
                        title="Open chat"
                      >
                        <img
                          src={resolveAvatarUrl(friend?.avatarUrl, friendName)}
                          alt={friendName}
                          className="friend-avatar"
                          onError={(e) => handleAvatarError(e, friendName)}
                        />
                        <span className={`online-dot ${statusClass}`} />
                      </div>

                      <div className="call-item-info">
                        <span className={`call-item-name ${isMissed ? 'missed' : ''}`}>
                          {friendName}
                        </span>
                        <div className="call-item-details">
                          <span
                            className={`call-arrow-badge ${
                              isMissed ? 'missed' : isOutgoing ? 'outgoing' : 'received'
                            }`}
                          >
                            <i
                              className={`fa-solid ${
                                isMissed
                                  ? 'fa-phone-missed fa-arrow-trend-down'
                                  : isOutgoing
                                  ? 'fa-arrow-up-right-from-square'
                                  : 'fa-arrow-down-long'
                              } call-arrow ${
                                isMissed ? 'missed' : isOutgoing ? 'outgoing' : 'received'
                              }`}
                            />
                          </span>
                          <i
                            className={`fa-solid ${isVideo ? 'fa-video' : 'fa-phone'} call-type-mini`}
                          />
                          <span className={`call-status-text ${isMissed ? 'missed' : ''}`}>
                            {isMissed
                              ? t('missed') || 'Missed'
                              : isOutgoing
                              ? t('outgoing') || 'Outgoing'
                              : t('received') || 'Incoming'}
                          </span>
                          <span className="call-time-divider">•</span>
                          <span className="call-time-text">{formatCallTime(callItem.timestamp)}</span>
                        </div>
                      </div>

                      <div className="call-item-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="call-quick-btn voice"
                          onClick={() => handleStartCall(friend, 'voice', callItem.conversationId)}
                          title={t('startVoiceCall') || 'Voice Call'}
                          aria-label={t('startVoiceCall') || 'Voice Call'}
                        >
                          <i className="fa-solid fa-phone" />
                        </button>
                        <button
                          type="button"
                          className="call-quick-btn video"
                          onClick={() => handleStartCall(friend, 'video', callItem.conversationId)}
                          title={t('startVideoCall') || 'Video Call'}
                          aria-label={t('startVideoCall') || 'Video Call'}
                        >
                          <i className="fa-solid fa-video" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {!loading && filteredCalls.length === 0 && (
            <div className="calls-empty-wrap">
              <div className="calls-empty-hero">
                <div className="calls-empty-icon-ring">
                  <i className="fa-solid fa-phone-volume" />
                </div>
                <h3 className="calls-empty-title">{t('noCalls') || 'No recent calls'}</h3>
                <p className="calls-empty-desc">
                  {sortedContacts.length > 0
                    ? 'Tap Voice or Video next to any friend below to start calling immediately.'
                    : t('noCallsDesc') || 'Add friends to start crystal-clear voice and video calls.'}
                </p>
                {sortedContacts.length === 0 && (
                  <button
                    type="button"
                    className="calls-find-friends-btn"
                    onClick={() => navigate('/friends')}
                  >
                    <i className="fa-solid fa-user-plus" />
                    <span>Find Friends</span>
                  </button>
                )}
              </div>

              {sortedContacts.length > 0 && (
                <div className="calls-ready-contacts">
                  <div className="calls-section-caption calls-history-caption">
                    <span>Friends Ready to Call</span>
                  </div>
                  <div className="calls-items-list">
                    {sortedContacts.slice(0, 12).map(({ conversationId, friend }) => {
                      const friendName = friend?.displayName || friend?.username || 'Friend';
                      const { isOnline, isBusy, statusClass } = getFriendPresence(friend);
                      return (
                        <div
                          key={`contact-call-${conversationId}`}
                          className="call-item-row"
                          onClick={() => handleStartCall(friend, 'voice', conversationId)}
                          role="button"
                          tabIndex={0}
                        >
                          <div className="friend-avatar-wrap call-row-avatar-wrap">
                            <img
                              src={resolveAvatarUrl(friend?.avatarUrl, friendName)}
                              alt={friendName}
                              className="friend-avatar"
                              onError={(e) => handleAvatarError(e, friendName)}
                            />
                            <span className={`online-dot ${statusClass}`} />
                          </div>
                          <div className="call-item-info">
                            <span className="call-item-name">{friendName}</span>
                            <div className="call-item-details">
                              <span className="call-time-text">
                                {isBusy ? 'Busy' : isOnline ? 'Active now • Tap to call' : `@${friend?.username || 'friend'}`}
                              </span>
                            </div>
                          </div>
                          <div className="call-item-actions" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              className="call-quick-btn voice"
                              onClick={() => handleStartCall(friend, 'voice', conversationId)}
                              title="Start Voice Call"
                              aria-label="Start Voice Call"
                            >
                              <i className="fa-solid fa-phone" />
                            </button>
                            <button
                              type="button"
                              className="call-quick-btn video"
                              onClick={() => handleStartCall(friend, 'video', conversationId)}
                              title="Start Video Call"
                              aria-label="Start Video Call"
                            >
                              <i className="fa-solid fa-video" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
