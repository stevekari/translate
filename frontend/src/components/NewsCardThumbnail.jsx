import { useState, useEffect } from 'react';

/**
 * Real News API Image Container:
 * - Only renders when a real `imageUrl` exists and loads successfully.
 * - If an article has NO image (`!imageUrl`) or the image URL fails (`onError`),
 *   renders NOTHING (`null`) — never adds fake graphics or placeholder images.
 */
export default function NewsCardThumbnail({
  imageUrl,
  alt = '',
  aspectRatio = '16:9',
  eager = false,
  className = '',
  onImageError,
  children,
}) {
  const [status, setStatus] = useState(() => (imageUrl ? 'loading' : 'empty'));

  useEffect(() => {
    setStatus(imageUrl ? 'loading' : 'empty');
  }, [imageUrl]);

  if (!imageUrl || status === 'empty' || status === 'error') {
    return null;
  }

  const aspectClass = aspectRatio === '4:3' ? 'is-aspect-4-3' : 'is-aspect-16-9';

  return (
    <div className={`gio-news-thumb-guard ${aspectClass} ${className}`}>
      {status === 'loading' && (
        <div className="gio-news-thumb-shimmer" aria-hidden="true" />
      )}

      <img
        src={imageUrl}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={eager ? 'high' : 'auto'}
        referrerPolicy="no-referrer"
        className={`gio-news-thumb-img ${status === 'loaded' ? 'is-loaded' : 'is-loading'}`}
        onLoad={() => setStatus('loaded')}
        onError={() => {
          setStatus('error');
          onImageError?.();
        }}
      />

      {status === 'loaded' && children}
    </div>
  );
}
