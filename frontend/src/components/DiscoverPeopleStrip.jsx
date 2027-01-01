import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { discoverUsers } from '../api/userApi';
import {
  sendFriendRequest,
  acceptChatRequest,
  cancelChatRequest,
} from '../api/conversationApi';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';
import { formatJoinedDate } from '../utils/timeAgo';
import { getLanguageInfo } from '../utils/languages';
import { isFriendDeleted, unmarkFriendDeleted } from '../utils/deletedFriends';

/**
 * Facebook / Telegram-style Open Registered People Discovery:
 * - Shows open registered GioStex users (newest registered first) with Avatar, Name,
 *   a short "About" snippet (bio or language + joined date + mutual friends), View Profile, and Add Friend.
 * - When `autoHideOnBrowse` is true (on Home feed), smoothly collapses/fades off the screen
 *   as soon as the user scrolls down to browse posts & news, or when dismissed via `×`.
 */
export default function DiscoverPeopleStrip({
  currentUser,
  variant = 'rail', // 'rail' | 'grid' | 'compact-list'
  autoHideOnBrowse = false,
  onSelectProfile,
  onSeeAll,
}) {
  const navigate = useNavigate();
  const currentUserId = currentUser?.userId || currentUser?.id;
  const onlineIds = useSelector((state) => state.presence?.onlineIds || []);
  const userStatuses = useSelector((state) => state.presence?.userStatuses || {});

  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyIds, setBusyIds] = useState({});
  const [rotationOffset, setRotationOffset] = useState(0);
  const [dismissedIds, setDismissedIds] = useState(() => {
    try {
      const raw = sessionStorage.getItem('gio_dismissed_discover_ids');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [stripDismissed, setStripDismissed] = useState(() => {
    if (!autoHideOnBrowse) return false;
    try {
      return sessionStorage.getItem('gio_discover_strip_hidden') === '1';
    } catch {
      return false;
    }
  });
  const [hiddenByBrowseScroll, setHiddenByBrowseScroll] = useState(false);

  const loadDiscoverPeople = useCallback(async () => {
    if (!currentUserId) return;
    try {
      const list = await discoverUsers({ includeFriends: false, limit: 36 });
      if (Array.isArray(list)) {
        setPeople(
          list.filter((u) => {
            const uid = u?.id || u?.userId;
            if (!uid || String(uid) === String(currentUserId)) return false;
            if (isFriendDeleted(u)) return false;
            return u.relationshipStatus !== 'ACCEPTED';
          })
        );
      }
    } catch (err) {
      console.warn('Discover people fetch skipped:', err?.message);
    } finally {
      setLoading(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    loadDiscoverPeople();
  }, [loadDiscoverPeople]);

  useEffect(() => {
    if (variant !== 'sidebar') return undefined;
    const refreshTimer = setInterval(() => {
      setRotationOffset((offset) => offset + 2);
      loadDiscoverPeople();
    }, 5 * 60 * 1000);
    return () => clearInterval(refreshTimer);
  }, [loadDiscoverPeople, variant]);

  // Listen for brand-new registrations in real time + friendship changes
  useEffect(() => {
    const onNewUser = (e) => {
      const newMember = e?.detail;
      if (!newMember?.id || String(newMember.id) === String(currentUserId)) return;
      setPeople((prev) => {
        if (prev.some((p) => String(p.id) === String(newMember.id))) return prev;
        return [{ ...newMember, newMember: true, relationshipStatus: 'NONE' }, ...prev];
      });
      // Gently reveal strip if user is near top when someone new registers
      if ((window.scrollY || 0) < 100) {
        setStripDismissed(false);
      }
    };

    const onConvUpdated = () => {
      loadDiscoverPeople();
    };

    window.addEventListener('giochat-new-user-registered', onNewUser);
    window.addEventListener('giochat-conversations-updated', onConvUpdated);
    return () => {
      window.removeEventListener('giochat-new-user-registered', onNewUser);
      window.removeEventListener('giochat-conversations-updated', onConvUpdated);
    };
  }, [currentUserId, loadDiscoverPeople]);

  // Smoothly go off screen when the user scrolls/browses down the feed
  useEffect(() => {
    if (!autoHideOnBrowse) return undefined;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        if (y > 125) {
          setHiddenByBrowseScroll(true);
        } else if (y < 28) {
          setHiddenByBrowseScroll(false);
        }
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [autoHideOnBrowse]);

  const handleDismissPerson = (e, targetId) => {
    e.stopPropagation();
    const key = String(targetId);
    setDismissedIds((prev) => {
      const next = [...prev, key];
      try {
        sessionStorage.setItem('gio_dismissed_discover_ids', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const handleDismissStrip = () => {
    setStripDismissed(true);
    try {
      sessionStorage.setItem('gio_discover_strip_hidden', '1');
    } catch {}
  };

  const handleOpenProfile = (person) => {
    if (onSelectProfile) {
      onSelectProfile(person);
    } else {
      window.dispatchEvent(
        new CustomEvent('giochat-open-user-profile', { detail: { user: person } })
      );
    }
  };

  const handleAddFriend = async (e, person) => {
    e.stopPropagation();
    const pid = person.id || person.userId;
    if (!pid || busyIds[pid]) return;
    setBusyIds((prev) => ({ ...prev, [pid]: true }));
    try {
      unmarkFriendDeleted(pid, person.username);
      const res = await sendFriendRequest(pid);
      const nextStatus = res?.status === 'ACCEPTED' ? 'ACCEPTED' : 'PENDING_SENT';
      setPeople((prev) =>
        prev.map((p) =>
          String(p.id) === String(pid)
            ? {
                ...p,
                relationshipStatus: nextStatus,
                conversationId: res?.conversationId || p.conversationId,
              }
            : p
        )
      );
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
    } catch (err) {
      console.error('Could not send friend request:', err);
    } finally {
      setBusyIds((prev) => ({ ...prev, [pid]: false }));
    }
  };

  const handleCancelRequest = async (e, person) => {
    e.stopPropagation();
    const pid = person.id || person.userId;
    if (!pid || !person.conversationId || busyIds[pid]) return;
    setBusyIds((prev) => ({ ...prev, [pid]: true }));
    try {
      await cancelChatRequest(person.conversationId);
      setPeople((prev) =>
        prev.map((p) =>
          String(p.id) === String(pid) ? { ...p, relationshipStatus: 'NONE' } : p
        )
      );
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
    } catch (err) {
      console.error('Could not cancel friend request:', err);
    } finally {
      setBusyIds((prev) => ({ ...prev, [pid]: false }));
    }
  };

  const handleConfirmIncoming = async (e, person) => {
    e.stopPropagation();
    const pid = person.id || person.userId;
    if (!pid || !person.conversationId || busyIds[pid]) return;
    setBusyIds((prev) => ({ ...prev, [pid]: true }));
    try {
      await acceptChatRequest(person.conversationId);
      setPeople((prev) =>
        prev.map((p) =>
          String(p.id) === String(pid) ? { ...p, relationshipStatus: 'ACCEPTED' } : p
        )
      );
      window.dispatchEvent(new CustomEvent('giochat-conversations-updated'));
    } catch (err) {
      console.error('Could not confirm friend request:', err);
    } finally {
      setBusyIds((prev) => ({ ...prev, [pid]: false }));
    }
  };

  const visiblePeople = useMemo(
    () => people.filter((p) => !dismissedIds.includes(String(p.id || p.userId))),
    [people, dismissedIds]
  );

  const buildAboutLine = (person) => {
    const cleanBio = person?.bio && String(person.bio).trim();
    if (cleanBio) return cleanBio;
    const lang = getLanguageInfo(person?.preferredLanguage || 'en');
    const mutual = Number(person?.mutualFriendsCount || 0);
    if (mutual > 0) {
      return `${mutual} mutual ${mutual === 1 ? 'friend' : 'friends'} · Speaks ${lang.name}`;
    }
    const joined = person?.createdAt ? formatJoinedDate(person.createdAt) : 'Member on GioStex';
    return `Speaks ${lang.name} · ${joined}`;
  };

  if (loading && visiblePeople.length === 0) {
    return null;
  }

  if (visiblePeople.length === 0) {
    if (variant === 'grid') {
      return (
        <div className="gio-discover-empty">
          <i className="fa-solid fa-user-check" />
          <h3>You&apos;re connected with everyone here</h3>
          <p>When new people register on GioStex, their profiles appear right here so you can connect.</p>
        </div>
      );
    }
    return null;
  }

  if (autoHideOnBrowse && stripDismissed) {
    return null;
  }

  if (variant === 'sidebar') {
    const suggestionCount = Math.min(2, visiblePeople.length);
    const suggestions = Array.from({ length: suggestionCount }, (_, index) => {
      return visiblePeople[(rotationOffset + index) % visiblePeople.length];
    });

    return (
      <section className="gio-discover-sidebar" aria-label="New people to connect with">
        <div className="gio-discover-sidebar-header">
          <div>
            <h3>New people</h3>
            <p>Fresh suggestions · rotates every 5 min</p>
          </div>
          <i className="fa-solid fa-user-plus" aria-hidden="true" />
        </div>
        <div className="gio-discover-sidebar-list">
          {suggestions.map((person) => {
            const pid = person.id || person.userId;
            const name = person.displayName || person.username || 'Member';
            const relationship = person.relationshipStatus || 'NONE';
            const isBusy = Boolean(busyIds[pid]);

            return (
              <article className="gio-discover-sidebar-person" key={pid}>
                <button
                  type="button"
                  className="gio-discover-sidebar-profile"
                  onClick={() => handleOpenProfile(person)}
                  aria-label={`View ${name}'s profile`}
                >
                  <img
                    src={resolveAvatarUrl(person.avatarUrl, name)}
                    alt=""
                    onError={(e) => handleAvatarError(e, name)}
                  />
                  <span className="gio-discover-sidebar-identity">
                    <strong>{name}</strong>
                    <small>@{person.username}</small>
                  </span>
                  {person.newMember && <span className="gio-discover-sidebar-new">NEW</span>}
                </button>
                {relationship === 'NONE' && (
                  <button
                    type="button"
                    className="gio-discover-sidebar-add"
                    disabled={isBusy}
                    onClick={(e) => handleAddFriend(e, person)}
                    aria-label={`Send friend request to ${name}`}
                  >
                    <i className={`fa-solid ${isBusy ? 'fa-spinner fa-spin' : 'fa-user-plus'}`} />
                  </button>
                )}
                {relationship === 'PENDING_SENT' && (
                  <span className="gio-discover-sidebar-status">Requested</span>
                )}
                {relationship === 'PENDING_RECEIVED' && (
                  <button
                    type="button"
                    className="gio-discover-sidebar-add"
                    disabled={isBusy}
                    onClick={(e) => handleConfirmIncoming(e, person)}
                    aria-label={`Accept friend request from ${name}`}
                  >
                    <i className={`fa-solid ${isBusy ? 'fa-spinner fa-spin' : 'fa-check'}`} />
                  </button>
                )}
              </article>
            );
          })}
        </div>
        <button
          type="button"
          className="gio-discover-sidebar-see-all"
          onClick={() => navigate('/friends?tab=discover')}
        >
          Explore people <i className="fa-solid fa-arrow-right" aria-hidden="true" />
        </button>
      </section>
    );
  }

  // Compact dropdown / quick list inside search focus
  if (variant === 'compact-list') {
    return (
      <div className="gio-discover-compact-popover">
        <div className="gio-discover-compact-head">
          <span>People on GioStex</span>
          <small>Tap to view profile or add friend</small>
        </div>
        {visiblePeople.slice(0, 6).map((person) => {
          const pid = person.id || person.userId;
          const name = person.displayName || person.username || 'Member';
          const rel = person.relationshipStatus || 'NONE';
          const isBusy = Boolean(busyIds[pid]);
          return (
            <div
              key={pid}
              className="gio-discover-compact-row"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleOpenProfile(person)}
            >
              <img
                src={resolveAvatarUrl(person.avatarUrl, name)}
                alt={name}
                className="gio-discover-compact-avatar"
                onError={(e) => handleAvatarError(e, name)}
              />
              <div className="gio-discover-compact-info">
                <div className="gio-discover-compact-name">
                  <strong>{name}</strong>
                  <span>@{person.username}</span>
                  {person.newMember && <em className="gio-new-tag">NEW</em>}
                </div>
                <p className="gio-discover-compact-about">{buildAboutLine(person)}</p>
              </div>
              {rel === 'NONE' && (
                <button
                  type="button"
                  className="gio-discover-mini-add"
                  disabled={isBusy}
                  onClick={(e) => handleAddFriend(e, person)}
                >
                  <i className="fa-solid fa-user-plus" /> Add
                </button>
              )}
              {rel === 'PENDING_SENT' && (
                <span className="gio-discover-mini-sent">Sent ✓</span>
              )}
              {rel === 'PENDING_RECEIVED' && (
                <button
                  type="button"
                  className="gio-discover-mini-add is-confirm"
                  disabled={isBusy}
                  onClick={(e) => handleConfirmIncoming(e, person)}
                >
                  Confirm
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <section
      className={`gio-discover-people-box is-${variant} ${
        autoHideOnBrowse && hiddenByBrowseScroll ? 'is-offscreen-browsing' : ''
      }`}
      aria-label="People on GioStex"
    >
      <header className="gio-discover-header">
        <div className="gio-discover-title-group">
          <span className="gio-discover-icon">
            <i className="fa-solid fa-user-plus" />
          </span>
          <div>
            <h3>People on GioStex</h3>
            <p>Tap anyone to view their profile &amp; send a friend request</p>
          </div>
        </div>

        <div className="gio-discover-header-actions">
          {variant === 'rail' && (
            <button
              type="button"
              className="gio-discover-see-all"
              onClick={() => (onSeeAll ? onSeeAll() : navigate('/friends?tab=discover'))}
            >
              See all
            </button>
          )}
          {autoHideOnBrowse && (
            <button
              type="button"
              className="gio-discover-hide-btn"
              onClick={handleDismissStrip}
              title="Hide from feed"
              aria-label="Hide people suggestions"
            >
              <i className="fa-solid fa-xmark" />
            </button>
          )}
        </div>
      </header>

      <div className={variant === 'grid' ? 'gio-discover-grid' : 'gio-discover-rail'}>
        {visiblePeople.map((person) => {
          const pid = person.id || person.userId;
          const name = person.displayName || person.username || 'Member';
          const presence = userStatuses[String(pid)] || {};
          const isOnline =
            presence.online ?? onlineIds.some((id) => String(id) === String(pid));
          const rel = person.relationshipStatus || 'NONE';
          const isBusy = Boolean(busyIds[pid]);
          const aboutLine = buildAboutLine(person);
          const mutualCount = Number(person.mutualFriendsCount || 0);

          return (
            <article
              key={pid}
              className="gio-discover-card"
              onClick={() => handleOpenProfile(person)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleOpenProfile(person);
                }
              }}
            >
              <button
                type="button"
                className="gio-discover-card-dismiss"
                onClick={(e) => handleDismissPerson(e, pid)}
                title="Dismiss"
                aria-label={`Dismiss ${name}`}
              >
                <i className="fa-solid fa-xmark" />
              </button>

              <div className="gio-discover-avatar-wrap">
                <img
                  src={resolveAvatarUrl(person.avatarUrl, name)}
                  alt={name}
                  className="gio-discover-avatar"
                  loading="lazy"
                  onError={(e) => handleAvatarError(e, name)}
                />
                {isOnline && <span className="gio-discover-online-dot" title="Online now" />}
                {person.newMember && <span className="gio-discover-new-badge">New</span>}
              </div>

              <div className="gio-discover-identity">
                <h4 className="gio-discover-name" title={name}>{name}</h4>
                <span className="gio-discover-handle">@{person.username}</span>
                <p className="gio-discover-about" title={aboutLine}>{aboutLine}</p>
                {mutualCount > 0 && person.bio && (
                  <span className="gio-discover-mutual">
                    <i className="fa-solid fa-user-group" /> {mutualCount} mutual
                  </span>
                )}
              </div>

              <div className="gio-discover-actions" onClick={(e) => e.stopPropagation()}>
                {rel === 'NONE' && (
                  <button
                    type="button"
                    className="gio-discover-btn-primary"
                    disabled={isBusy}
                    onClick={(e) => handleAddFriend(e, person)}
                  >
                    <i className="fa-solid fa-user-plus" />
                    <span>{isBusy ? 'Sending...' : 'Add Friend'}</span>
                  </button>
                )}

                {rel === 'PENDING_SENT' && (
                  <button
                    type="button"
                    className="gio-discover-btn-pending"
                    disabled={isBusy}
                    onClick={(e) => handleCancelRequest(e, person)}
                    title="Click to cancel request"
                  >
                    <i className="fa-solid fa-clock" />
                    <span>Requested</span>
                  </button>
                )}

                {rel === 'PENDING_RECEIVED' && (
                  <button
                    type="button"
                    className="gio-discover-btn-confirm"
                    disabled={isBusy}
                    onClick={(e) => handleConfirmIncoming(e, person)}
                  >
                    <i className="fa-solid fa-check" />
                    <span>Confirm</span>
                  </button>
                )}

                {rel === 'ACCEPTED' && (
                  <span className="gio-discover-friends-pill">
                    <i className="fa-solid fa-user-check" /> Friends
                  </span>
                )}

                <button
                  type="button"
                  className="gio-discover-btn-secondary"
                  onClick={() => handleOpenProfile(person)}
                >
                  View Profile
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
