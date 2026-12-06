import { formatReelTimeRemaining } from '../utils/reelsData';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';
import { resolveBackendUrl } from '../utils/apiBaseUrl';
import '../styles/reels.css';

export default function StoriesReelsTray({
  user,
  reels = [],
  favoriteReels = [],
  watchedReelIds = [],
  onOpenCreate,
  onSelectReel,
  onOpenFavorites,
}) {
  const userAvatar = resolveAvatarUrl(user?.avatarUrl, user?.displayName || user?.username || 'You');

  return (
    <section className="stories-reels-tray" aria-label="Reels and Statuses (5 Hours)">
      {/* 1. Facebook-Style Create Story / Status Card */}
      <div
        className="create-story-card fb-status-create-card"
        onClick={onOpenCreate}
        role="button"
        tabIndex={0}
        title="Share a 5-hour status reel (photos or short video up to 30s)"
      >
        <div className="create-story-media-top">
          <img
            src={userAvatar}
            alt={user?.displayName || 'You'}
            className="create-story-user-avatar"
            onError={(e) => handleAvatarError(e, user?.displayName || 'You')}
          />
        </div>
        <div className="create-story-plus-badge">
          <i className="fa-solid fa-plus" />
        </div>
        <div className="create-story-text-group">
          <span className="create-story-title">Create Status</span>
          <span className="create-story-badge">Photo / Video</span>
        </div>
      </div>

      {/* 2. Saved Favorites Reels Card ("Add to see other") */}
      {favoriteReels.length > 0 && (
        <div
          className="favorite-reels-tray-card"
          onClick={() => onOpenFavorites?.(0)}
          role="button"
          tabIndex={0}
          title={`View your ${favoriteReels.length} favorite reels`}
        >
          {favoriteReels[0]?.items?.[0]?.url && (
            <img
              src={resolveBackendUrl(favoriteReels[0].items[0].url)}
              alt="Favorite reels"
              className="story-reel-bg"
              loading="lazy"
            />
          )}
          <div className="favorite-tray-overlay" />
          <div className="favorite-tray-star">
            <i className="fa-solid fa-star" />
          </div>
          <div className="favorite-tray-meta">
            <strong>Favorites</strong>
            <span>{favoriteReels.length} saved</span>
          </div>
        </div>
      )}

      {/* 3. Active Reels Cards from You & Followed Friends */}
      {reels.map((reel, index) => {
        const firstItem = reel.items?.[0] || {};
        const isVideo = firstItem.type === 'video' || reel.type === 'video';
        const isMulti = reel.items && reel.items.length > 1;
        const timeRemaining = formatReelTimeRemaining(reel.createdAt);
        const avatar = resolveAvatarUrl(reel.userAvatar, reel.displayName || reel.username);
        const rawMediaUrl = firstItem.url ? resolveBackendUrl(firstItem.url) : null;
        const bgThumbnail = rawMediaUrl || avatar;
        const isWatched = Array.isArray(watchedReelIds) && watchedReelIds.includes(reel.id);
        const friendLikers = Array.isArray(reel.likedBy) ? reel.likedBy : [];
        const totalLikes = Math.max(reel.likes || 0, friendLikers.length);

        return (
          <div
            key={reel.id}
            className={`story-reel-card ${isWatched ? 'is-watched' : ''}`}
            onClick={() => onSelectReel(index)}
            role="button"
            tabIndex={0}
            title={`${reel.displayName || reel.username}'s Status • ${timeRemaining}${isWatched ? ' (Already viewed)' : ''}`}
          >
            {/* Background Thumbnail */}
            {isVideo ? (
              <video
                src={rawMediaUrl}
                className="story-reel-bg"
                muted
                playsInline
                preload="metadata"
              />
            ) : (
              <img
                src={bgThumbnail}
                alt=""
                className="story-reel-bg"
                loading="lazy"
              />
            )}

            <div className="story-reel-gradient-overlay" />

            {/* User Avatar with Rainbow Gradient Ring (or muted faded ring when watched) */}
            <div className="story-reel-avatar-wrap">
              <img
                src={avatar}
                alt={reel.displayName || reel.username}
                className="story-reel-avatar"
                onError={(e) => handleAvatarError(e, reel.displayName || reel.username)}
              />
            </div>

            {/* 5-Hour Expiry Tag */}
            <div className="reel-expiry-pill" title={`Disappears in ${timeRemaining}`}>
              <i className="fa-regular fa-clock" />
              <span>5h</span>
            </div>

            {/* Favorite Indicator */}
            {reel.isFavorited && (
              <div className="reel-favorited-pill" title="Saved in Favorites">
                <i className="fa-solid fa-star" />
              </div>
            )}

            {/* Numeric Likes Indicator on Reel Card (Instagram Reels style) */}
            {totalLikes > 0 && (
              <div
                className="reel-card-likes-pill"
                title={`${totalLikes} ${totalLikes === 1 ? 'like' : 'likes'}`}
              >
                <i className="fa-solid fa-heart" />
                <span>{totalLikes}</span>
              </div>
            )}

            {/* Watched / Viewed Badge */}
            {isWatched && (
              <div className="reel-watched-indicator" title="Already watched">
                <i className="fa-solid fa-check" />
                <span>Seen</span>
              </div>
            )}

            {/* Multi-photo or Video Indicator */}
            {isVideo ? (
              <div className="reel-type-badge">
                <i className="fa-solid fa-video" />
                <span>30s</span>
              </div>
            ) : isMulti ? (
              <div className="reel-type-badge">
                <i className="fa-solid fa-clone" />
                <span>{reel.items.length}</span>
              </div>
            ) : null}

            {/* Username label */}
            <span className="story-reel-username">
              {reel.displayName || `@${reel.username}`}
            </span>
          </div>
        );
      })}

      {/* 3. Empty placeholder hint if no friend reels yet */}
      {reels.length === 0 && (
        <div
          className="stories-empty-hint"
          onClick={onOpenCreate}
          role="button"
          tabIndex={0}
          title="Share a 5-hour reel with friends"
        >
          <i className="fa-regular fa-clock" />
          <div className="empty-hint-text">
            <strong>Friend Reels</strong>
            <span>Tap + to share photos or video with friends!</span>
          </div>
        </div>
      )}
    </section>
  );
}
