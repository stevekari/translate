import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  getLiveNews,
  NEWS_COUNTRIES,
  NEWS_CATEGORIES,
  sanitizeArticle,
} from '../api/newsApi';
import {
  quickTranslate,
  sendMessageRest,
  getMyConversations,
  startConversation,
} from '../api/conversationApi';
import { isFriendDeleted } from '../utils/deletedFriends';
import { useLanguage } from '../contexts/LanguageContext';
import { resolveBackendUrl } from '../utils/apiBaseUrl';
import LanguagePickerModal from './LanguagePickerModal';
import NewsCard, { NewsCardSkeletonGrid } from './NewsCard';
import NewsReaderModal from './NewsReaderModal';
import NewsAdminModal from './NewsAdminModal';
import { WORLD_LANGUAGES, getLanguageInfo } from '../utils/languages';

const QUICK_EDITIONS = ['ALL', 'GH', 'US', 'GB', 'ES', 'NG', 'FR'];

export default function HomeNewsFeed({
  user,
  hasCommunityPosts = true,
  pinnedArticle = null,
  initialNewsQuery = '',
  initialOpenArticle = null,
  resolvingInitialSlug = false,
  onClearPinnedArticle,
  onReaderClosed,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { language: currentAppLang } = useLanguage();
  const defaultTarget = user?.preferredLanguage || currentAppLang || 'en';

  const [activeCategory, setActiveCategory] = useState('all');
  const [activeCountry, setActiveCountry] = useState(() => {
    const saved = localStorage.getItem('gio_news_country');
    if (!saved || saved === 'WORLD') return 'ALL';
    return saved;
  });
  const [cardAspect, setCardAspect] = useState(() => {
    const saved = localStorage.getItem('gio_news_card_aspect');
    return saved === '4:3' ? '4:3' : '16:9';
  });
  const [targetLang, setTargetLang] = useState(() => {
    const saved = localStorage.getItem('gio_news_target_lang');
    if (saved && WORLD_LANGUAGES.some((l) => l.code === saved)) {
      return saved;
    }
    return defaultTarget;
  });
  const [showNewsLangModal, setShowNewsLangModal] = useState(false);
  const [autoTranslate, setAutoTranslate] = useState(() => {
    return localStorage.getItem('gio_news_auto_translate') === 'true';
  });

  useEffect(() => {
    const preferred = user?.preferredLanguage || currentAppLang || 'en';
    setTargetLang(preferred);
  }, [user?.preferredLanguage, currentAppLang]);

  const [newsList, setNewsList] = useState([]);
  const [initialFetching, setInitialFetching] = useState(true);
  const [loading, setLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdatedText, setLastUpdatedText] = useState('Updated just now');

  const [translations, setTranslations] = useState({});

  const [selectedArticle, setSelectedArticle] = useState(() =>
    initialOpenArticle ? sanitizeArticle(initialOpenArticle) : null
  );
  const previousPathRef = useRef(null);

  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState(null);

  useEffect(() => {
    if (initialOpenArticle) {
      setSelectedArticle(sanitizeArticle(initialOpenArticle));
    }
  }, [initialOpenArticle]);

  const [sendToChatArticle, setSendToChatArticle] = useState(null);
  const [friendsForShare, setFriendsForShare] = useState([]);
  const [loadingFriendsForShare, setLoadingFriendsForShare] = useState(false);
  const [shareFriendSearch, setShareFriendSearch] = useState('');
  const [sendingChatId, setSendingChatId] = useState(null);
  const [sentSuccessId, setSentSuccessId] = useState(null);

  const fetchArticles = useCallback(
    async (cat = activeCategory, country = activeCountry, force = false) => {
      setLoading(true);
      try {
        const data = await getLiveNews(cat, country, force);
        if (Array.isArray(data) && data.length > 0) {
          setNewsList(data.map(sanitizeArticle));
          setLastUpdatedText('Updated just now');
        }
      } catch (err) {
        console.warn('Error fetching live news:', err);
      } finally {
        setLoading(false);
        setInitialFetching(false);
        setIsRefreshing(false);
      }
    },
    [activeCategory, activeCountry]
  );

  useEffect(() => {
    fetchArticles(activeCategory, activeCountry, false);
  }, [activeCategory, activeCountry, fetchArticles]);

  useEffect(() => {
    const refreshInterval = setInterval(() => {
      fetchArticles(activeCategory, activeCountry, true);
    }, 90000);
    return () => clearInterval(refreshInterval);
  }, [activeCategory, activeCountry, fetchArticles]);

  const handleSelectArticle = useCallback(
    (rawArt) => {
      const clean = sanitizeArticle(rawArt);
      setSelectedArticle(clean);
      if (typeof window !== 'undefined' && clean?.slug && !location.pathname.startsWith('/news/')) {
        previousPathRef.current = window.location.pathname + window.location.search;
        window.history.pushState({ gioNewsModal: true }, '', `/news/${encodeURIComponent(clean.slug)}`);
      }
    },
    [location.pathname]
  );

  const handleCloseReader = useCallback(() => {
    setSelectedArticle(null);
    if (typeof window !== 'undefined' && previousPathRef.current) {
      window.history.replaceState({}, '', previousPathRef.current);
      previousPathRef.current = null;
    }
    onReaderClosed?.();
  }, [onReaderClosed]);

  useEffect(() => {
    const onPopState = () => {
      if (selectedArticle && previousPathRef.current) {
        previousPathRef.current = null;
        setSelectedArticle(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [selectedArticle]);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    fetchArticles(activeCategory, activeCountry, true);
  };

  const handleCountryChange = (newCountry) => {
    setActiveCountry(newCountry);
    localStorage.setItem('gio_news_country', newCountry);
  };

  const handleToggleCardAspect = () => {
    setCardAspect((prev) => {
      const next = prev === '16:9' ? '4:3' : '16:9';
      localStorage.setItem('gio_news_card_aspect', next);
      return next;
    });
  };

  const translateSingleCard = useCallback(
    async (article, forceTarget = targetLang) => {
      const articleId = article.id;
      try {
        const separator = ' ||| ';
        const payload = `${article.title}${separator}${article.hook || article.summary}`;
        const res = await quickTranslate(payload, forceTarget);
        if (res?.translatedText) {
          const parts = res.translatedText.split(separator);
          const translatedTitle = parts[0]?.trim() || article.title;
          const translatedSummary = parts.slice(1).join(separator)?.trim() || res.translatedText;
          setTranslations((prev) => ({
            ...prev,
            [articleId]: {
              title: translatedTitle,
              summary: translatedSummary,
              sourceLang: res.sourceLanguage || 'auto',
              targetLang: res.targetLanguage || forceTarget,
              isShowing: true,
            },
          }));
        }
      } catch {}
    },
    [targetLang]
  );

  useEffect(() => {
    if (!autoTranslate || !newsList || newsList.length === 0) return undefined;
    let isMounted = true;
    const batchTranslate = async () => {
      const pending = newsList.slice(0, 8).filter((article) => {
        const existing = translations[article.id];
        return !existing || existing.targetLang !== targetLang;
      });
      if (!isMounted || pending.length === 0) return;
      await Promise.allSettled(pending.map((article) => translateSingleCard(article, targetLang)));
    };
    batchTranslate();
    return () => {
      isMounted = false;
    };
  }, [autoTranslate, targetLang, newsList, translations, translateSingleCard]);

  const handleChangeTargetLang = (newLang) => {
    setTargetLang(newLang);
    localStorage.setItem('gio_news_target_lang', newLang);
    if (autoTranslate) {
      setTranslations({});
    }
  };

  const handleToggleAutoTranslate = () => {
    setAutoTranslate((prev) => {
      const next = !prev;
      localStorage.setItem('gio_news_auto_translate', String(next));
      if (!next) {
        setTranslations((curr) => {
          const reverted = {};
          Object.keys(curr).forEach((k) => {
            reverted[k] = { ...curr[k], isShowing: false };
          });
          return reverted;
        });
      }
      return next;
    });
  };

  const handleOpenSendToChat = async (article) => {
    if (!user) {
      navigate('/login');
      return;
    }
    setSendToChatArticle(article);
    setShareFriendSearch('');
    setSentSuccessId(null);
    setSendingChatId(null);
    setLoadingFriendsForShare(true);
    try {
      const convs = await getMyConversations().catch(() => []);
      const currentId = user?.userId || user?.id;
      const currentUsername = (user?.username || '').trim().toLowerCase();
      const list = [];
      const seen = new Set();
      if (Array.isArray(convs)) {
        for (const c of convs) {
          const u = c.otherUser;
          if (!u || !u.id || isFriendDeleted(u)) continue;
          if (c.status !== 'ACCEPTED') continue;
          const uIdStr = String(u.id);
          const uLower = (u.username || '').trim().toLowerCase();
          if (
            (currentId && (String(currentId) === uIdStr || currentId === u.id)) ||
            (currentUsername && uLower === currentUsername) ||
            seen.has(uIdStr)
          ) {
            continue;
          }
          seen.add(uIdStr);
          list.push({
            id: u.id,
            username: u.username,
            displayName: u.displayName || u.username,
            avatarUrl: u.avatarUrl,
            conversationId: c.conversationId,
          });
        }
      }
      setFriendsForShare(list);
    } catch (err) {
      console.error('Failed to load friends for send to chat:', err);
    } finally {
      setLoadingFriendsForShare(false);
    }
  };

  const handleSendArticleToFriend = async (friend) => {
    if (!sendToChatArticle || sendingChatId) return;
    setSendingChatId(friend.id);
    try {
      let convId = friend.conversationId;
      if (!convId) {
        const conv = await startConversation(friend.id);
        convId = conv?.conversationId || conv?.id;
      }
      if (!convId) throw new Error('Could not resolve conversation ID');

      const clean = sanitizeArticle(sendToChatArticle);
      const articleTrans = translations[clean.id];
      const title = articleTrans?.isShowing && articleTrans.title ? articleTrans.title : clean.title;
      const hook = articleTrans?.isShowing && articleTrans.summary ? articleTrans.summary : clean.hook;
      const shareUrl = `${window.location.origin}/news/${encodeURIComponent(clean.slug)}`;

      const messageContent = `📰 *${clean.source || 'News'}*: ${title}\n\n${hook || ''}\n\n🔗 ${shareUrl}`.trim();

      await sendMessageRest(convId, messageContent);
      setSentSuccessId(friend.id);
    } catch (err) {
      console.error('Failed to send article to chat:', err);
    } finally {
      setSendingChatId(null);
    }
  };

  const filteredShareFriends = useMemo(() => {
    if (!shareFriendSearch.trim()) return friendsForShare;
    const q = shareFriendSearch.toLowerCase();
    return friendsForShare.filter(
      (f) => f.displayName?.toLowerCase().includes(q) || f.username?.toLowerCase().includes(q)
    );
  }, [friendsForShare, shareFriendSearch]);

  const orderedArticles = useMemo(() => {
    let ordered = newsList;
    if (pinnedArticle) {
      const cleanPinned = sanitizeArticle(pinnedArticle);
      ordered = [
        cleanPinned,
        ...newsList.filter(
          (a) =>
            a.id !== cleanPinned.id &&
            a.slug !== cleanPinned.slug &&
            a.title !== cleanPinned.title
        ),
      ];
    } else if (initialNewsQuery && initialNewsQuery.trim()) {
      const q = initialNewsQuery.trim().toLowerCase();
      const matching = newsList.filter((a) =>
        `${a.title || ''} ${a.hook || ''} ${a.summary || ''} ${a.source || ''} ${a.badge || ''}`
          .toLowerCase()
          .includes(q)
      );
      if (matching.length > 0) ordered = matching;
    }
    return ordered;
  }, [newsList, pinnedArticle, initialNewsQuery]);

  const activeLangObj = getLanguageInfo(targetLang);
  const activeCountryObj = NEWS_COUNTRIES.find((c) => c.code === activeCountry) || NEWS_COUNTRIES[0];
  const canManageNews = Boolean(user);

  const leadArticle = useMemo(() => {
    if (orderedArticles.length === 0) return null;
    if (pinnedArticle) return orderedArticles[0];
    return orderedArticles.find((a) => Boolean(a.imageUrl)) || orderedArticles[0];
  }, [orderedArticles, pinnedArticle]);

  const gridArticles = useMemo(() => {
    if (!leadArticle) return [];
    return orderedArticles.filter((a) => a !== leadArticle);
  }, [orderedArticles, leadArticle]);

  const todayDateline = useMemo(() => {
    try {
      return new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return '';
    }
  }, []);

  return (
    <section className={`gio-newsroom-section ${!hasCommunityPosts ? 'is-primary-feed' : ''}`}>
      {/* Clean Editorial Masthead */}
      <header className="gio-newsroom-masthead">
        <div className="gio-masthead-top">
          <div className="gio-masthead-brand">
            <div className="gio-masthead-kicker-row">
              <span className="gio-live-indicator-dot" aria-hidden="true" />
              <span className="gio-masthead-kicker">
                {todayDateline ? `${todayDateline} · ` : ''}{lastUpdatedText}
              </span>
            </div>
            <h2 className="gio-masthead-title">
              {activeCountryObj.code === 'ALL'
                ? 'Global Briefing'
                : `${activeCountryObj.name} Briefing`}
            </h2>
          </div>

          <div className="gio-masthead-utilities">
            {/* Edition / Country Selector */}
            <label className="gio-util-select-pill" title="Select news edition">
              <i className="fa-solid fa-globe" aria-hidden="true" />
              <select
                value={activeCountry}
                onChange={(e) => handleCountryChange(e.target.value)}
                aria-label="News edition"
              >
                {NEWS_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            {/* Translation Language + Auto Toggle */}
            <div className="gio-util-translate-cluster">
              <button
                type="button"
                className="gio-util-btn"
                onClick={() => setShowNewsLangModal(true)}
                title="Select translation language"
              >
                <i className="fa-solid fa-language" aria-hidden="true" />
                <span>{activeLangObj.name}</span>
              </button>
              <button
                type="button"
                className={`gio-util-auto-chip ${autoTranslate ? 'is-on' : ''}`}
                onClick={handleToggleAutoTranslate}
                title="Automatically translate headlines into your chosen language"
              >
                {autoTranslate ? 'Auto' : 'Translate'}
              </button>
            </div>

            {/* Thumbnail Crop Ratio */}
            <button
              type="button"
              className="gio-util-icon-pill"
              onClick={handleToggleCardAspect}
              title={`Card thumbnail ratio: ${cardAspect} (click to switch)`}
            >
              <span>{cardAspect}</span>
            </button>

            {/* Refresh */}
            <button
              type="button"
              className="gio-util-icon-btn"
              onClick={handleManualRefresh}
              disabled={loading || isRefreshing}
              title="Refresh live headlines"
              aria-label="Refresh headlines"
            >
              <i className={`fa-solid fa-rotate-right ${isRefreshing || loading ? 'fa-spin' : ''}`} />
            </button>

            {/* Studio Publish */}
            {canManageNews && (
              <button
                type="button"
                className="gio-studio-publish-btn"
                onClick={() => {
                  setEditingArticle(null);
                  setAdminModalOpen(true);
                }}
                title="Publish an editorial story"
              >
                <i className="fa-solid fa-plus" />
                <span>Publish</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean Section Navigation Tabs + Quick Editions */}
        <div className="gio-masthead-nav-row">
          <nav className="gio-section-tabs" aria-label="News sections">
            {NEWS_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`gio-section-tab ${activeCategory === cat.id ? 'active' : ''}`}
                onClick={() => setActiveCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </nav>

          <div className="gio-edition-quick-pills" aria-label="Quick editions">
            {QUICK_EDITIONS.map((code) => {
              const ed = NEWS_COUNTRIES.find((c) => c.code === code);
              if (!ed) return null;
              return (
                <button
                  key={code}
                  type="button"
                  className={`gio-edition-pill ${activeCountry === code ? 'active' : ''}`}
                  onClick={() => handleCountryChange(code)}
                >
                  {ed.shortName || ed.name}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Searched / Pinned Filter Banner */}
      {(pinnedArticle || initialNewsQuery) && (
        <div className="gio-news-search-banner">
          <span>
            <i className="fa-solid fa-magnifying-glass" style={{ marginRight: '8px', color: '#38bdf8' }} />
            Results{initialNewsQuery ? <> for <strong>&ldquo;{initialNewsQuery}&rdquo;</strong></> : ''}
          </span>
          {onClearPinnedArticle && (
            <button type="button" onClick={onClearPinnedArticle} className="gio-news-clear-search-btn">
              Clear filter
            </button>
          )}
        </div>
      )}

      {/* Editorial Bento Feed: Featured Lead Story + Uniform Card Grid */}
      {(initialFetching && orderedArticles.length === 0) || resolvingInitialSlug ? (
        <NewsCardSkeletonGrid count={6} aspectRatio={cardAspect} showLead={true} />
      ) : (
        <div className="gio-newsroom-content">
          {leadArticle && (
            <NewsCard
              key={`lead-${leadArticle.id || leadArticle.slug}`}
              article={leadArticle}
              variant="featured"
              translation={translations[leadArticle.id]}
              isHighlighted={Boolean(pinnedArticle)}
              eager={true}
              canManage={canManageNews}
              onSelect={handleSelectArticle}
              onEdit={(art) => {
                setEditingArticle(art);
                setAdminModalOpen(true);
              }}
            />
          )}

          {gridArticles.length > 0 && (
            <div className="gio-news-card-grid">
              {gridArticles.map((article, idx) => (
                <NewsCard
                  key={article.id || article.slug || idx}
                  article={article}
                  variant="standard"
                  translation={translations[article.id]}
                  gridAspect={cardAspect}
                  eager={idx < 2}
                  canManage={canManageNews}
                  onSelect={handleSelectArticle}
                  onEdit={(art) => {
                    setEditingArticle(art);
                    setAdminModalOpen(true);
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tap-to-Read Reader */}
      <NewsReaderModal
        article={selectedArticle}
        isOpen={Boolean(selectedArticle)}
        onClose={handleCloseReader}
        targetLang={targetLang}
        initialTranslation={selectedArticle ? translations[selectedArticle.id] : null}
        onSendToChat={user ? (art) => handleOpenSendToChat(art) : null}
        canManage={canManageNews}
        onEdit={(art) => {
          setEditingArticle(art);
          setAdminModalOpen(true);
        }}
      />

      {/* Admin Upload / Edit Studio Modal */}
      <NewsAdminModal
        isOpen={adminModalOpen}
        initialArticle={editingArticle}
        onClose={() => {
          setAdminModalOpen(false);
          setEditingArticle(null);
        }}
        onSaved={(savedArticle, wasEdit) => {
          setNewsList((prev) => {
            if (wasEdit) {
              return prev.map((a) =>
                a.dbId === savedArticle.dbId || a.id === savedArticle.id ? savedArticle : a
              );
            }
            return [savedArticle, ...prev];
          });
          setSelectedArticle(savedArticle);
        }}
        onDeleted={(deletedDbId, deletedId) => {
          setNewsList((prev) =>
            prev.filter((a) => a.dbId !== deletedDbId && a.id !== deletedId)
          );
          if (selectedArticle && (selectedArticle.dbId === deletedDbId || selectedArticle.id === deletedId)) {
            handleCloseReader();
          }
        }}
      />

      <LanguagePickerModal
        isOpen={showNewsLangModal}
        onClose={() => setShowNewsLangModal(false)}
        currentLanguage={targetLang}
        onSelectLanguage={handleChangeTargetLang}
        title="Translate Briefing"
        subtitle="Select a target language for news translation"
      />

      {/* Send to Chat Modal */}
      {sendToChatArticle && (
        <div className="news-modal-backdrop" onClick={() => setSendToChatArticle(null)}>
          <div className="news-modal-card send-to-chat-modal" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="news-modal-close-btn"
              onClick={() => setSendToChatArticle(null)}
              title="Close"
            >
              <i className="fa-solid fa-xmark" />
            </button>

            <div className="send-to-chat-header">
              <div className="send-to-chat-icon-badge">
                <i className="fa-regular fa-paper-plane" />
              </div>
              <div>
                <h3>Share Story to Chat</h3>
                <p className="send-to-chat-sub">
                  Send this article link directly to a friend
                </p>
              </div>
            </div>

            <div className="send-to-chat-preview-box">
              <span className="send-to-chat-source-tag">{sendToChatArticle.source}</span>
              <p className="send-to-chat-article-title">
                {translations[sendToChatArticle.id]?.isShowing
                  ? translations[sendToChatArticle.id].title
                  : sendToChatArticle.title}
              </p>
            </div>

            <div className="send-to-chat-search-wrap">
              <i className="fa-solid fa-magnifying-glass search-icon" />
              <input
                type="text"
                placeholder="Search friends..."
                value={shareFriendSearch}
                onChange={(e) => setShareFriendSearch(e.target.value)}
                className="send-to-chat-search-input"
              />
              {shareFriendSearch && (
                <button
                  type="button"
                  className="search-clear-mini"
                  onClick={() => setShareFriendSearch('')}
                >
                  ×
                </button>
              )}
            </div>

            <div className="send-to-chat-friends-list">
              {loadingFriendsForShare ? (
                <div className="send-to-chat-empty">
                  <i className="fa-solid fa-spinner fa-spin" /> Loading friends...
                </div>
              ) : filteredShareFriends.length === 0 ? (
                <div className="send-to-chat-empty">
                  <i className="fa-solid fa-user-group" /> No friends found
                </div>
              ) : (
                filteredShareFriends.map((f) => {
                  const isSent = sentSuccessId === f.id;
                  const isSending = sendingChatId === f.id;
                  return (
                    <div key={f.id} className="send-to-chat-friend-row">
                      <div className="send-to-chat-friend-info">
                        <div className="friend-avatar-wrap">
                          {f.avatarUrl ? (
                            <img
                              src={resolveBackendUrl(f.avatarUrl)}
                              alt={f.username}
                              className="friend-avatar-img"
                            />
                          ) : (
                            <div className="friend-avatar-fallback">
                              {(f.displayName || f.username || 'F')[0].toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="friend-name-col">
                          <span className="friend-name-text">{f.displayName || f.username}</span>
                          <span className="friend-user-handle">@{f.username}</span>
                        </div>
                      </div>

                      <div className="send-to-chat-friend-actions">
                        {isSent ? (
                          <>
                            <span className="sent-badge">
                              <i className="fa-solid fa-check" /> Sent
                            </span>
                            {f.conversationId && (
                              <button
                                type="button"
                                className="open-chat-link-btn"
                                onClick={() => {
                                  setSendToChatArticle(null);
                                  setSelectedArticle(null);
                                  navigate(`/chat/${f.conversationId}`);
                                }}
                              >
                                Open Chat &rarr;
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            className="send-btn"
                            disabled={isSending}
                            onClick={() => handleSendArticleToFriend(f)}
                          >
                            {isSending ? 'Sending...' : 'Send'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
