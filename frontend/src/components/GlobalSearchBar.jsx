import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { searchUsers } from '../api/userApi';
import { getPosts } from '../api/postApi';
import { getLiveNews, sanitizeArticle } from '../api/newsApi';
import { getRealFootballScores } from '../api/footballApi';
import { startConversation } from '../api/conversationApi';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';

const APP_DESTINATIONS = [
  { id: 'app-home', title: 'Community Feed & Mutual Walls', subtitle: 'View friends posts, mutual walls & live updates', icon: 'fa-solid fa-house', path: '/home', keywords: 'home feed wall posts mutual activity' },
  { id: 'app-birthdays', title: 'Friend Birthdays', subtitle: 'Celebrate mutual friends having birthdays today', icon: 'fa-solid fa-cake-candles', path: '/home', keywords: 'birthday birthdays wish cake party' },
  { id: 'app-friends', title: 'Friends & Messages', subtitle: 'Manage friend requests, friends list & chats', icon: 'fa-solid fa-user-group', path: '/friends', keywords: 'friends requests messages chats dm contacts' },
  { id: 'app-calls', title: 'Voice & Video Calls', subtitle: 'Call history and start live dual-view calls', icon: 'fa-solid fa-video', path: '/calls', keywords: 'calls video voice audio dual screen' },
  { id: 'app-scores', title: 'GioStexScore — Live Football Scores', subtitle: 'Live scores, fixtures, tables & stats', icon: 'fa-solid fa-futbol', action: 'scores', keywords: 'score scores football soccer match live goals league giostexscore' },
  { id: 'app-news', title: 'Breaking Live News', subtitle: 'Latest country & world headlines', icon: 'fa-solid fa-newspaper', path: '/home', keywords: 'news headlines world breaking updates' },
  { id: 'app-weather', title: 'Weather & Forecast', subtitle: 'Live current-location weather conditions', icon: 'fa-solid fa-cloud-sun', action: 'weather', keywords: 'weather forecast rain temperature sun climate wind' },
  { id: 'app-ai', title: 'GioAI Assistant', subtitle: 'Ask questions, get answers & translations', icon: 'fa-solid fa-wand-magic-sparkles', action: 'ai', keywords: 'ai gioai assistant ask question help translate' },
  { id: 'app-voice', title: 'Voice Translator', subtitle: 'Real-time spoken voice translation', icon: 'fa-solid fa-microphone-lines', action: 'voice', keywords: 'voice speech translator speak translate language' },
  { id: 'app-community', title: 'Global Community & Languages', subtitle: 'Connect worldwide across languages', icon: 'fa-solid fa-globe', action: 'community', keywords: 'global community languages world connect' },
  { id: 'app-qr', title: 'QR Invite & Instant Room', subtitle: 'Share QR code to connect instantly', icon: 'fa-solid fa-qrcode', action: 'qr', keywords: 'qr code invite scan room share' },
  { id: 'app-settings', title: 'Settings & Profile', subtitle: 'Edit profile, birthday, language, password & theme', icon: 'fa-solid fa-gear', path: '/settings', keywords: 'settings profile edit birthday password language account theme' },
  { id: 'app-about', title: 'About GioStex & Legal Center', subtitle: 'Privacy, Terms, Cookies & Ad Choices', icon: 'fa-solid fa-shield-halved', path: '/legal', keywords: 'about legal privacy terms cookies ad choices help' },
];

export default function GlobalSearchBar({
  user,
  weather,
  formatTemp,
  mobileOpen = false,
  onCloseMobile,
  onOpenWeather,
  onOpenLiveScores,
  onOpenGioAi,
  onOpenGlobalCommunity,
  onOpenVoiceTranslate,
  onOpenQR,
  onSelectUserProfile,
}) {
  const navigate = useNavigate();
  const conversations = useSelector((state) => state.chat?.conversations || {});
  const myId = user?.userId || user?.id;

  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeCat, setActiveCat] = useState('all'); // 'all' | 'friends' | 'scores' | 'news' | 'posts' | 'app'
  const [loadingRemote, setLoadingRemote] = useState(false);

  const [remoteUsers, setRemoteUsers] = useState([]);
  const [cachedPosts, setCachedPosts] = useState([]);
  const [cachedNews, setCachedNews] = useState([]);
  const [cachedScores, setCachedScores] = useState([]);
  const dataLoadedAtRef = useRef(0);
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Focus input automatically when opened on mobile
  useEffect(() => {
    if (mobileOpen) {
      setIsOpen(true);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [mobileOpen]);

  // Preload/refresh shared app feeds (posts, news, live scores) when search opens
  const ensureAppDataLoaded = async () => {
    const now = Date.now();
    if (now - dataLoadedAtRef.current < 30000 && (cachedPosts.length || cachedNews.length || cachedScores.length)) {
      return;
    }
    dataLoadedAtRef.current = now;
    try {
      const [postsRes, newsRes, scoresRes] = await Promise.allSettled([
        getPosts(),
        getLiveNews('all', 'ALL', false),
        getRealFootballScores('today', false),
      ]);
      if (postsRes.status === 'fulfilled' && Array.isArray(postsRes.value)) {
        setCachedPosts(postsRes.value);
      }
      if (newsRes.status === 'fulfilled' && Array.isArray(newsRes.value)) {
        setCachedNews(newsRes.value);
      }
      if (scoresRes.status === 'fulfilled' && Array.isArray(scoresRes.value)) {
        setCachedScores(scoresRes.value);
      }
    } catch {}
  };

  // Debounced backend user search
  useEffect(() => {
    const trimmed = query.trim();
    if (!isOpen || trimmed.length < 2) {
      setRemoteUsers([]);
      setLoadingRemote(false);
      return undefined;
    }
    let cancelled = false;
    setLoadingRemote(true);
    const timer = setTimeout(async () => {
      try {
        const list = await searchUsers(trimmed);
        if (!cancelled) {
          setRemoteUsers(Array.isArray(list) ? list : []);
        }
      } catch {
        if (!cancelled) setRemoteUsers([]);
      } finally {
        if (!cancelled) setLoadingRemote(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, isOpen]);

  const trimmedQuery = query.trim();
  const qLower = trimmedQuery.toLowerCase();

  // Merge local conversation friends + remote search users
  const matchedPeople = useMemo(() => {
    const map = new Map();
    const convValues = Object.values(conversations || {});
    convValues.forEach((c) => {
      const other = c?.otherUser;
      if (!other || !other.id) return;
      if (myId != null && String(other.id) === String(myId)) return;
      map.set(String(other.id), {
        ...other,
        _relStatus: c.status,
      });
    });
    remoteUsers.forEach((u) => {
      if (!u || !u.id) return;
      if (myId != null && String(u.id) === String(myId)) return;
      const existing = map.get(String(u.id));
      map.set(String(u.id), {
        ...u,
        _relStatus: existing?._relStatus || null,
        _matchedRemote: true,
      });
    });

    const all = Array.from(map.values());
    if (!qLower) {
      return all.filter((u) => u._relStatus === 'ACCEPTED').slice(0, 4);
    }
    return all
      .filter((u) => {
        if (u._matchedRemote) return true;
        const dn = (u.displayName || '').toLowerCase();
        const un = (u.username || '').toLowerCase();
        const em = (u.email || '').toLowerCase();
        const bio = (u.bio || '').toLowerCase();
        return dn.includes(qLower) || un.includes(qLower) || em.includes(qLower) || bio.includes(qLower);
      })
      .slice(0, 8);
  }, [conversations, remoteUsers, qLower, myId]);

  const matchedScores = useMemo(() => {
    if (!qLower) {
      return cachedScores.filter((m) => m?.isLive).slice(0, 3);
    }
    const isGenericScoreQuery =
      qLower === 'score' ||
      qLower === 'scores' ||
      qLower === 'live' ||
      qLower === 'football' ||
      qLower === 'match' ||
      qLower === 'matches';
    return cachedScores
      .filter((m) => {
        if (!m) return false;
        if (isGenericScoreQuery) return true;
        const hay = `${m.homeTeam || ''} ${m.awayTeam || ''} ${m.league || ''} ${m.leagueCountry || ''} ${m.status || ''}`.toLowerCase();
        return hay.includes(qLower);
      })
      .slice(0, 5);
  }, [cachedScores, qLower]);

  const matchedNews = useMemo(() => {
    const cleanCached = cachedNews.map(sanitizeArticle);
    if (!qLower) {
      return cleanCached.slice(0, 3);
    }
    const isGenericNews = qLower === 'news' || qLower === 'headlines';
    return cleanCached
      .filter((n) => {
        if (!n) return false;
        if (isGenericNews) return true;
        const hay = `${n.title || ''} ${n.summary || ''} ${n.source || ''} ${n.category || ''} ${n.country || ''}`.toLowerCase();
        return hay.includes(qLower);
      })
      .slice(0, 5);
  }, [cachedNews, qLower]);

  const matchedPosts = useMemo(() => {
    if (!qLower) return [];
    return cachedPosts
      .filter((p) => {
        if (!p) return false;
        const hay = `${p.content || ''} ${p.displayName || ''} ${p.username || ''} ${p.targetUsername || ''} ${p.targetDisplayName || ''}`.toLowerCase();
        return hay.includes(qLower);
      })
      .slice(0, 4);
  }, [cachedPosts, qLower]);

  const matchedWeather = useMemo(() => {
    if (!weather) return null;
    if (!qLower) return weather;
    const hay = `${weather.cityName || ''} ${weather.conditionText || ''} weather forecast temp temperature rain sun wind climate`.toLowerCase();
    return hay.includes(qLower) ? weather : null;
  }, [weather, qLower]);

  const matchedAppItems = useMemo(() => {
    if (!qLower) return APP_DESTINATIONS.slice(0, 4);
    return APP_DESTINATIONS.filter((item) => {
      const hay = `${item.title} ${item.subtitle} ${item.keywords}`.toLowerCase();
      return hay.includes(qLower);
    }).slice(0, 5);
  }, [qLower]);

  const closeAll = () => {
    setIsOpen(false);
    if (onCloseMobile) onCloseMobile();
  };

  const handleOpenAppDestination = (item) => {
    closeAll();
    if (item.path) {
      navigate(item.path);
      return;
    }
    switch (item.action) {
      case 'scores':
        onOpenLiveScores?.(trimmedQuery, null);
        break;
      case 'weather':
        onOpenWeather?.();
        break;
      case 'ai':
        onOpenGioAi?.(trimmedQuery);
        break;
      case 'voice':
        onOpenVoiceTranslate?.();
        break;
      case 'community':
        onOpenGlobalCommunity?.();
        break;
      case 'qr':
        onOpenQR?.();
        break;
      default:
        break;
    }
  };

  const handleOpenPerson = (person) => {
    closeAll();
    if (onSelectUserProfile) {
      onSelectUserProfile(person);
    } else {
      navigate('/friends?search=' + encodeURIComponent(person.username || person.displayName || ''));
    }
  };

  const handleMessagePerson = async (person, e) => {
    e.stopPropagation();
    closeAll();
    try {
      const conv = await startConversation(person.id);
      if (conv?.conversationId) {
        navigate(`/chat/${conv.conversationId}`, { state: { friend: person } });
        return;
      }
    } catch {}
    navigate('/friends?search=' + encodeURIComponent(person.username || ''));
  };

  const handleOpenNewsOnPage = (article) => {
    closeAll();
    const detail = { article: article || null, query: trimmedQuery };
    navigate('/home', {
      state: { openNews: true, newsArticle: article || null, newsQuery: trimmedQuery },
    });
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('giochat-open-news', { detail }));
    }, 30);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!trimmedQuery) return;
    if (matchedPeople.length > 0 && (activeCat === 'all' || activeCat === 'friends')) {
      handleOpenPerson(matchedPeople[0]);
      return;
    }
    if (matchedScores.length > 0 && (activeCat === 'all' || activeCat === 'scores')) {
      closeAll();
      onOpenLiveScores?.(trimmedQuery, matchedScores[0]);
      return;
    }
    if (matchedNews.length > 0 && (activeCat === 'all' || activeCat === 'news')) {
      handleOpenNewsOnPage(matchedNews[0]);
      return;
    }
    if (matchedAppItems.length > 0) {
      handleOpenAppDestination(matchedAppItems[0]);
      return;
    }
    closeAll();
    navigate('/friends?search=' + encodeURIComponent(trimmedQuery));
  };

  const showSection = (cat) => activeCat === 'all' || activeCat === cat;

  const hasAnyResults =
    (showSection('friends') && matchedPeople.length > 0) ||
    (showSection('scores') && matchedScores.length > 0) ||
    (showSection('news') && matchedNews.length > 0) ||
    (showSection('posts') && matchedPosts.length > 0) ||
    (showSection('app') && (matchedWeather || matchedAppItems.length > 0)) ||
    trimmedQuery.length >= 2;

  return (
    <div className={`fb-global-search-wrap ${mobileOpen ? 'is-mobile-open' : ''}`} ref={containerRef}>
      <form className="fb-search-form" onSubmit={handleSubmit}>
        <i className="fa-solid fa-magnifying-glass fb-search-icon" />
        <input
          ref={inputRef}
          type="text"
          className="fb-search-input"
          placeholder="Search friends (name, email), news, scores..."
          value={query}
          onFocus={() => {
            setIsOpen(true);
            ensureAppDataLoaded();
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            ensureAppDataLoaded();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') closeAll();
          }}
          aria-label="Search friends, news, scores and app features"
        />
        {(query || mobileOpen) && (
          <button
            type="button"
            className="fb-search-clear-btn"
            onClick={() => {
              if (query) {
                setQuery('');
                inputRef.current?.focus();
              } else {
                closeAll();
              }
            }}
            aria-label="Clear search"
          >
            <i className="fa-solid fa-xmark" />
          </button>
        )}
      </form>

      {isOpen && (
        <div className="fb-global-search-dropdown" role="listbox" aria-label="Search results">
          <div className="fb-search-tabs">
            {[
              { id: 'all', label: 'All' },
              { id: 'friends', label: `Friends${matchedPeople.length ? ` (${matchedPeople.length})` : ''}` },
              { id: 'scores', label: `Scores${matchedScores.length ? ` (${matchedScores.length})` : ''}` },
              { id: 'news', label: `News${matchedNews.length ? ` (${matchedNews.length})` : ''}` },
              { id: 'posts', label: `Posts${matchedPosts.length ? ` (${matchedPosts.length})` : ''}` },
              { id: 'app', label: 'App' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`fb-search-tab-pill ${activeCat === tab.id ? 'active' : ''}`}
                onClick={() => setActiveCat(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="fb-search-results-scroll">
            {loadingRemote && trimmedQuery.length >= 2 && (
              <div className="fb-search-loading">
                <i className="fa-solid fa-circle-notch fa-spin" /> Searching GioStex...
              </div>
            )}

            {/* 1. Friends & People */}
            {showSection('friends') && matchedPeople.length > 0 && (
              <div className="fb-search-section">
                <div className="fb-search-section-title">
                  <i className="fa-solid fa-user-group" /> Friends &amp; People
                </div>
                {matchedPeople.map((person) => {
                  const pName = person.displayName || person.username;
                  return (
                    <div
                      key={person.id}
                      className="fb-search-result-row"
                      role="option"
                      tabIndex={0}
                      onClick={() => handleOpenPerson(person)}
                      onKeyDown={(e) => e.key === 'Enter' && handleOpenPerson(person)}
                    >
                      <img
                        src={resolveAvatarUrl(person.avatarUrl, pName)}
                        alt={pName}
                        className="fb-search-row-avatar"
                        onError={(e) => handleAvatarError(e, pName)}
                      />
                      <div className="fb-search-row-body">
                        <div className="fb-search-row-title">{pName}</div>
                        <div className="fb-search-row-sub">
                          @{person.username}
                          {person._relStatus === 'ACCEPTED' ? ' • Friend' : person._relStatus === 'PENDING' ? ' • Pending' : ''}
                        </div>
                      </div>
                      {person._relStatus === 'ACCEPTED' && (
                        <button
                          type="button"
                          className="fb-search-row-action"
                          onClick={(e) => handleMessagePerson(person, e)}
                          title={`Message @${person.username}`}
                        >
                          <i className="fa-solid fa-paper-plane" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 2. Live Scores */}
            {showSection('scores') && matchedScores.length > 0 && (
              <div className="fb-search-section">
                <div className="fb-search-section-title">
                  <i className="fa-solid fa-futbol" /> GioStexScore — Matches
                </div>
                {matchedScores.map((match) => (
                  <button
                    key={match.id}
                    type="button"
                    className="fb-search-result-row"
                    onClick={() => {
                      closeAll();
                      onOpenLiveScores?.(trimmedQuery, match);
                    }}
                  >
                    <div className={`fb-search-score-badge ${match.isLive ? 'is-live' : ''}`}>
                      {match.homeScore ?? '-'} : {match.awayScore ?? '-'}
                    </div>
                    <div className="fb-search-row-body">
                      <div className="fb-search-row-title">
                        {match.homeTeam} vs {match.awayTeam}
                      </div>
                      <div className="fb-search-row-sub">
                        {match.leagueFlag || '⚽'} {match.league || 'Football'} • {match.status || 'Live'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* 3. Live News */}
            {showSection('news') && matchedNews.length > 0 && (
              <div className="fb-search-section">
                <div className="fb-search-section-title">
                  <i className="fa-solid fa-newspaper" /> Live News &amp; Headlines
                </div>
                {matchedNews.map((art) => (
                  <div
                    key={art.id}
                    className="fb-search-result-row"
                    role="option"
                    tabIndex={0}
                    onClick={() => handleOpenNewsOnPage(art)}
                    onKeyDown={(e) => e.key === 'Enter' && handleOpenNewsOnPage(art)}
                  >
                    <div className="fb-search-row-icon">
                      <span>{art.sourceLogo || '📰'}</span>
                    </div>
                    <div className="fb-search-row-body">
                      <div className="fb-search-row-title">{art.title}</div>
                      <div className="fb-search-row-sub">
                        {art.source} • {art.category || art.country || 'World'} {art.timeAgo ? `• ${art.timeAgo}` : ''}
                      </div>
                    </div>
                    {art.url ? (
                      <a
                        href={art.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="fb-search-readmore-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          closeAll();
                        }}
                        title={`Read full article on ${art.source || 'source site'}`}
                      >
                        <span>Read more</span>
                        <i className="fa-solid fa-arrow-right" />
                      </a>
                    ) : (
                      <span className="fb-search-readmore-btn">
                        <span>View</span>
                        <i className="fa-solid fa-arrow-right" />
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* 4. Wall Posts & Activities */}
            {showSection('posts') && matchedPosts.length > 0 && (
              <div className="fb-search-section">
                <div className="fb-search-section-title">
                  <i className="fa-solid fa-note-sticky" /> Wall Posts &amp; Activities
                </div>
                {matchedPosts.map((post) => {
                  const pAuthor = post.displayName || post.username || 'Friend';
                  return (
                    <button
                      key={post.id}
                      type="button"
                      className="fb-search-result-row"
                      onClick={() => {
                        closeAll();
                        navigate('/home');
                      }}
                    >
                      <img
                        src={resolveAvatarUrl(post.avatarUrl, pAuthor)}
                        alt={pAuthor}
                        className="fb-search-row-avatar"
                        onError={(e) => handleAvatarError(e, pAuthor)}
                      />
                      <div className="fb-search-row-body">
                        <div className="fb-search-row-title">
                          {pAuthor}
                          {post.targetUsername ? ` ▸ @${post.targetUsername}` : ''}
                        </div>
                        <div className="fb-search-row-sub">
                          {(post.content || '').slice(0, 85)}
                          {(post.content || '').length > 85 ? '…' : ''}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 5. Weather + App Features & Pages */}
            {showSection('app') && (matchedWeather || matchedAppItems.length > 0) && (
              <div className="fb-search-section">
                <div className="fb-search-section-title">
                  <i className="fa-solid fa-compass" /> App Features &amp; Info
                </div>
                {matchedWeather && (
                  <button
                    type="button"
                    className="fb-search-result-row"
                    onClick={() => {
                      closeAll();
                      onOpenWeather?.();
                    }}
                  >
                    <div className="fb-search-row-icon">
                      <i
                        className={matchedWeather.conditionIcon || 'fa-solid fa-cloud-sun'}
                        style={{ color: matchedWeather.conditionColor || '#f59e0b' }}
                      />
                    </div>
                    <div className="fb-search-row-body">
                      <div className="fb-search-row-title">
                        Weather in {matchedWeather.cityName} ({formatTemp ? formatTemp(matchedWeather.temperature) : `${matchedWeather.temperature}°`})
                      </div>
                      <div className="fb-search-row-sub">
                        {matchedWeather.conditionText || 'Live current location forecast'}
                      </div>
                    </div>
                  </button>
                )}
                {matchedAppItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="fb-search-result-row"
                    onClick={() => handleOpenAppDestination(item)}
                  >
                    <div className="fb-search-row-icon">
                      <i className={item.icon} />
                    </div>
                    <div className="fb-search-row-body">
                      <div className="fb-search-row-title">{item.title}</div>
                      <div className="fb-search-row-sub">{item.subtitle}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* 6. Ask GioAI Shortcut */}
            {trimmedQuery.length >= 2 && (
              <button
                type="button"
                className="fb-search-ai-cta"
                onClick={() => {
                  closeAll();
                  onOpenGioAi?.(trimmedQuery);
                }}
              >
                <i className="fa-solid fa-wand-magic-sparkles" />
                <span>Ask GioAI about &ldquo;{trimmedQuery}&rdquo;</span>
                <i className="fa-solid fa-chevron-right" style={{ marginLeft: 'auto', opacity: 0.7 }} />
              </button>
            )}

            {!hasAnyResults && (
              <div className="fb-search-empty">
                No results found. Try a friend&apos;s name, match, headline, or &ldquo;weather&rdquo;.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
