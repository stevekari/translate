import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import NewsCard from './NewsCard';
import {
  NEWS_BADGES,
  uploadNewsImage,
  createNewsArticle,
  updateNewsArticle,
  deleteNewsArticle,
} from '../api/newsApi';

/**
 * Admin / Newsroom Studio Modal for Publishing & Editing News Cards:
 * - Compresses uploaded photos to WebP/JPEG client-side & stores in Supabase Storage (`news-images` bucket)
 * - Saves image_url, image_alt, aspect_ratio (16:9 or 4:3), image_caption, badge, headline, 1-line hook, body
 * - Live interactive Card Preview showing the exact aspect-ratio crop & GioStex brand fallback graphic
 */
export default function NewsAdminModal({
  isOpen,
  initialArticle = null,
  onClose,
  onSaved,
  onDeleted,
}) {
  const isEditing = Boolean(initialArticle?.dbId);
  const fileInputRef = useRef(null);

  const [title, setTitle] = useState('');
  const [hook, setHook] = useState('');
  const [body, setBody] = useState('');
  const [badge, setBadge] = useState('Community');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [imageCaption, setImageCaption] = useState('');
  const [source, setSource] = useState('GioStex Newsroom');
  const [externalUrl, setExternalUrl] = useState('');

  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadMeta, setUploadMeta] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setUploadMeta(null);
    if (initialArticle) {
      setTitle(initialArticle.title || '');
      setHook(initialArticle.hook || initialArticle.summary || '');
      setBody(initialArticle.body || '');
      setBadge(NEWS_BADGES.includes(initialArticle.badge) ? initialArticle.badge : 'Community');
      setAspectRatio(initialArticle.aspectRatio === '4:3' ? '4:3' : '16:9');
      setImageUrl(initialArticle.imageUrl || '');
      setImageAlt(initialArticle.imageAlt || '');
      setImageCaption(initialArticle.imageCaption || '');
      setSource(initialArticle.source || 'GioStex Newsroom');
      setExternalUrl(initialArticle.url || '');
    } else {
      setTitle('');
      setHook('');
      setBody('');
      setBadge('Community');
      setAspectRatio('16:9');
      setImageUrl('');
      setImageAlt('');
      setImageCaption('');
      setSource('GioStex Newsroom');
      setExternalUrl('');
    }
  }, [isOpen, initialArticle]);

  // Pause background popup timers & bind Escape key
  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.dataset.newsModalOpen = 'true';
    window.dispatchEvent(new CustomEvent('gio-news-modal-state', { detail: { isOpen: true } }));

    const handleKey = (e) => {
      if (e.key === 'Escape' && !saving && !uploadingImage) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      delete document.body.dataset.newsModalOpen;
      window.dispatchEvent(new CustomEvent('gio-news-modal-state', { detail: { isOpen: false } }));
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, saving, uploadingImage, onClose]);

  if (!isOpen) return null;

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose a valid image file (JPG, PNG, or WebP).');
      return;
    }

    setError('');
    setUploadingImage(true);
    try {
      const uploaded = await uploadNewsImage(file);
      if (uploaded?.url) {
        setImageUrl(uploaded.rawUrl || uploaded.url);
        if (uploaded.suggestedAspect) {
          setAspectRatio(uploaded.suggestedAspect);
        }
        if (!imageAlt.trim() && title.trim()) {
          setImageAlt(title.trim());
        }
        setUploadMeta({
          storage: uploaded.storage === 'supabase' ? `Supabase (${uploaded.bucket || 'news-images'})` : 'Local CDN storage',
          contentType: uploaded.contentType || 'image/webp',
          kb: uploaded.sizeBytes ? `${Math.max(1, Math.round(uploaded.sizeBytes / 1024))} KB` : '',
        });
      }
    } catch (err) {
      setError(err?.response?.data?.error || 'Could not upload image. Make sure you are signed in.');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (title.trim().length < 4) {
      setError('Please enter a clear headline (at least 4 characters).');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        hook: hook.trim(),
        body: body.trim() || hook.trim(),
        badge,
        aspectRatio,
        imageUrl: imageUrl.trim() || null,
        imageAlt: (imageAlt.trim() || title.trim()),
        imageCaption: imageCaption.trim() || null,
        source: source.trim() || 'GioStex Newsroom',
        externalUrl: externalUrl.trim() || null,
      };
      const saved = isEditing
        ? await updateNewsArticle(initialArticle.dbId, payload)
        : await createNewsArticle(payload);
      onSaved?.(saved, isEditing);
      onClose?.();
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to save article. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!isEditing || deleting) return;
    setDeleting(true);
    setError('');
    try {
      await deleteNewsArticle(initialArticle.dbId);
      onDeleted?.(initialArticle.dbId, initialArticle.id);
      onClose?.();
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to delete article.');
    } finally {
      setDeleting(false);
    }
  };

  const previewArticle = {
    id: 'admin-live-preview',
    title: title.trim() || 'Your headline appears here (up to two crisp lines)',
    hook: hook.trim() || 'Add a short 1-line hook so readers immediately want to tap.',
    summary: hook.trim() || 'Add a short 1-line hook so readers immediately want to tap.',
    badge,
    aspectRatio,
    imageUrl: imageUrl.trim() || null,
    imageAlt: imageAlt.trim() || title.trim() || 'Preview thumbnail',
    source: source.trim() || 'GioStex Newsroom',
    sourceLogo: '✨',
    timeAgo: 'Just now',
  };

  return createPortal(
    <div
      className="gio-reader-backdrop is-modal-layout"
      onClick={() => !saving && onClose?.()}
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Edit News Article' : 'Publish News Article'}
    >
      <div className="gio-admin-news-modal" onClick={(e) => e.stopPropagation()}>
        <header className="gio-reader-topbar">
          <div className="gio-reader-topbar-left">
            <span className="gio-news-short-badge badge-update">
              <i className="fa-solid fa-newspaper" /> {isEditing ? 'Edit Story' : 'Newsroom Studio'}
            </span>
            <span className="gio-reader-source-label">
              {isEditing ? 'Update card & reader details' : 'Publish a uniform news card'}
            </span>
          </div>
          <button
            type="button"
            className="gio-reader-close-btn"
            onClick={() => onClose?.()}
            aria-label="Close"
          >
            <i className="fa-solid fa-xmark" />
          </button>
        </header>

        <form className="gio-admin-news-body" onSubmit={handleSubmit}>
          <div className="gio-admin-news-grid">
            {/* Left Column: Form Inputs */}
            <div className="gio-admin-form-col">
              <div className="gio-admin-row-2">
                <label className="gio-admin-field">
                  <span>Badge</span>
                  <select value={badge} onChange={(e) => setBadge(e.target.value)}>
                    {NEWS_BADGES.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </label>

                <label className="gio-admin-field">
                  <span>Thumbnail Crop</span>
                  <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
                    <option value="16:9">16:9 Widescreen (Recommended)</option>
                    <option value="4:3">4:3 Editorial Standard</option>
                  </select>
                </label>
              </div>

              <label className="gio-admin-field">
                <span>Headline (Max 2 lines on card) *</span>
                <input
                  type="text"
                  maxLength={180}
                  placeholder="e.g., GioStex Launches Instant Voice Dubbing for Group Calls"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </label>

              <label className="gio-admin-field">
                <span>1-Line Hook (Shown under headline) *</span>
                <input
                  type="text"
                  maxLength={220}
                  placeholder="One crisp sentence summarizing why this matters..."
                  value={hook}
                  onChange={(e) => setHook(e.target.value)}
                  required
                />
              </label>

              <label className="gio-admin-field">
                <span>Full Reader Body (Separate paragraphs with a blank line)</span>
                <textarea
                  rows={5}
                  placeholder="Write the full readable story shown inside the tap-to-open reader..."
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                />
              </label>

              {/* Image Upload (Supabase Storage + WebP compression) */}
              <div className="gio-admin-upload-box">
                <div className="gio-admin-upload-head">
                  <span>Hero Photo (Auto-compressed to WebP &amp; stored in Supabase)</span>
                  {imageUrl && (
                    <button
                      type="button"
                      className="gio-admin-clear-img"
                      onClick={() => {
                        setImageUrl('');
                        setUploadMeta(null);
                      }}
                    >
                      Remove Photo
                    </button>
                  )}
                </div>

                <div className="gio-admin-upload-controls">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handleFileChange}
                  />
                  <button
                    type="button"
                    className="gio-admin-upload-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingImage}
                  >
                    <i className={`fa-solid ${uploadingImage ? 'fa-spinner fa-spin' : 'fa-cloud-arrow-up'}`} />
                    <span>{uploadingImage ? 'Compressing & Uploading...' : 'Upload Photo'}</span>
                  </button>

                  <input
                    type="url"
                    className="gio-admin-url-input"
                    placeholder="Or paste image URL (leave empty for text-only card)"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                  />
                </div>

                {uploadMeta && (
                  <div className="gio-admin-upload-meta">
                    <i className="fa-solid fa-circle-check" />
                    <span>
                      Stored in <strong>{uploadMeta.storage}</strong> ({uploadMeta.contentType}
                      {uploadMeta.kb ? ` • ${uploadMeta.kb}` : ''})
                    </span>
                  </div>
                )}

                <div className="gio-admin-row-2" style={{ marginTop: '8px' }}>
                  <label className="gio-admin-field">
                    <span>Image Alt Text (Accessibility)</span>
                    <input
                      type="text"
                      maxLength={220}
                      placeholder="Describe the photo for screen readers"
                      value={imageAlt}
                      onChange={(e) => setImageAlt(e.target.value)}
                    />
                  </label>

                  <label className="gio-admin-field">
                    <span>Caption / Photo Credit (Optional)</span>
                    <input
                      type="text"
                      maxLength={220}
                      placeholder="e.g., Photo: GioStex Community Meetup"
                      value={imageCaption}
                      onChange={(e) => setImageCaption(e.target.value)}
                    />
                  </label>
                </div>
              </div>

              <div className="gio-admin-row-2">
                <label className="gio-admin-field">
                  <span>Source Label</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                  />
                </label>

                <label className="gio-admin-field">
                  <span>External Link (Optional)</span>
                  <input
                    type="url"
                    placeholder="https://..."
                    value={externalUrl}
                    onChange={(e) => setExternalUrl(e.target.value)}
                  />
                </label>
              </div>
            </div>

            {/* Right Column: Live Uniform Card Preview */}
            <div className="gio-admin-preview-col">
              <div className="gio-admin-preview-label">
                <span>Live Feed Card Preview ({aspectRatio})</span>
                <small>object-cover guard active</small>
              </div>
              <NewsCard
                article={previewArticle}
                gridAspect={aspectRatio}
                eager={true}
                onSelect={() => {}}
              />
              <p className="gio-admin-preview-hint">
                {imageUrl.trim()
                  ? 'Tall or portrait photos are automatically center-cropped inside the fixed aspect container.'
                  : 'No photo attached — card renders cleanly without an image container.'}
              </p>
            </div>
          </div>

          {error && (
            <div className="gio-admin-error" role="alert">
              <i className="fa-solid fa-circle-exclamation" />
              <span>{error}</span>
            </div>
          )}

          <footer className="gio-admin-footer">
            {isEditing ? (
              <button
                type="button"
                className="gio-admin-delete-btn"
                onClick={handleDelete}
                disabled={deleting || saving}
              >
                <i className={`fa-solid ${deleting ? 'fa-spinner fa-spin' : 'fa-trash-can'}`} />
                <span>{deleting ? 'Deleting...' : 'Delete Story'}</span>
              </button>
            ) : (
              <span />
            )}

            <div className="gio-admin-footer-right">
              <button
                type="button"
                className="gio-admin-cancel-btn"
                onClick={() => onClose?.()}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="gio-admin-save-btn"
                disabled={saving || uploadingImage}
              >
                <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`} />
                <span>{saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Publish Card'}</span>
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>,
    document.body
  );
}
