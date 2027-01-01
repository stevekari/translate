import { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';
import { getFriendBirthdays } from '../api/userApi';
import { getMyConversations, startConversation, sendMessageRest } from '../api/conversationApi';
import { createPost } from '../api/postApi';
import {
  CURATED_FALLBACK_POLLS,
  computePollPercentages,
  fetchAllPolls,
  voteOnPoll,
  createNewCommunityPoll,
} from '../api/pollApi';
import UserProfileModal from './UserProfileModal';
import NewsCardThumbnail from './NewsCardThumbnail';
import {
  READY_BIRTHDAY_MESSAGES,
  formatReadyMessage,
  loadFriendWishDrafts,
  saveFriendWishDraft,
  parseBirthDateString,
  formatBirthdayShortDate,
  buildRealFriendBirthdays,
  getMorningReminderSettings,
  saveMorningReminderSettings,
  requestMorningNotificationPermission,
  fireBirthdayLocalAlert,
} from '../utils/birthdayLoop';

const POLL_CATEGORY_TABS = [
  { id: 'ALL', label: 'All Polls' },
  { id: 'PERSONAL', label: 'Personal' },
  { id: 'WORLD', label: 'World' },
  { id: 'TECH', label: 'Tech' },
  { id: 'SPORTS', label: 'Sports' },
  { id: 'HEALTH', label: 'Health' },
];

export default function BirthdayHomeSection({
  user,
  placement = 'news-polls-center', // 'left-sidebar' | 'news-polls-center' | 'birthdays-tab'
  topNewsArticle = null,
  onOpenNewsArticle,
  onSeeAllNews,
  onBirthdayPostCreated,
}) {
  const navigate = useNavigate();
  const userId = user?.userId || user?.id || 'guest';

  // Left-sidebar Birthday Messages widget starts HIDDEN (collapsed) so it never crowds the screen
  const [isLeftBdayExpanded, setIsLeftBdayExpanded] = useState(false);

  const [acceptedFriends, setAcceptedFriends] = useState([]);
  const [loadingBirthdays, setLoadingBirthdays] = useState(true);
  const [draftsMap, setDraftsMap] = useState(() => loadFriendWishDrafts(userId));
  const [heroIndex, setHeroIndex] = useState(0);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);

  // Modals
  const [messageModalFriendId, setMessageModalFriendId] = useState(null);
  const [sendModalFriendId, setSendModalFriendId] = useState(null);
  const [previewProfileUser, setPreviewProfileUser] = useState(null);
  const [reminderPopoverOpen, setReminderPopoverOpen] = useState(false);
  const [sendingWish, setSendingWish] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState('');

  // Morning reminder state
  const [reminderCfg, setReminderCfg] = useState(() => getMorningReminderSettings(userId));
  const [notifPerm, setNotifPerm] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );

  // Multi-Poll state (for .bday-poll-mini-card & "See all" Polls modal)
  const [pollsList, setPollsList] = useState(() =>
    CURATED_FALLBACK_POLLS.map(computePollPercentages)
  );
  const [activeMiniPollIdx, setActiveMiniPollIdx] = useState(0);
  const [selectedChoices, setSelectedChoices] = useState({});
  const [votingPollId, setVotingPollId] = useState(null);
  const [allPollsModalOpen, setAllPollsModalOpen] = useState(false);
  const [pollCategoryFilter, setPollCategoryFilter] = useState('ALL');
  const [showCreatePollForm, setShowCreatePollForm] = useState(false);
  const [newPollQuestion, setNewPollQuestion] = useState('');
  const [newPollCategory, setNewPollCategory] = useState('WORLD');
  const [newPollOptions, setNewPollOptions] = useState(['', '', '', '']);
  const [creatingPoll, setCreatingPoll] = useState(false);

  // Draft editor state
  const [draftMessage, setDraftMessage] = useState('');

  const showToast = useCallback((msg) => {
    setFeedbackToast(msg);
    window.clearTimeout(window.__gioBdayToastTimer);
    window.__gioBdayToastTimer = window.setTimeout(() => setFeedbackToast(''), 3200);
  }, []);

  // Load multi-option polls when rendering News & Polls
  useEffect(() => {
    if (placement === 'left-sidebar') return undefined;
    let active = true;
    fetchAllPolls(userId).then((loaded) => {
      if (!active || !Array.isArray(loaded) || loaded.length === 0) return;
      setPollsList(loaded);
      const initialSelections = {};
      loaded.forEach((p) => {
        if (typeof p.myOptionIndex === 'number') {
          initialSelections[String(p.id)] = p.myOptionIndex;
        }
      });
      setSelectedChoices((prev) => ({ ...initialSelections, ...prev }));
    });
    return () => {
      active = false;
    };
  }, [placement, userId]);

  const fetchRealFriendsBirthdays = useCallback(async () => {
    if (!user || placement === 'news-polls-center') {
      setAcceptedFriends([]);
      setLoadingBirthdays(false);
      return;
    }
    try {
      const [bdayList, convList] = await Promise.all([
        getFriendBirthdays().catch(() => []),
        getMyConversations().catch(() => []),
      ]);

      const mergedById = new Map();
      (Array.isArray(bdayList) ? bdayList : []).forEach((u) => {
        const uid = u?.id || u?.userId;
        if (uid) mergedById.set(String(uid), u);
      });
      (Array.isArray(convList) ? convList : []).forEach((c) => {
        if ((c?.status || 'ACCEPTED') === 'ACCEPTED' && c?.otherUser) {
          const uid = c.otherUser.id || c.otherUser.userId;
          if (uid && !mergedById.has(String(uid))) {
            mergedById.set(String(uid), c.otherUser);
          }
        }
      });

      setAcceptedFriends(Array.from(mergedById.values()));
    } finally {
      setLoadingBirthdays(false);
    }
  }, [user, placement]);

  useEffect(() => {
    fetchRealFriendsBirthdays();
  }, [fetchRealFriendsBirthdays]);

  useEffect(() => {
    if (placement === 'news-polls-center') return undefined;
    const syncAll = () => {
      setDraftsMap(loadFriendWishDrafts(userId));
      setReminderCfg(getMorningReminderSettings(userId));
      fetchRealFriendsBirthdays();
    };
    window.addEventListener('gio-birthdays-updated', syncAll);
    window.addEventListener('giochat-conversations-updated', syncAll);
    return () => {
      window.removeEventListener('gio-birthdays-updated', syncAll);
      window.removeEventListener('giochat-conversations-updated', syncAll);
    };
  }, [userId, placement, fetchRealFriendsBirthdays]);

  // Escape key closes All Polls modal
  useEffect(() => {
    if (!allPollsModalOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setAllPollsModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [allPollsModalOpen]);

  const enrichedFriends = useMemo(
    () => buildRealFriendBirthdays(acceptedFriends, draftsMap, new Date()),
    [acceptedFriends, draftsMap]
  );

  const birthdaysToday = useMemo(
    () => enrichedFriends.filter((f) => f.daysUntil === 0),
    [enrichedFriends]
  );

  const comingThisWeek = useMemo(
    () => enrichedFriends.filter((f) => f.daysUntil >= 1 && f.daysUntil <= 7),
    [enrichedFriends]
  );

  const displayedUpcomingList = useMemo(
    () => (showAllUpcoming ? enrichedFriends.filter((f) => f.daysUntil >= 1) : comingThisWeek),
    [showAllUpcoming, enrichedFriends, comingThisWeek]
  );

  const heroPool = birthdaysToday.length > 0 ? birthdaysToday : enrichedFriends.slice(0, 1);
  const safeHeroIdx = heroPool.length > 0 ? Math.min(heroIndex, heroPool.length - 1) : 0;
  const heroFriend = heroPool[safeHeroIdx] || null;

  const myParsedBirthday = useMemo(
    () => parseBirthDateString(user?.birthDate),
    [user?.birthDate]
  );

  const messageModalFriend = useMemo(
    () => enrichedFriends.find((f) => f.id === messageModalFriendId) || null,
    [enrichedFriends, messageModalFriendId]
  );

  const sendModalFriend = useMemo(
    () => enrichedFriends.find((f) => f.id === sendModalFriendId) || null,
    [enrichedFriends, sendModalFriendId]
  );

  const openMessageEditor = (friend) => {
    if (!friend) return;
    setDraftMessage(friend.savedMessage || '');
    setMessageModalFriendId(friend.id);
  };

  const openSendSheet = (friend) => {
    if (!friend) return;
    if (!friend.savedMessage || !friend.savedMessage.trim()) {
      const autoReady = formatReadyMessage(READY_BIRTHDAY_MESSAGES[0], friend.name);
      const nextMap = saveFriendWishDraft(userId, friend.userId, { savedMessage: autoReady });
      setDraftsMap(nextMap);
    }
    setSendModalFriendId(friend.id);
  };

  const handleSaveMessageForFriend = (e) => {
    e?.preventDefault?.();
    if (!messageModalFriend) return;
    const clean = draftMessage.trim();
    const nextMap = saveFriendWishDraft(userId, messageModalFriend.userId, {
      savedMessage: clean,
      ...(clean ? {} : { sentYear: null, sentAt: null, sentVia: null }),
    });
    setDraftsMap(nextMap);
    setMessageModalFriendId(null);
    showToast(
      clean
        ? `Saved birthday wish ready for ${messageModalFriend.name} ✓`
        : `Cleared saved message for ${messageModalFriend.name}`
    );
  };

  const markFriendWishSent = (friend, viaLabel, messageUsed) => {
    const nextMap = saveFriendWishDraft(userId, friend.userId, {
      savedMessage: messageUsed || friend.savedMessage,
      sentYear: new Date().getFullYear(),
      sentAt: new Date().toISOString(),
      sentVia: viaLabel,
    });
    setDraftsMap(nextMap);
  };

  const handleSendOnFriendWallAndChat = async (friend) => {
    if (!friend || sendingWish) return;
    const wishText =
      (friend.savedMessage && friend.savedMessage.trim()) ||
      formatReadyMessage(READY_BIRTHDAY_MESSAGES[0], friend.name);

    setSendingWish(true);
    try {
      const postType = friend.daysUntil === 0 ? 'birthday_wish' : 'wall_post';
      const createdPost = await createPost({
        content: `🎂 ${wishText}`,
        postType,
        targetUserId: friend.userId,
        language: user?.preferredLanguage || 'en',
      }).catch(() => null);

      if (createdPost && onBirthdayPostCreated) {
        onBirthdayPostCreated(createdPost);
      }

      const conv = await startConversation(friend.userId).catch(() => null);
      if (conv?.conversationId) {
        await sendMessageRest(conv.conversationId, `🎂 ${wishText}`).catch(() => {});
      }

      markFriendWishSent(friend, 'Wall & Chat', wishText);
      setSendModalFriendId(null);
      setPreviewProfileUser(friend.rawUser);
      showToast(`Sent Happy Birthday wish to ${friend.name}! 🎉`);
    } finally {
      setSendingWish(false);
    }
  };

  const handleSendInDirectChat = async (friend) => {
    if (!friend || sendingWish) return;
    const wishText =
      (friend.savedMessage && friend.savedMessage.trim()) ||
      formatReadyMessage(READY_BIRTHDAY_MESSAGES[0], friend.name);

    setSendingWish(true);
    try {
      const conv = await startConversation(friend.userId);
      if (conv?.conversationId) {
        await sendMessageRest(conv.conversationId, `🎂 ${wishText}`);
        markFriendWishSent(friend, 'GioStex Chat', wishText);
        setSendModalFriendId(null);
        navigate(`/chat/${conv.conversationId}`, { state: { friend: friend.rawUser } });
      }
    } catch {
      showToast('Could not open chat right now. Please try again.');
    } finally {
      setSendingWish(false);
    }
  };

  const handleSendViaShare = async (friend) => {
    if (!friend) return;
    const wishText =
      (friend.savedMessage && friend.savedMessage.trim()) ||
      formatReadyMessage(READY_BIRTHDAY_MESSAGES[0], friend.name);

    let sharedOk = false;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Happy Birthday, ${friend.name}!`,
          text: wishText,
        });
        sharedOk = true;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    if (!sharedOk) {
      try {
        await navigator.clipboard?.writeText(wishText);
      } catch {}
    }

    markFriendWishSent(friend, sharedOk ? 'Shared' : 'Copied', wishText);
    setSendModalFriendId(null);
    showToast(sharedOk ? `Shared birthday wish for ${friend.name}!` : 'Copied wish to clipboard!');
  };

  const handleToggleMorningReminder = async () => {
    const nextEnabled = !reminderCfg.enabled;
    if (nextEnabled) {
      const perm = await requestMorningNotificationPermission();
      setNotifPerm(perm);
    }
    const next = { ...reminderCfg, enabled: nextEnabled };
    setReminderCfg(next);
    saveMorningReminderSettings(userId, next);
    showToast(
      nextEnabled ? '9:00 AM friend birthday reminder enabled 🔔' : 'Morning birthday reminder paused'
    );
  };

  const handleTestMorningAlert = async () => {
    const perm = await requestMorningNotificationPermission();
    setNotifPerm(perm);
    if (birthdaysToday[0]) {
      fireBirthdayLocalAlert(birthdaysToday[0], { force: true, userId });
      setReminderPopoverOpen(false);
    } else if (heroFriend) {
      fireBirthdayLocalAlert(heroFriend, { force: true, userId });
      setReminderPopoverOpen(false);
    } else {
      setReminderPopoverOpen(false);
      showToast('9:00 AM alerts are active — they fire automatically on a friend’s birthday!');
    }
  };

  // Multi-Poll selection & voting handlers
  const activeMiniPoll =
    pollsList[Math.min(activeMiniPollIdx, Math.max(0, pollsList.length - 1))] ||
    computePollPercentages(CURATED_FALLBACK_POLLS[0]);

  const getChosenIndex = (poll) => {
    const key = String(poll.id);
    if (typeof selectedChoices[key] === 'number') return selectedChoices[key];
    if (typeof poll.myOptionIndex === 'number') return poll.myOptionIndex;
    return 0;
  };

  const handleSelectOption = (poll, optionIndex) => {
    setSelectedChoices((prev) => ({
      ...prev,
      [String(poll.id)]: optionIndex,
    }));
  };

  const handleCastVote = async (poll, explicitOptIndex = null) => {
    if (!poll || votingPollId === poll.id) return;
    const chosenIdx = explicitOptIndex !== null ? explicitOptIndex : getChosenIndex(poll);
    setVotingPollId(poll.id);
    try {
      const updated = await voteOnPoll(poll, chosenIdx, userId);
      setPollsList((prev) =>
        prev.map((item) => (String(item.id) === String(poll.id) ? updated : item))
      );
      setSelectedChoices((prev) => ({ ...prev, [String(poll.id)]: chosenIdx }));
      showToast('Your vote was counted!');
    } finally {
      setVotingPollId(null);
    }
  };

  const handleCreatePollSubmit = async (e) => {
    e.preventDefault();
    const cleanQ = newPollQuestion.trim();
    const cleanOpts = newPollOptions.map((o) => o.trim()).filter(Boolean);
    if (cleanQ.length < 5 || cleanOpts.length < 2) {
      showToast('Enter a question and at least 2 options.');
      return;
    }
    setCreatingPoll(true);
    try {
      const created = await createNewCommunityPoll({
        question: cleanQ,
        category: newPollCategory,
        options: cleanOpts,
      });
      setPollsList((prev) => [created, ...prev]);
      setActiveMiniPollIdx(0);
      setNewPollQuestion('');
      setNewPollOptions(['', '', '', '']);
      setShowCreatePollForm(false);
      showToast('Published your new poll!');
    } finally {
      setCreatingPoll(false);
    }
  };

  const filteredModalPolls = useMemo(() => {
    if (pollCategoryFilter === 'ALL') return pollsList;
    return pollsList.filter(
      (p) => String(p.category || 'WORLD').toUpperCase() === pollCategoryFilter
    );
  }, [pollsList, pollCategoryFilter]);

  const renderStatusPill = (friend) => {
    if (friend.status === 'sent') {
      return (
        <span className="bday-status-pill is-sent">
          <i className="fa-solid fa-circle-check" />
          <span>Sent</span>
        </span>
      );
    }
    if (friend.status === 'ready') {
      return (
        <span className="bday-status-pill is-ready">
          <i className="fa-solid fa-circle-check" />
          <span>Ready</span>
        </span>
      );
    }
    return (
      <span className="bday-status-pill is-empty">
        <i className="fa-solid fa-pen" />
        <span>Write</span>
      </span>
    );
  };

  const renderBirthdayModals = () => (
    <>
      {/* MODAL 1: SAVE BIRTHDAY MESSAGE FOR ACCEPTED FRIEND */}
      {messageModalFriend &&
        createPortal(
          <div
            className="bday-sheet-overlay"
            onClick={() => setMessageModalFriendId(null)}
            role="dialog"
            aria-modal="true"
            aria-label={`Birthday message for ${messageModalFriend.name}`}
          >
            <div className="bday-sheet-card" onClick={(e) => e.stopPropagation()}>
              <div className="bday-sheet-header">
                <div>
                  <h3>Wish for {messageModalFriend.name}</h3>
                  <p>
                    {messageModalFriend.whenLabel} &bull; Pick a ready wish or write your own
                  </p>
                </div>
                <button
                  type="button"
                  className="bday-sheet-close"
                  onClick={() => setMessageModalFriendId(null)}
                  aria-label="Close"
                >
                  <i className="fa-solid fa-xmark" />
                </button>
              </div>

              <form className="bday-sheet-body" onSubmit={handleSaveMessageForFriend}>
                <div className="bday-ready-label">Tap a ready message:</div>
                <div className="bday-ready-chips-list">
                  {READY_BIRTHDAY_MESSAGES.map((tpl, idx) => {
                    const rendered = formatReadyMessage(tpl, messageModalFriend.name);
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`bday-ready-chip ${
                          draftMessage.trim() === rendered ? 'selected' : ''
                        }`}
                        onClick={() => setDraftMessage(rendered)}
                      >
                        {rendered}
                      </button>
                    );
                  })}
                </div>

                <label className="bday-field-label">
                  <span>Your Saved Birthday Message</span>
                  <textarea
                    className="bday-textarea"
                    rows={3}
                    placeholder={`Write a birthday wish for ${messageModalFriend.name}...`}
                    value={draftMessage}
                    onChange={(e) => setDraftMessage(e.target.value)}
                  />
                </label>

                <div className="bday-sheet-footer-btns">
                  {messageModalFriend.daysUntil === 0 && draftMessage.trim() && (
                    <button
                      type="button"
                      className="bday-btn-secondary"
                      onClick={() => {
                        const clean = draftMessage.trim();
                        const nextMap = saveFriendWishDraft(userId, messageModalFriend.userId, {
                          savedMessage: clean,
                        });
                        setDraftsMap(nextMap);
                        const target = { ...messageModalFriend, savedMessage: clean };
                        setMessageModalFriendId(null);
                        setSendModalFriendId(target.id);
                      }}
                    >
                      <i className="fa-solid fa-paper-plane" />
                      <span>Send Now</span>
                    </button>
                  )}
                  <button type="submit" className="bday-btn-primary-full">
                    <i className="fa-solid fa-circle-check" />
                    <span>Save Message</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL 2: SEND BIRTHDAY WISH TO ACCEPTED FRIEND */}
      {sendModalFriend &&
        createPortal(
          <div
            className="bday-sheet-overlay"
            onClick={() => setSendModalFriendId(null)}
            role="dialog"
            aria-modal="true"
            aria-label={`Send birthday wish to ${sendModalFriend.name}`}
          >
            <div className="bday-sheet-card" onClick={(e) => e.stopPropagation()}>
              <div className="bday-sheet-header">
                <div>
                  <h3>Wish {sendModalFriend.name} Happy Birthday 🎂</h3>
                  <p>Send directly to your friend&apos;s GioStex wall, private chat, or share</p>
                </div>
                <button
                  type="button"
                  className="bday-sheet-close"
                  onClick={() => setSendModalFriendId(null)}
                  aria-label="Close"
                >
                  <i className="fa-solid fa-xmark" />
                </button>
              </div>

              <div className="bday-sheet-body">
                <div className="bday-send-preview-quote">
                  &ldquo;
                  {sendModalFriend.savedMessage ||
                    formatReadyMessage(READY_BIRTHDAY_MESSAGES[0], sendModalFriend.name)}
                  &rdquo;
                </div>

                <div className="bday-send-options-stack">
                  <button
                    type="button"
                    className="bday-send-option-btn is-primary"
                    disabled={sendingWish}
                    onClick={() => handleSendOnFriendWallAndChat(sendModalFriend)}
                  >
                    <span className="bday-send-opt-icon">
                      <i className="fa-solid fa-cake-candles" />
                    </span>
                    <span className="bday-send-opt-copy">
                      <strong>
                        {sendingWish ? 'Sending...' : 'Post on Birthday Wall & Direct Chat'}
                      </strong>
                      <small>
                        Posts on {sendModalFriend.name.split(' ')[0]}&apos;s wall and sends to chat
                      </small>
                    </span>
                    <i className="fa-solid fa-arrow-right" />
                  </button>

                  <button
                    type="button"
                    className="bday-send-option-btn"
                    disabled={sendingWish}
                    onClick={() => handleSendInDirectChat(sendModalFriend)}
                  >
                    <span className="bday-send-opt-icon is-sms">
                      <i className="fa-solid fa-comments" />
                    </span>
                    <span className="bday-send-opt-copy">
                      <strong>Send Privately in GioStex Chat</strong>
                      <small>Delivers straight to your 1-on-1 chat with {sendModalFriend.name}</small>
                    </span>
                    <i className="fa-solid fa-chevron-right" />
                  </button>

                  <button
                    type="button"
                    className="bday-send-option-btn"
                    disabled={sendingWish}
                    onClick={() => handleSendViaShare(sendModalFriend)}
                  >
                    <span className="bday-send-opt-icon is-share">
                      <i className="fa-solid fa-share-nodes" />
                    </span>
                    <span className="bday-send-opt-copy">
                      <strong>Share or Copy Wish</strong>
                      <small>Share via other apps or copy to clipboard</small>
                    </span>
                    <i className="fa-solid fa-chevron-right" />
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {previewProfileUser && (
        <UserProfileModal
          user={previewProfileUser}
          currentUser={user}
          onClose={() => setPreviewProfileUser(null)}
        />
      )}
    </>
  );

  /* =========================================================================
     PLACEMENT 1: COLLAPSIBLE / HIDDEN LEFT-SIDEBAR BIRTHDAY WISHES DRAWER
     (Tucked cleanly into the left sidebar — never crowds the top of the feed!)
     ========================================================================= */
  if (placement === 'left-sidebar') {
    const todayCount = birthdaysToday.length;
    const upcomingCount = comingThisWeek.length;
    const summarySub =
      todayCount > 0
        ? `${todayCount} friend celebrating today!`
        : upcomingCount > 0
        ? `${upcomingCount} upcoming this week`
        : myParsedBirthday
        ? `My B-Day: ${formatBirthdayShortDate(myParsedBirthday.month, myParsedBirthday.day)}`
        : 'Saved birthday messages';

    return (
      <div className={`bday-left-sidebar-drawer ${isLeftBdayExpanded ? 'is-open' : 'is-collapsed'}`}>
        {feedbackToast && (
          <div className="bday-floating-toast" role="status">
            <i className="fa-solid fa-sparkles" />
            <span>{feedbackToast}</span>
          </div>
        )}

        <button
          type="button"
          className="bday-left-drawer-toggle"
          onClick={() => setIsLeftBdayExpanded((prev) => !prev)}
          aria-expanded={isLeftBdayExpanded}
          title={isLeftBdayExpanded ? 'Hide birthday messages' : 'Open birthday messages'}
        >
          <span className="bday-left-drawer-icon">🎂</span>
          <div className="bday-left-drawer-text">
            <div className="bday-left-drawer-title-row">
              <strong>Birthday Wishes</strong>
              {todayCount > 0 && <span className="bday-left-today-pill">{todayCount} Today</span>}
            </div>
            <span className="bday-left-drawer-sub">{summarySub}</span>
          </div>
          <span className="bday-left-drawer-chevron">
            <i className={`fa-solid fa-chevron-${isLeftBdayExpanded ? 'up' : 'down'}`} />
          </span>
        </button>

        {isLeftBdayExpanded && (
          <div className="bday-left-drawer-body">
            {heroFriend ? (
              <div className="bday-left-friend-spotlight">
                <div className="bday-left-friend-head">
                  <img
                    src={resolveAvatarUrl(heroFriend.avatarUrl, heroFriend.name)}
                    alt={heroFriend.name}
                    className="bday-left-friend-avatar"
                    onClick={() => setPreviewProfileUser(heroFriend.rawUser)}
                    onError={(e) => handleAvatarError(e, heroFriend.name)}
                  />
                  <div className="bday-left-friend-meta">
                    <strong>{heroFriend.name}</strong>
                    <span>
                      {heroFriend.daysUntil === 0 ? '🎉 Birthday today' : heroFriend.whenLabel}
                    </span>
                  </div>
                  {heroPool.length > 1 && (
                    <button
                      type="button"
                      className="bday-left-next-btn"
                      onClick={() => setHeroIndex((idx) => (idx + 1) % heroPool.length)}
                      title="Next friend"
                    >
                      <i className="fa-solid fa-chevron-right" />
                    </button>
                  )}
                </div>

                <div
                  className="bday-left-saved-quote"
                  onClick={() => openMessageEditor(heroFriend)}
                  role="button"
                  tabIndex={0}
                >
                  <span>
                    {heroFriend.savedMessage
                      ? `\u201C${heroFriend.savedMessage}\u201D`
                      : `Tap to write a birthday wish for ${heroFriend.name.split(' ')[0]}...`}
                  </span>
                  <i className="fa-solid fa-pen" />
                </div>

                <div className="bday-left-actions-row">
                  {heroFriend.daysUntil === 0 ? (
                    <button
                      type="button"
                      className="bday-left-primary-btn"
                      onClick={() => openSendSheet(heroFriend)}
                    >
                      <i className="fa-solid fa-paper-plane" />
                      <span>{heroFriend.status === 'sent' ? 'Wish Again' : 'Send Wish'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="bday-left-primary-btn"
                      onClick={() => openMessageEditor(heroFriend)}
                    >
                      <i className="fa-solid fa-pen" />
                      <span>{heroFriend.savedMessage ? 'Edit Wish' : 'Prepare Wish'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`bday-left-bell-btn ${reminderCfg.enabled ? 'is-on' : ''}`}
                    onClick={handleToggleMorningReminder}
                    title="Toggle 9:00 AM birthday reminder"
                  >
                    <i className={`fa-solid ${reminderCfg.enabled ? 'fa-bell' : 'fa-bell-slash'}`} />
                  </button>
                </div>
              </div>
            ) : (
              <div className="bday-left-empty-box">
                <p>
                  {loadingBirthdays
                    ? 'Checking friends’ birthdays...'
                    : 'Only accepted friends see your birthday & send wishes.'}
                </p>
              </div>
            )}

            {displayedUpcomingList.length > 0 && (
              <div className="bday-left-upcoming-list">
                <div className="bday-left-upcoming-head">
                  <span>Coming up</span>
                  {enrichedFriends.filter((f) => f.daysUntil >= 1).length > comingThisWeek.length && (
                    <button
                      type="button"
                      onClick={() => setShowAllUpcoming((prev) => !prev)}
                    >
                      {showAllUpcoming ? 'This week' : 'See all'}
                    </button>
                  )}
                </div>
                {displayedUpcomingList.slice(0, 5).map((friend) => (
                  <button
                    key={friend.id}
                    type="button"
                    className="bday-left-upcoming-row"
                    onClick={() => openMessageEditor(friend)}
                  >
                    <img
                      src={resolveAvatarUrl(friend.avatarUrl, friend.name)}
                      alt={friend.name}
                      onError={(e) => handleAvatarError(e, friend.name)}
                    />
                    <div className="bday-left-upcoming-info">
                      <strong>{friend.name}</strong>
                      <span>{friend.whenLabel}</span>
                    </div>
                    {renderStatusPill(friend)}
                  </button>
                ))}
              </div>
            )}

            <div className="bday-left-footer-links">
              <button
                type="button"
                className="bday-left-settings-link"
                onClick={() => navigate('/settings?tab=birthday')}
              >
                <i className="fa-solid fa-cake-candles" />
                <span>
                  {myParsedBirthday
                    ? `Edit My Birthday (${formatBirthdayShortDate(
                        myParsedBirthday.month,
                        myParsedBirthday.day
                      )})`
                    : 'Set My Birthday'}
                </span>
              </button>
              <button
                type="button"
                className="bday-left-hide-link"
                onClick={() => setIsLeftBdayExpanded(false)}
              >
                Hide
              </button>
            </div>
          </div>
        )}

        {renderBirthdayModals()}
      </div>
    );
  }

  /* =========================================================================
     PLACEMENT 2: DEDICATED BIRTHDAYS TAB VIEW (When clicking 🎂 Birthdays tab)
     ========================================================================= */
  if (placement === 'birthdays-tab') {
    return (
      <section className="bday-home-dashboard" aria-label="Friends Birthday Wishes">
        {feedbackToast && (
          <div className="bday-floating-toast" role="status">
            <i className="fa-solid fa-sparkles" />
            <span>{feedbackToast}</span>
          </div>
        )}

        {heroFriend ? (
          <div className="bday-hero-card">
            <div className="bday-hero-top-row">
              <span className={`bday-today-badge ${heroFriend.daysUntil === 0 ? 'is-today' : 'is-upcoming'}`}>
                <i className="fa-solid fa-cake-candles" />
                <span>
                  {heroFriend.daysUntil === 0
                    ? 'BIRTHDAY TODAY'
                    : heroFriend.daysUntil === 1
                    ? 'BIRTHDAY TOMORROW'
                    : `UPCOMING • IN ${heroFriend.daysUntil} DAYS`}
                </span>
              </span>
              <button
                type="button"
                className="bday-add-friend-top-btn"
                onClick={() => navigate('/settings?tab=birthday')}
              >
                <i className="fa-solid fa-cake-candles" />
                <span>
                  {myParsedBirthday
                    ? `My B-Day: ${formatBirthdayShortDate(myParsedBirthday.month, myParsedBirthday.day)}`
                    : 'Set My Birthday'}
                </span>
              </button>
            </div>

            <div className="bday-hero-main">
              <div
                className="bday-hero-avatar-ring"
                onClick={() => setPreviewProfileUser(heroFriend.rawUser)}
              >
                <img
                  src={resolveAvatarUrl(heroFriend.avatarUrl, heroFriend.name)}
                  alt={heroFriend.name}
                  className="bday-hero-avatar"
                  onError={(e) => handleAvatarError(e, heroFriend.name)}
                />
              </div>

              <div className="bday-hero-info">
                <h2 className="bday-hero-name">{heroFriend.name}</h2>
                <div className="bday-hero-age-line">
                  <i className="fa-solid fa-cake-candles" />
                  <span>
                    {heroFriend.daysUntil === 0 ? 'Birthday today' : heroFriend.whenLabel}
                    {heroFriend.turningAge ? ` • Turns ${heroFriend.turningAge}` : ''}
                  </span>
                </div>

                <div
                  className={`bday-saved-msg-box ${!heroFriend.savedMessage ? 'is-placeholder' : ''}`}
                  onClick={() => openMessageEditor(heroFriend)}
                  role="button"
                  tabIndex={0}
                >
                  <div className="bday-saved-msg-label">
                    {heroFriend.savedMessage ? 'SAVED MESSAGE' : 'NO MESSAGE YET'}
                  </div>
                  <div className="bday-saved-msg-row">
                    <p className="bday-saved-msg-text">
                      {heroFriend.savedMessage
                        ? `\u201C${heroFriend.savedMessage}\u201D`
                        : `Tap to save a birthday wish for ${heroFriend.name.split(' ')[0]}.`}
                    </p>
                    <span className="bday-saved-msg-edit-icon">
                      <i className="fa-solid fa-pen" />
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bday-hero-actions">
              {heroFriend.daysUntil === 0 ? (
                <button
                  type="button"
                  className={`bday-btn-send-now ${heroFriend.status === 'sent' ? 'is-sent' : ''}`}
                  onClick={() => openSendSheet(heroFriend)}
                >
                  <i className="fa-solid fa-paper-plane" />
                  <span>{heroFriend.status === 'sent' ? 'Sent • Wish Again' : 'Send now'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="bday-btn-send-now"
                  onClick={() => openMessageEditor(heroFriend)}
                >
                  <i className="fa-solid fa-bookmark" />
                  <span>{heroFriend.status === 'ready' ? 'Message Ready' : 'Prepare Wish'}</span>
                </button>
              )}
              <button
                type="button"
                className="bday-btn-edit-msg"
                onClick={() => openMessageEditor(heroFriend)}
              >
                <i className="fa-solid fa-pen" />
                <span>Edit message</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bday-hero-card bday-hero-empty">
            <div className="bday-empty-icon">🎂</div>
            <h3>Celebrate birthdays with your real friends</h3>
            <p>
              Add your birthday in Settings — only your accepted friends can see your birthday date and send you wishes.
            </p>
            <button
              type="button"
              className="bday-btn-send-now"
              style={{ padding: '0 20px', alignSelf: 'center' }}
              onClick={() => navigate('/settings?tab=birthday')}
            >
              <i className="fa-solid fa-cake-candles" />
              <span>{myParsedBirthday ? 'Edit My Birthday' : 'Set My Birthday'}</span>
            </button>
          </div>
        )}

        {displayedUpcomingList.length > 0 && (
          <div className="bday-week-card">
            {displayedUpcomingList.map((friend) => (
              <div
                key={friend.id}
                className="bday-week-row"
                onClick={() => openMessageEditor(friend)}
                role="button"
                tabIndex={0}
              >
                <img
                  src={resolveAvatarUrl(friend.avatarUrl, friend.name)}
                  alt={friend.name}
                  className="bday-week-avatar"
                  onError={(e) => handleAvatarError(e, friend.name)}
                />
                <div className="bday-week-meta">
                  <div className="bday-week-name">{friend.name}</div>
                  <div className="bday-week-date">{friend.whenLabel}</div>
                </div>
                <div className="bday-week-right">{renderStatusPill(friend)}</div>
              </div>
            ))}
          </div>
        )}

        {renderBirthdayModals()}
      </section>
    );
  }

  /* =========================================================================
     PLACEMENT 3: COMPACT CENTER "NEWS AND POLLS" 2-CARD GRID + ALL POLLS MODAL
     (No Birthday Hero / Message at top — clean News card + Multi-Option Poll card!)
     ========================================================================= */
  const chosenMiniIdx = getChosenIndex(activeMiniPoll);
  const miniAlreadyVotedThis =
    activeMiniPoll.hasVoted && activeMiniPoll.myOptionIndex === chosenMiniIdx;

  return (
    <section className="bday-home-dashboard is-news-polls-only" aria-label="News and Polls">
      {feedbackToast && (
        <div className="bday-floating-toast" role="status">
          <i className="fa-solid fa-sparkles" />
          <span>{feedbackToast}</span>
        </div>
      )}

      <div className="bday-section-block">
        <div className="bday-section-head">
          <h3 className="bday-section-title">NEWS AND POLLS</h3>
          <div className="bday-section-head-links">
            {onSeeAllNews && (
              <button
                type="button"
                className="bday-see-all-btn"
                onClick={onSeeAllNews}
              >
                <span>All News</span>
              </button>
            )}
            <button
              type="button"
              className="bday-see-all-btn is-polls-see-all"
              onClick={() => setAllPollsModalOpen(true)}
            >
              <span>See all polls ({pollsList.length})</span>
              <i className="fa-solid fa-chevron-right" />
            </button>
          </div>
        </div>

        <div className="bday-news-polls-grid">
          {/* Card 1: Top News Story */}
          <article
            className="bday-news-mini-card"
            onClick={() => {
              if (topNewsArticle && onOpenNewsArticle) {
                onOpenNewsArticle(topNewsArticle);
              } else {
                onSeeAllNews?.();
              }
            }}
            role="button"
            tabIndex={0}
          >
            {topNewsArticle?.imageUrl && (
              <div className="bday-news-thumb-wrap">
                <NewsCardThumbnail
                  imageUrl={topNewsArticle.imageUrl}
                  alt={topNewsArticle.imageAlt || topNewsArticle.title || 'News'}
                  aspectRatio="16:9"
                />
                <span className="bday-news-tag">{(topNewsArticle?.badge || 'NEWS').toUpperCase()}</span>
              </div>
            )}
            <div className="bday-news-mini-body">
              {!topNewsArticle?.imageUrl && (
                <span
                  className="bday-news-tag"
                  style={{ position: 'static', alignSelf: 'flex-start', marginBottom: '6px' }}
                >
                  {(topNewsArticle?.badge || 'NEWS').toUpperCase()}
                </span>
              )}
              <h4 className="bday-news-mini-title">
                {topNewsArticle?.title ||
                  'Tap to explore real-time global headlines in your language'}
              </h4>
              <div className="bday-news-mini-foot">
                <span>
                  {topNewsArticle?.source || 'Global Briefing'} &bull;{' '}
                  {topNewsArticle?.timeAgo || 'Live'}
                </span>
                <span className="gio-mini-read-cue">
                  Read article &rarr;
                </span>
              </div>
            </div>
          </article>

          {/* Card 2: Upgraded Multi-Option Poll Card + Switch Poll + "See all" Polls Trigger */}
          <div className="bday-poll-mini-card">
            <div className="bday-poll-top-bar">
              <div className="bday-poll-tag-cluster">
                <span className="bday-poll-tag">
                  {activeMiniPoll.category || 'POLL'}
                </span>
                {pollsList.length > 1 && (
                  <div className="bday-poll-mini-pager">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveMiniPollIdx(
                          (idx) => (idx - 1 + pollsList.length) % pollsList.length
                        )
                      }
                      title="Previous poll"
                      aria-label="Previous poll"
                    >
                      <i className="fa-solid fa-chevron-left" />
                    </button>
                    <span>
                      {Math.min(activeMiniPollIdx + 1, pollsList.length)}/{pollsList.length}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveMiniPollIdx((idx) => (idx + 1) % pollsList.length)
                      }
                      title="Next poll"
                      aria-label="Next poll"
                    >
                      <i className="fa-solid fa-chevron-right" />
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="bday-poll-see-all-inline"
                onClick={() => setAllPollsModalOpen(true)}
                title="See all polls and more options"
              >
                <span>See all</span>
                <i className="fa-solid fa-arrow-up-right-from-square" />
              </button>
            </div>

            <div className="bday-poll-head">
              <span className="bday-poll-icon">
                <i className="fa-solid fa-chart-simple" />
              </span>
              <h4 className="bday-poll-title">{activeMiniPoll.question}</h4>
            </div>

            <div className="bday-poll-options">
              {(activeMiniPoll.options || []).map((opt, idx) => {
                const optIdx = typeof opt.index === 'number' ? opt.index : idx;
                const pct = typeof opt.percentage === 'number' ? opt.percentage : 0;
                const isSelected = chosenMiniIdx === optIdx;
                return (
                  <button
                    key={`${activeMiniPoll.id}-opt-${optIdx}`}
                    type="button"
                    className={`bday-poll-opt-row ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => handleSelectOption(activeMiniPoll, optIdx)}
                    title={opt.label}
                  >
                    <span className={`bday-poll-radio ${isSelected ? 'checked' : ''}`} />
                    <span className="bday-poll-opt-label">{opt.label}</span>
                    <span className="bday-poll-bar-track">
                      <span
                        className="bday-poll-bar-fill"
                        style={{ width: `${pct}%` }}
                      />
                    </span>
                    <span className="bday-poll-opt-pct">{pct}%</span>
                  </button>
                );
              })}
            </div>

            <div className="bday-poll-foot">
              <span>
                {(activeMiniPoll.totalVotes || 0).toLocaleString()} votes &bull;{' '}
                {activeMiniPoll.daysLeft || 3}d left
              </span>
              <div className="bday-poll-foot-actions">
                {pollsList.length > 1 && (
                  <button
                    type="button"
                    className="bday-poll-next-link"
                    onClick={() =>
                      setActiveMiniPollIdx((idx) => (idx + 1) % pollsList.length)
                    }
                  >
                    Next poll &rarr;
                  </button>
                )}
                <button
                  type="button"
                  className="bday-poll-vote-btn"
                  disabled={votingPollId === activeMiniPoll.id}
                  onClick={() => handleCastVote(activeMiniPoll)}
                >
                  {votingPollId === activeMiniPoll.id
                    ? '...'
                    : miniAlreadyVotedThis
                    ? 'Voted ✓'
                    : 'Vote'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          "SEE ALL" MULTI-POLLS HUB MODAL (Browse & Vote on All Polls + Create Poll)
          ===================================================================== */}
      {allPollsModalOpen &&
        createPortal(
          <div
            className="bday-sheet-overlay"
            onClick={() => setAllPollsModalOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="All Community Polls"
          >
            <div
              className="bday-sheet-card bday-all-polls-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bday-sheet-header">
                <div>
                  <h3>Community &amp; Global Polls ({pollsList.length})</h3>
                  <p>Vote on trending questions or start a new multi-option poll</p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    className="bday-create-poll-toggle-btn"
                    onClick={() => setShowCreatePollForm((prev) => !prev)}
                  >
                    <i className={`fa-solid ${showCreatePollForm ? 'fa-minus' : 'fa-plus'}`} />
                    <span>{showCreatePollForm ? 'Close' : 'New Poll'}</span>
                  </button>
                  <button
                    type="button"
                    className="bday-sheet-close"
                    onClick={() => setAllPollsModalOpen(false)}
                    aria-label="Close"
                  >
                    <i className="fa-solid fa-xmark" />
                  </button>
                </div>
              </div>

              {/* Category Filter Chips */}
              <div className="bday-polls-filter-bar">
                {POLL_CATEGORY_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`bday-polls-filter-chip ${
                      pollCategoryFilter === tab.id ? 'active' : ''
                    }`}
                    onClick={() => setPollCategoryFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="bday-sheet-body bday-all-polls-scroll">
                {/* Optional Create New Multi-Option Poll Form */}
                {showCreatePollForm && (
                  <form className="bday-new-poll-form" onSubmit={handleCreatePollSubmit}>
                    <div className="bday-new-poll-head">
                      <strong>Create a Poll</strong>
                      <select
                        value={newPollCategory}
                        onChange={(e) => setNewPollCategory(e.target.value)}
                      >
                        <option value="WORLD">World</option>
                        <option value="TECH">Tech</option>
                        <option value="SPORTS">Sports</option>
                        <option value="HEALTH">Health</option>
                        <option value="PERSONAL">Personal</option>
                      </select>
                    </div>

                    <input
                      type="text"
                      className="bday-input"
                      placeholder="Ask a question..."
                      maxLength={220}
                      value={newPollQuestion}
                      onChange={(e) => setNewPollQuestion(e.target.value)}
                      required
                    />

                    <div className="bday-new-poll-opts-list">
                      {newPollOptions.map((val, idx) => (
                        <div key={idx} className="bday-new-poll-opt-input-row">
                          <input
                            type="text"
                            className="bday-input"
                            placeholder={`Option ${idx + 1}${idx < 2 ? ' *' : ' (optional)'}`}
                            maxLength={100}
                            value={val}
                            onChange={(e) => {
                              const next = [...newPollOptions];
                              next[idx] = e.target.value;
                              setNewPollOptions(next);
                            }}
                            required={idx < 2}
                          />
                          {newPollOptions.length > 2 && (
                            <button
                              type="button"
                              className="bday-remove-opt-btn"
                              onClick={() =>
                                setNewPollOptions((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="Remove option"
                            >
                              <i className="fa-solid fa-xmark" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="bday-new-poll-actions">
                      {newPollOptions.length < 6 ? (
                        <button
                          type="button"
                          className="bday-add-opt-btn"
                          onClick={() => setNewPollOptions((prev) => [...prev, ''])}
                        >
                          <i className="fa-solid fa-plus" /> Add another option
                        </button>
                      ) : (
                        <span />
                      )}
                      <button
                        type="submit"
                        className="bday-small-send-btn"
                        disabled={creatingPoll}
                        style={{ height: '36px' }}
                      >
                        {creatingPoll ? 'Publishing...' : 'Publish Poll'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Full List of All Polls & All Options */}
                <div className="bday-all-polls-list">
                  {filteredModalPolls.map((poll) => {
                    const chosenIdx = getChosenIndex(poll);
                    const votedCurrent = poll.hasVoted && poll.myOptionIndex === chosenIdx;

                    return (
                      <article key={poll.id} className="bday-full-poll-card">
                        <div className="bday-full-poll-meta">
                          <span className="bday-poll-tag">{poll.category || 'POLL'}</span>
                          <span className="bday-full-poll-by">
                            {poll.createdBy || 'Community'} &bull; {poll.daysLeft || 3} days left
                          </span>
                        </div>

                        {poll.headlineContext && (
                          <p className="bday-full-poll-context">
                            <i className="fa-regular fa-newspaper" /> {poll.headlineContext}
                          </p>
                        )}

                        <h4 className="bday-full-poll-question">{poll.question}</h4>

                        <div className="bday-full-poll-options">
                          {(poll.options || []).map((opt, idx) => {
                            const optIdx = typeof opt.index === 'number' ? opt.index : idx;
                            const pct = typeof opt.percentage === 'number' ? opt.percentage : 0;
                            const isSelected = chosenIdx === optIdx;
                            const isMySavedVote = poll.myOptionIndex === optIdx;

                            return (
                              <button
                                key={`${poll.id}-full-${optIdx}`}
                                type="button"
                                className={`bday-full-poll-opt ${isSelected ? 'is-selected' : ''} ${
                                  isMySavedVote ? 'is-voted' : ''
                                }`}
                                onClick={() => {
                                  handleSelectOption(poll, optIdx);
                                  handleCastVote(poll, optIdx);
                                }}
                              >
                                <span
                                  className="bday-full-poll-opt-fill"
                                  style={{ width: `${pct}%` }}
                                  aria-hidden="true"
                                />
                                <div className="bday-full-poll-opt-content">
                                  <span className="bday-full-poll-opt-left">
                                    <span
                                      className={`bday-poll-radio ${isSelected ? 'checked' : ''}`}
                                    />
                                    <span className="bday-full-poll-opt-text">{opt.label}</span>
                                  </span>
                                  <span className="bday-full-poll-opt-stats">
                                    <small>{(opt.votes || 0).toLocaleString()}</small>
                                    <strong>{pct}%</strong>
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        <div className="bday-full-poll-footer">
                          <span>{(poll.totalVotes || 0).toLocaleString()} total votes</span>
                          <button
                            type="button"
                            className="bday-poll-vote-btn"
                            disabled={votingPollId === poll.id}
                            onClick={() => handleCastVote(poll)}
                          >
                            {votingPollId === poll.id
                              ? 'Voting...'
                              : votedCurrent
                              ? 'Voted ✓'
                              : 'Vote'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
