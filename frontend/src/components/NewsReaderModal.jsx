import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import NewsCardThumbnail from './NewsCardThumbnail';
import { getNewsBadgeClass, PublisherAvatar } from './NewsCard';
import { sanitizeArticle, formatPublishDate } from '../api/newsApi';
import { quickTranslate } from '../api/conversationApi';
import { getLanguageInfo } from '../utils/languages';

/**
 * Editorial Tap-to-Read Reader:
 * - Mobile: Smooth slide-up sheet
 * - Desktop: Centered editorial modal or dockable right-hand side drawer
 * - Escape key & backdrop click dismissal
 * - Full-width press photo + photojournalist caption/credit, publisher logo, publish date,
 *   reading time, max-w-prose (65ch) column, AI translation, and Share / Copy Link (/news/:slug).
 */
export default function NewsReaderModal({
  article: rawArticle,
  isOpen,
  onClose,
  targetLang = 'en',
  initialTranslation = null,
  onSendToChat,
  canManage = false,
  onEdit,
}) {
  const article = rawArticle ? sanitizeArticle(rawArticle) : null;

  const [desktopMode, setDesktopMode] = useState(() => {
    try {
      return localStorage.getItem('gio_news_reader_mode') === 'drawer' ? 'drawer' : 'modal';
    } catch {
      return 'modal';
    }
  });
  const [copiedLink, setCopiedLink] = useState(false);
  const [bodyTranslation, setBodyTranslation] = useState(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [heroImageFailed, setHeroImageFailed] = useState(false);

  useEffect(() => {
    setCopiedLink(false);
    setBodyTranslation(null);
    setIsTranslating(false);
    setHeroImageFailed(false);
  }, [article?.id, article?.slug, article?.imageUrl]);

  // Pause background new-user welcome/signup popup timers while reader covers screen
  useEffect(() => {
    if (!isOpen || !article) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.dataset.newsModalOpen = 'true';
    window.dispatchEvent(new CustomEvent('gio-news-modal-state', { detail: { isOpen: true } }));

    return () => {
      document.body.style.overflow = prevOverflow;
      delete document.body.dataset.newsModalOpen;
      window.dispatchEvent(new CustomEvent('gio-news-modal-state', { detail: { isOpen: false } }));
    };
  }, [isOpen, article]);

  // Escape key to close
  useEffect(() => {
    if (!isOpen || !article) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, article, onClose]);

  const toggleDesktopMode = () => {
    setDesktopMode((prev) => {
      const next = prev === 'drawer' ? 'modal' : 'drawer';
      try {
        localStorage.setItem('gio_news_reader_mode', next);
      } catch {}
      return next;
    });
  };

  const getShareableUrl = useCallback(() => {
    if (!article) return window.location.href;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/news/${encodeURIComponent(article.slug)}`;
  }, [article]);

  const handleCopyShareLink = async () => {
    const shareUrl = getShareableUrl();
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2600);
    } catch {
      try {
        const input = document.createElement('input');
        input.value = shareUrl;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2600);
      } catch {}
    }
  };

  const handleNativeShare = async () => {
    if (!article) return;
    const shareUrl = getShareableUrl();
    const activeTitle =
      bodyTranslation?.isShowing
        ? bodyTranslation.title
        : initialTranslation?.isShowing
        ? initialTranslation.title
        : article.title;
    const activeHook =
      bodyTranslation?.isShowing
        ? bodyTranslation.hook
        : initialTranslation?.isShowing
        ? initialTranslation.summary
        : article.hook || article.summary;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: activeTitle,
          text: `${activeTitle} — ${activeHook}`,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    handleCopyShareLink();
  };

  const handleTranslateReader = async () => {
    if (!article) return;
    if (bodyTranslation && bodyTranslation.targetLang === targetLang) {
      setBodyTranslation((prev) => ({ ...prev, isShowing: !prev.isShowing }));
      return;
    }
    setIsTranslating(true);
    try {
      const sep = ' ||| ';
      const payload = [article.title, article.hook || article.summary || '', article.body || ''].join(sep);
      const res = await quickTranslate(payload, targetLang);
      if (res?.translatedText) {
        const parts = res.translatedText.split(sep);
        setBodyTranslation({
          title: parts[0]?.trim() || article.title,
          hook: parts[1]?.trim() || article.hook,
          body: parts.slice(2).join('\n\n')?.trim() || parts[1]?.trim() || res.translatedText,
          sourceLang: res.sourceLanguage || 'auto',
          targetLang: res.targetLanguage || targetLang,
          isShowing: true,
        });
      }
    } catch (err) {
      console.warn('Reader translation error:', err);
    } finally {
      setIsTranslating(false);
    }
  };

  if (!isOpen || !article) return null;

  const langInfo = getLanguageInfo(targetLang);
  const showingBodyTrans = Boolean(bodyTranslation?.isShowing);
  const showingCardTrans = !showingBodyTrans && Boolean(initialTranslation?.isShowing);

  const displayTitle = showingBodyTrans
    ? bodyTranslation.title
    : showingCardTrans
    ? initialTranslation.title
    : article.title;

  const displayHook = showingBodyTrans
    ? bodyTranslation.hook
    : showingCardTrans
    ? initialTranslation.summary
    : article.hook || article.summary;

  const rawBodyText = showingBodyTrans ? bodyTranslation.body : article.body || displayHook;
  const paragraphs = String(rawBodyText || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const badgeText = article.badge || 'Global';
  const formattedDate = formatPublishDate(article.pubDate, article.timeAgo);

  return createPortal(
    <div
      className={`gio-reader-backdrop ${desktopMode === 'drawer' ? 'is-drawer-layout' : 'is-modal-layout'}`}
      onClick={() => onClose?.()}
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
    >
      <div
        className={`gio-reader-panel ${desktopMode === 'drawer' ? 'is-side-drawer' : 'is-centered-modal'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gio-reader-sheet-grabber" aria-hidden="true">
          <span className="gio-reader-grabber-bar" />
        </div>

        {/* Sticky Top Reader Bar */}
        <header className="gio-reader-topbar">
          <div className="gio-reader-topbar-left">
            <PublisherAvatar article={article} size={20} />
            <span className="gio-reader-source-label">{article.source}</span>
            <span className={`gio-news-short-badge ${getNewsBadgeClass(badgeText)}`}>
              {badgeText}
            </span>
          </div>

          <div className="gio-reader-topbar-actions">
            {canManage && article.editorial && article.dbId && (
              <button
                type="button"
                className="gio-reader-icon-btn"
                onClick={() => {
                  onClose?.();
                  onEdit?.(article);
                }}
                title="Edit this article"
              >
                <i className="fa-solid fa-pen" />
              </button>
            )}

            <button
              type="button"
              className="gio-reader-icon-btn gio-desktop-only-btn"
              onClick={toggleDesktopMode}
              title={desktopMode === 'drawer' ? 'Switch to centered reader' : 'Dock to side drawer'}
              aria-label={desktopMode === 'drawer' ? 'Switch to centered reader' : 'Dock to side drawer'}
            >
              <i className={`fa-solid ${desktopMode === 'drawer' ? 'fa-expand' : 'fa-table-columns'}`} />
            </button>

            <button
              type="button"
              className="gio-reader-icon-btn"
              onClick={handleCopyShareLink}
              title="Copy shareable article link"
              aria-label="Copy link"
            >
              <i className={`fa-solid ${copiedLink ? 'fa-check' : 'fa-link'}`} />
            </button>

            <button
              type="button"
              className="gio-reader-close-btn"
              onClick={() => onClose?.()}
              title="Close (Esc)"
              aria-label="Close reader"
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        </header>

        {/* Scrollable Editorial Content */}
        <div className="gio-reader-scroll-body">
          {article.imageUrl && !heroImageFailed && (
            <figure className="gio-reader-hero-figure">
              <NewsCardThumbnail
                imageUrl={article.imageUrl}
                alt={article.imageAlt || displayTitle}
                aspectRatio={article.aspectRatio || '16:9'}
                eager={true}
                className="is-reader-hero"
                onImageError={() => setHeroImageFailed(true)}
              />
              {article.imageCaption && (
                <figcaption className="gio-reader-figcaption">
                  <span>{article.imageCaption}</span>
                </figcaption>
              )}
            </figure>
          )}

          {/* Clean Readable Column Width (max-w-prose / 65ch) */}
          <div className="gio-reader-prose">
            <div className="gio-reader-byline-row">
              <div className="gio-reader-date-meta">
                <time>{formattedDate}</time>
                {article.readTime && (
                  <>
                    <span aria-hidden="true">&middot;</span>
                    <span>{article.readTime}</span>
                  </>
                )}
                {article.authorName && (
                  <>
                    <span aria-hidden="true">&middot;</span>
                    <span>By {article.authorName}</span>
                  </>
                )}
              </div>

              <button
                type="button"
                className={`gio-reader-translate-pill ${showingBodyTrans ? 'active' : ''}`}
                onClick={handleTranslateReader}
                disabled={isTranslating}
              >
                {isTranslating ? (
                  <>
                    <i className="fa-solid fa-spinner fa-spin" />
                    <span>Translating...</span>
                  </>
                ) : showingBodyTrans ? (
                  <>
                    <i className="fa-solid fa-rotate-left" />
                    <span>Original</span>
                  </>
                ) : (
                  <>
                    <i className="fa-solid fa-language" />
                    <span>Translate ({langInfo.name})</span>
                  </>
                )}
              </button>
            </div>

            <h1 className="gio-reader-title">{displayTitle}</h1>

            {displayHook && (
              <p className="gio-reader-dek">{displayHook}</p>
            )}

            {showingBodyTrans && (
              <div className="gio-reader-ai-notice">
                <i className="fa-solid fa-language" />
                <span>
                  Translated into <strong>{langInfo.name}</strong>
                </span>
              </div>
            )}

            <div className="gio-reader-paragraphs">
              {paragraphs.map((para, idx) => {
                if (idx === 0 && paragraphs.length > 1 && para === displayHook) return null;
                return <p key={idx}>{para}</p>;
              })}
            </div>

            {article.url && (
              <div className="gio-reader-ext-box">
                <div className="gio-reader-ext-info">
                  <div className="gio-reader-ext-pub">
                    <PublisherAvatar article={article} size={18} />
                    <strong>Published by {article.source}</strong>
                  </div>
                  <span>Read the full dispatch and multimedia coverage at the source</span>
                </div>
                <a
                  href={article.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="gio-reader-ext-btn"
                >
                  <span>Read full report</span>
                  <i className="fa-solid fa-arrow-up-right-from-square" />
                </a>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Bottom Share Bar */}
        <footer className="gio-reader-footer">
          <div className="gio-reader-share-group">
            <button
              type="button"
              className="gio-reader-share-primary"
              onClick={handleNativeShare}
            >
              <i className="fa-solid fa-arrow-up-from-bracket" />
              <span>Share</span>
            </button>

            <button
              type="button"
              className={`gio-reader-copy-btn ${copiedLink ? 'is-copied' : ''}`}
              onClick={handleCopyShareLink}
            >
              <i className={`fa-solid ${copiedLink ? 'fa-check' : 'fa-link'}`} />
              <span>{copiedLink ? 'Link copied' : 'Copy link'}</span>
            </button>
          </div>

          {onSendToChat && (
            <button
              type="button"
              className="gio-reader-chat-btn"
              onClick={() => onSendToChat(article)}
            >
              <i className="fa-regular fa-paper-plane" />
              <span>Send in Chat</span>
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body
  );
}
