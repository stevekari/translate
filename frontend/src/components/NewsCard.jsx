import { useState, useEffect } from 'react';
import NewsCardThumbnail from './NewsCardThumbnail';
import { sanitizeArticle, getPublisherFaviconUrl } from '../api/newsApi';
import giostexLogo from '../assets/giostex-logo.jpeg';

const BADGE_CLASS_MAP = {
  community: 'badge-community',
  update: 'badge-update',
  global: 'badge-global',
  tech: 'badge-tech',
  sports: 'badge-sports',
  health: 'badge-health',
};

export function getNewsBadgeClass(badge = 'Global') {
  const key = String(badge || 'global').trim().toLowerCase();
  return BADGE_CLASS_MAP[key] || 'badge-global';
}

export function PublisherAvatar({ article, size = 18 }) {
  const [failed, setFailed] = useState(false);
  const faviconUrl = getPublisherFaviconUrl(article);

  if (article?.editorial) {
    return (
      <img
        src={giostexLogo}
        alt=""
        className="gio-pub-favicon"
        style={{ width: size, height: size }}
      />
    );
  }

  if (faviconUrl && !failed) {
    return (
      <img
        src={faviconUrl}
        alt=""
        className="gio-pub-favicon"
        style={{ width: size, height: size }}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }

  const initials = String(article?.source || 'N')
    .replace(/^The\s+/i, '')
    .trim()
    .slice(0, 2)
    .toUpperCase();

  return (
    <span
      className="gio-pub-monogram"
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.52)) }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

/**
 * Editorial News Card
 * - Shows the real image from the News API on top ONLY when `article.imageUrl` exists and loads.
 * - If the article has no image (or the image URL fails), renders NO image container at all.
 */
export default function NewsCard({
  article: rawArticle,
  variant = 'standard',
  translation = null,
  gridAspect = null,
  isHighlighted = false,
  eager = false,
  canManage = false,
  onSelect,
  onEdit,
}) {
  const article = sanitizeArticle(rawArticle);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [article?.imageUrl]);

  if (!article) return null;

  const hasRealImage = Boolean(article.imageUrl) && !imageFailed;
  const isFeaturedWithImage = variant === 'featured' && hasRealImage;

  const isTranslated = Boolean(translation?.isShowing);
  const displayTitle = isTranslated && translation.title ? translation.title : article.title;
  const displayHook =
    isTranslated && translation.summary
      ? translation.summary
      : article.hook || article.summary;

  const badgeText = article.badge || 'Global';
  const effectiveAspect = isFeaturedWithImage ? '16:9' : (gridAspect || article.aspectRatio || '16:9');
  const showEditControl = Boolean(canManage && article.editorial && article.dbId);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect?.(article);
    }
  };

  return (
    <article
      className={`gio-uniform-news-card ${isFeaturedWithImage ? 'is-featured-lead' : ''} ${
        !hasRealImage ? 'is-text-only-card' : ''
      } ${isHighlighted ? 'is-highlighted' : ''}`}
      onClick={() => onSelect?.(article)}
      onKeyDown={handleKeyDown}
      role="button"
      tabIndex={0}
      aria-label={`Read article: ${displayTitle}`}
    >
      {/* 1. Real News API Image (omitted completely when article has no image) */}
      {hasRealImage && (
        <NewsCardThumbnail
          imageUrl={article.imageUrl}
          alt={article.imageAlt || displayTitle}
          aspectRatio={effectiveAspect}
          eager={eager || isFeaturedWithImage}
          className={isFeaturedWithImage ? 'is-lead-thumb' : ''}
          onImageError={() => setImageFailed(true)}
        >
          {showEditControl && (
            <button
              type="button"
              className="gio-card-edit-chip"
              title="Edit article"
              aria-label="Edit article"
              onClick={(e) => {
                e.stopPropagation();
                onEdit?.(article);
              }}
            >
              <i className="fa-solid fa-pen" />
              <span>Edit</span>
            </button>
          )}
        </NewsCardThumbnail>
      )}

      {/* Card Editorial Content */}
      <div className="gio-uniform-news-body">
        {/* 2. Short Kicker Badge + Relative Time */}
        <div className="gio-news-meta-row">
          {variant === 'featured' && (
            <span className="gio-lead-kicker">Top Story</span>
          )}
          <span className={`gio-news-short-badge ${getNewsBadgeClass(badgeText)}`}>
            {badgeText}
          </span>
          <span className="gio-news-meta-dot" aria-hidden="true">&middot;</span>
          <time className="gio-news-rel-time">{article.timeAgo || 'Just now'}</time>
          {article.readTime && (
            <>
              <span className="gio-news-meta-dot" aria-hidden="true">&middot;</span>
              <span className="gio-news-read-mins">{article.readTime}</span>
            </>
          )}
          {isTranslated && (
            <span className="gio-news-ai-pill" title="Translated with GioStex AI">
              {(translation.targetLang || '').toUpperCase()}
            </span>
          )}
          {!hasRealImage && showEditControl && (
            <button
              type="button"
              className="gio-inline-edit-chip"
              title="Edit article"
              onClick={(e) => {
                e.stopPropagation();
                onEdit?.(article);
              }}
            >
              <i className="fa-solid fa-pen" /> Edit
            </button>
          )}
        </div>

        {/* 3. Headline + 1-Line Hook */}
        <h3 className="gio-news-card-headline">{displayTitle}</h3>
        <p className="gio-news-card-hook">{displayHook}</p>

        {/* 4. Publisher Attribution + Subtle Read Cue */}
        <div className="gio-news-card-footer">
          <span className="gio-news-card-source">
            <PublisherAvatar article={article} size={18} />
            <span className="gio-news-card-source-name">{article.source}</span>
          </span>

          <span className="gio-news-read-cue">
            <span>Read article</span>
            <span className="gio-news-read-arrow" aria-hidden="true">&rarr;</span>
          </span>
        </div>
      </div>
    </article>
  );
}

/**
 * Editorial Skeleton Shimmer Grid (Lead Hero + Uniform Cards)
 */
export function NewsCardSkeletonGrid({ count = 6, aspectRatio = '16:9', showLead = true }) {
  const aspectClass = aspectRatio === '4:3' ? 'is-aspect-4-3' : 'is-aspect-16-9';
  return (
    <div className="gio-news-skeleton-wrap" aria-busy="true" aria-label="Loading live newsroom">
      {showLead && (
        <div className="gio-uniform-news-card is-featured-lead is-skeleton-card">
          <div className="gio-news-thumb-guard is-aspect-16-9 is-lead-thumb">
            <div className="gio-news-thumb-shimmer" />
          </div>
          <div className="gio-uniform-news-body">
            <div className="gio-skel-row">
              <span className="gio-skel-pill" />
              <span className="gio-skel-time" />
            </div>
            <div className="gio-skel-line is-w-95" style={{ height: 22 }} />
            <div className="gio-skel-line is-w-85" style={{ height: 22 }} />
            <div className="gio-skel-hook" />
            <div className="gio-skel-hook" style={{ width: '68%' }} />
            <div className="gio-skel-footer">
              <span className="gio-skel-source" />
              <span className="gio-skel-cta" />
            </div>
          </div>
        </div>
      )}

      <div className="gio-news-card-grid">
        {Array.from({ length: count }).map((_, idx) => (
          <div key={idx} className="gio-uniform-news-card is-skeleton-card">
            <div className={`gio-news-thumb-guard ${aspectClass}`}>
              <div className="gio-news-thumb-shimmer" />
            </div>
            <div className="gio-uniform-news-body">
              <div className="gio-skel-row">
                <span className="gio-skel-pill" />
                <span className="gio-skel-time" />
              </div>
              <div className="gio-skel-line is-w-95" />
              <div className="gio-skel-line is-w-75" />
              <div className="gio-skel-hook" />
              <div className="gio-skel-footer">
                <span className="gio-skel-source" />
                <span className="gio-skel-cta" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
