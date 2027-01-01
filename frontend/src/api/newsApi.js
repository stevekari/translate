/**
 * GioStex Newsroom API Client
 * Strictly shows REAL images from live News APIs (BBC, NYTimes, The Guardian, France 24,
 * El País, ESPN, The Verge, MyJoyOnline, Punch, SpaceNews, Reuters/AP).
 * Never injects fake stock photos or brand placeholder images when an article has no image.
 */

import api from './axios.js';
import { resolveBackendUrl } from '../utils/apiBaseUrl.js';

export const NEWS_COUNTRIES = [
  { code: 'ALL', name: 'Global Edition', shortName: 'Global', flag: '🌍' },
  { code: 'GH', name: 'Ghana', shortName: 'Ghana', flag: '🇬🇭' },
  { code: 'US', name: 'United States', shortName: 'U.S.', flag: '🇺🇸' },
  { code: 'GB', name: 'United Kingdom', shortName: 'U.K.', flag: '🇬🇧' },
  { code: 'ES', name: 'Spain', shortName: 'Spain', flag: '🇪🇸' },
  { code: 'FR', name: 'France', shortName: 'France', flag: '🇫🇷' },
  { code: 'DE', name: 'Germany', shortName: 'Germany', flag: '🇩🇪' },
  { code: 'NG', name: 'Nigeria', shortName: 'Nigeria', flag: '🇳🇬' },
  { code: 'IT', name: 'Italy', shortName: 'Italy', flag: '🇮🇹' },
  { code: 'BR', name: 'Brazil', shortName: 'Brazil', flag: '🇧🇷' },
  { code: 'NL', name: 'Netherlands', shortName: 'Netherlands', flag: '🇳🇱' },
  { code: 'MX', name: 'Mexico', shortName: 'Mexico', flag: '🇲🇽' },
  { code: 'CA', name: 'Canada', shortName: 'Canada', flag: '🇨🇦' },
];

export const NEWS_BADGES = ['Global', 'Tech', 'Sports', 'Health', 'Community', 'Update'];

export const NEWS_CATEGORIES = [
  { id: 'all', label: 'Top Stories' },
  { id: 'World', label: 'World' },
  { id: 'Tech', label: 'Technology' },
  { id: 'Football', label: 'Sports' },
  { id: 'Health', label: 'Health' },
  { id: 'Community', label: 'Community' },
  { id: 'Update', label: 'Releases' },
];

const RSS2JSON_BASE = 'https://api.rss2json.com/v1/api.json?rss_url=';
const ALLORIGINS_RAW = 'https://api.allorigins.win/raw?url=';
const CODETABS_RAW = 'https://api.codetabs.com/v1/proxy?quest=';
const LOCAL_EDITORIAL_CACHE_KEY = 'gio_editorial_articles_cache_v3';

/**
 * Live RSS feeds split by transport:
 * - `mode: 'rss2json'`: feeds whose `<media:thumbnail>` / `<enclosure>` are preserved directly in rss2json
 * - `mode: 'xml'`: feeds with high-res `<media:content>` (NYTimes, The Guardian, El País, Le Monde, The Verge)
 *   parsed directly via browser DOMParser so `<media:content>` HD press photos & `<media:credit>` are preserved!
 */
const CLIENT_FEEDS = {
  ALL: [
    { name: 'BBC World', domain: 'bbc.com', country: 'GB', badge: 'Global', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
    { name: 'France 24', domain: 'france24.com', country: 'FR', badge: 'Global', mode: 'rss2json', url: 'https://www.france24.com/en/rss' },
    { name: 'The New York Times', domain: 'nytimes.com', country: 'US', badge: 'Global', mode: 'xml', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml' },
    { name: 'The Guardian', domain: 'theguardian.com', country: 'GB', badge: 'Global', mode: 'xml', url: 'https://www.theguardian.com/world/rss' },
  ],
  Tech: [
    { name: 'BBC Technology', domain: 'bbc.com', country: 'GB', badge: 'Tech', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml' },
    { name: 'CNET', domain: 'cnet.com', country: 'US', badge: 'Tech', mode: 'rss2json', url: 'https://www.cnet.com/rss/news/' },
    { name: 'The Verge', domain: 'theverge.com', country: 'US', badge: 'Tech', mode: 'xml', url: 'https://www.theverge.com/rss/index.xml' },
    { name: 'NYT Technology', domain: 'nytimes.com', country: 'US', badge: 'Tech', mode: 'xml', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml' },
  ],
  Football: [
    { name: 'BBC Sport', domain: 'bbc.com', country: 'GB', badge: 'Sports', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/sport/football/rss.xml' },
    { name: 'ESPN FC', domain: 'espn.com', country: 'US', badge: 'Sports', mode: 'rss2json', url: 'https://www.espn.com/espn/rss/soccer/news' },
    { name: 'The Guardian Football', domain: 'theguardian.com', country: 'GB', badge: 'Sports', mode: 'xml', url: 'https://www.theguardian.com/football/rss' },
  ],
  Health: [
    { name: 'BBC Health', domain: 'bbc.com', country: 'GB', badge: 'Health', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/news/health/rss.xml' },
    { name: 'NYT Health', domain: 'nytimes.com', country: 'US', badge: 'Health', mode: 'xml', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Health.xml' },
    { name: 'The Guardian Health', domain: 'theguardian.com', country: 'GB', badge: 'Health', mode: 'xml', url: 'https://www.theguardian.com/society/health/rss' },
  ],
  GH: [
    { name: 'BBC Africa', domain: 'bbc.com', country: 'GH', badge: 'Global', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/news/world/africa/rss.xml' },
    { name: 'France 24 Africa', domain: 'france24.com', country: 'GH', badge: 'Global', mode: 'rss2json', url: 'https://www.france24.com/en/africa/rss' },
    { name: 'MyJoyOnline', domain: 'myjoyonline.com', country: 'GH', badge: 'Global', mode: 'xml', url: 'https://www.myjoyonline.com/feed/' },
  ],
  NG: [
    { name: 'BBC Africa', domain: 'bbc.com', country: 'NG', badge: 'Global', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/news/world/africa/rss.xml' },
    { name: 'France 24 Africa', domain: 'france24.com', country: 'NG', badge: 'Global', mode: 'rss2json', url: 'https://www.france24.com/en/africa/rss' },
    { name: 'Punch Nigeria', domain: 'punchng.com', country: 'NG', badge: 'Global', mode: 'xml', url: 'https://punchng.com/feed/' },
  ],
  ES: [
    { name: 'BBC Mundo', domain: 'bbc.com', country: 'ES', badge: 'Global', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/mundo/rss.xml' },
    { name: 'France 24 Español', domain: 'france24.com', country: 'ES', badge: 'Global', mode: 'rss2json', url: 'https://www.france24.com/es/rss' },
    { name: 'El País', domain: 'elpais.com', country: 'ES', badge: 'Global', mode: 'xml', url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada' },
  ],
  US: [
    { name: 'BBC US & Canada', domain: 'bbc.com', country: 'US', badge: 'Global', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml' },
    { name: 'The New York Times', domain: 'nytimes.com', country: 'US', badge: 'Global', mode: 'xml', url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml' },
  ],
  GB: [
    { name: 'BBC News UK', domain: 'bbc.com', country: 'GB', badge: 'Global', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/news/uk/rss.xml' },
    { name: 'The Guardian UK', domain: 'theguardian.com', country: 'GB', badge: 'Global', mode: 'xml', url: 'https://www.theguardian.com/uk-news/rss' },
  ],
  FR: [
    { name: 'France 24', domain: 'france24.com', country: 'FR', badge: 'Global', mode: 'rss2json', url: 'https://www.france24.com/fr/rss' },
    { name: 'Le Monde', domain: 'lemonde.fr', country: 'FR', badge: 'Global', mode: 'xml', url: 'https://www.lemonde.fr/rss/une.xml' },
  ],
  DE: [
    { name: 'DER SPIEGEL', domain: 'spiegel.de', country: 'DE', badge: 'Global', mode: 'rss2json', url: 'https://www.spiegel.de/schlagzeilen/index.rss' },
    { name: 'Deutsche Welle', domain: 'dw.com', country: 'DE', badge: 'Global', mode: 'xml', url: 'https://rss.dw.com/xml/rss-de-all' },
  ],
  IT: [
    { name: 'ANSA', domain: 'ansa.it', country: 'IT', badge: 'Global', mode: 'rss2json', url: 'https://www.ansa.it/sito/notizie/topnews/topnews_rss.xml' },
  ],
  BR: [
    { name: 'BBC News Brasil', domain: 'bbc.com', country: 'BR', badge: 'Global', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/portuguese/rss.xml' },
    { name: 'G1 Globo', domain: 'g1.globo.com', country: 'BR', badge: 'Global', mode: 'xml', url: 'https://g1.globo.com/rss/g1/' },
  ],
  NL: [
    { name: 'NOS Nieuws', domain: 'nos.nl', country: 'NL', badge: 'Global', mode: 'rss2json', url: 'https://feeds.nos.nl/nosnieuwsalgemeen' },
  ],
  CA: [
    { name: 'CBC News', domain: 'cbc.ca', country: 'CA', badge: 'Global', mode: 'rss2json', url: 'https://www.cbc.ca/webfeed/rss/rss-topstories' },
  ],
  MX: [
    { name: 'BBC Mundo', domain: 'bbc.com', country: 'MX', badge: 'Global', mode: 'rss2json', url: 'https://feeds.bbci.co.uk/mundo/rss.xml' },
    { name: 'El País América', domain: 'elpais.com', country: 'MX', badge: 'Global', mode: 'xml', url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/america' },
  ],
};

// Offline-only text fallback — strictly ZERO fake/stock images (`imageUrl: null`)
export const FALLBACK_NEWS = [
  {
    id: 'editorial-seed-1',
    slug: 'families-across-continents-stay-connected-native-languages',
    badge: 'Community',
    category: 'Community',
    country: 'ALL',
    source: 'GioStex Newsroom',
    sourceDomain: '',
    authorName: 'Editorial Desk',
    editorial: true,
    title: 'Multilingual Voice Messaging Bridges Diaspora Families Across Three Continents',
    hook: 'Real-time dialect translation and synchronized morning reminders keep cross-border households connected daily.',
    summary: 'Real-time dialect translation and synchronized morning reminders keep cross-border households connected daily.',
    body: [
      'For families split across Accra, Madrid, London, and Toronto, staying present in everyday moments has historically meant navigating both time zones and generational language gaps.',
      'Real-time neural translation inside voice and text threads now allows older relatives speaking Twi, Yoruba, or Spanish to converse fluidly with younger family members replying in English or French.',
    ].join('\n\n'),
    url: null,
    pubDate: new Date().toISOString(),
    timeAgo: '2h ago',
    readTime: '2 min read',
    imageUrl: null,
    aspectRatio: '16:9',
  },
];

// Wipe stale pre-v5 session caches once on module load so old image-less cache entries disappear immediately
(function purgeLegacyNewsCaches() {
  if (typeof window === 'undefined') return;
  try {
    const stale = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && /^gio_news_v[1-4]_/.test(k)) stale.push(k);
    }
    stale.forEach((k) => sessionStorage.removeItem(k));
  } catch {}
})();

export function upgradePressImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let clean = rawUrl.trim().replace(/&amp;/g, '&');
  if (!clean) return null;
  if (clean.startsWith('/')) return resolveBackendUrl(clean);
  if (clean.startsWith('//')) clean = `https:${clean}`;
  if (clean.startsWith('http://')) {
    clean = `https://${clean.slice('http://'.length)}`;
  }
  if (!clean.startsWith('https://')) return null;
  if (/1x1|pixel|doubleclick|feedburner|statcounter|gravatar\.com|spacer|\.svg(\?|$)|\.gif(\?|$)/i.test(clean)) {
    return null;
  }
  if (clean.includes('ichef.bbci.co.uk/')) {
    clean = clean.replace(/\/(144|240|320|464|480|624)\//, '/800/');
  }
  if (clean.includes('static01.nyt.com/') && clean.includes('-thumbStandard')) {
    clean = clean.replace('-thumbStandard', '-mediumThreeByTwo440');
  }
  return clean;
}

export function extractDomainFromUrl(url = '') {
  if (!url || typeof url !== 'string') return '';
  try {
    const host = new URL(url).hostname || '';
    return host.startsWith('www.') ? host.slice(4) : host;
  } catch {
    return '';
  }
}

export function getPublisherFaviconUrl(article) {
  const domain = article?.sourceDomain || extractDomainFromUrl(article?.url);
  if (!domain || domain.includes('news.google.com')) return null;
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
}

export function slugifyNewsTitle(raw = '', fallbackId = '') {
  const base = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 84)
    .replace(/-+$/g, '');
  if (base) return base;
  return fallbackId ? `story-${String(fallbackId).replace(/[^a-zA-Z0-9-]/g, '')}` : `story-${Date.now()}`;
}

function decodeEntities(raw = '') {
  if (!raw) return '';
  let text = String(raw);
  try {
    if (typeof document !== 'undefined') {
      const div = document.createElement('div');
      div.innerHTML = text;
      text = div.textContent || div.innerText || text;
      if (/&[a-zA-Z0-9#]+;/.test(text)) {
        div.innerHTML = text;
        text = div.textContent || div.innerText || text;
      }
    }
  } catch {}
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractImageFromHtml(html = '') {
  if (!html || typeof html !== 'string') return null;
  const regex = /<img[^>]+src=["']([^"']+)["']/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const candidate = upgradePressImageUrl(decodeEntities(match[1]));
    if (candidate) return candidate;
  }
  return null;
}

function extractParagraphsFromHtml(html = '') {
  if (!html || typeof html !== 'string') return [];
  const paragraphs = [];
  const regex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  let m;
  while ((m = regex.exec(html)) !== null && paragraphs.length < 8) {
    const clean = decodeEntities(m[1].replace(/<[^>]*>/g, ' '));
    if (
      clean.length >= 35 &&
      !/^the post .* appeared first on/i.test(clean) &&
      !paragraphs.includes(clean)
    ) {
      paragraphs.push(clean);
    }
  }
  return paragraphs;
}

function cleanHookText(htmlOrText = '', mainTitle = '', mainSource = '', maxLength = 195) {
  if (!htmlOrText) return '';
  const prepared = String(htmlOrText)
    .replace(/<(script|style|figure|figcaption)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ');
  let text = decodeEntities(prepared);
  const cleanMain = decodeEntities(mainTitle);

  if (cleanMain && text.toLowerCase().startsWith(cleanMain.toLowerCase())) {
    text = text.slice(cleanMain.length).replace(/^[-—•:\s]+/, '').trim();
  }
  text = text.replace(/Continue reading\.{0,3}$/i, '').trim();
  if (!text) return `Reporting and analysis from ${mainSource || 'news desk'}.`;
  if (text.length > maxLength) {
    const cut = text.lastIndexOf(' ', maxLength - 4);
    return `${(cut > 90 ? text.slice(0, cut) : text.slice(0, maxLength - 3)).trim()}…`;
  }
  return text;
}

function normalizeRelativeTime(rawTime, pubDate) {
  if (rawTime && typeof rawTime === 'string') {
    const t = rawTime.trim();
    if (/just now|ago|recent/i.test(t)) return t;
    if (/^\d+[smhdw]$/i.test(t)) return `${t} ago`;
  }
  return formatTimeAgo(pubDate);
}

function inferBadge(art) {
  if (art.badge && String(art.badge).trim()) {
    const b = String(art.badge).trim();
    if (b.toLowerCase() === 'all' || b.toLowerCase() === 'world') return 'Global';
    if (b.toLowerCase() === 'football') return 'Sports';
    return b;
  }
  const cat = String(art.category || '').trim().toLowerCase();
  if (cat.includes('community')) return 'Community';
  if (cat.includes('update')) return 'Update';
  if (cat.includes('tech')) return 'Tech';
  if (cat.includes('foot') || cat.includes('sport')) return 'Sports';
  if (cat.includes('health')) return 'Health';
  return 'Global';
}

function estimateReadTime(text = '') {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  const mins = Math.max(1, Math.ceil(words / 200));
  return `${mins} min read`;
}

export function sanitizeArticle(art) {
  if (!art) return art;
  let cleanTitle = decodeEntities(art.title || '');
  const cleanSource = decodeEntities(art.source || 'Global Newsroom');
  if (cleanSource && cleanTitle.toLowerCase().endsWith(` - ${cleanSource.toLowerCase()}`)) {
    cleanTitle = cleanTitle.slice(0, cleanTitle.length - ` - ${cleanSource}`.length).trim();
  }
  const cleanHook = cleanHookText(art.hook || art.summary || '', cleanTitle, cleanSource);
  const slug = art.slug || slugifyNewsTitle(cleanTitle, art.id);
  const resolvedImg = upgradePressImageUrl(art.imageUrl);
  const resolvedDomain = art.sourceDomain || extractDomainFromUrl(art.url);
  const resolvedBody =
    art.body && String(art.body).trim()
      ? String(art.body).trim()
      : cleanHook;

  return {
    ...art,
    id: art.id || `news-${slug}`,
    slug,
    badge: inferBadge(art),
    title: cleanTitle,
    source: cleanSource,
    sourceDomain: resolvedDomain,
    hook: cleanHook,
    summary: cleanHook,
    body: resolvedBody,
    readTime: art.readTime || estimateReadTime(resolvedBody),
    imageUrl: resolvedImg,
    imageAlt: art.imageAlt ? decodeEntities(art.imageAlt) : cleanTitle,
    aspectRatio: art.aspectRatio === '4:3' ? '4:3' : '16:9',
    imageCaption: art.imageCaption ? decodeEntities(art.imageCaption) : null,
    timeAgo: normalizeRelativeTime(art.timeAgo, art.pubDate),
    sharePath: `/news/${slug}`,
  };
}

export function formatPublishDate(pubDate, fallbackTimeAgo = '') {
  if (!pubDate) return fallbackTimeAgo || 'Published recently';
  try {
    const d = new Date(pubDate);
    if (Number.isNaN(d.getTime())) return fallbackTimeAgo || 'Published recently';
    const formatted = d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return fallbackTimeAgo ? `${formatted} • ${fallbackTimeAgo}` : formatted;
  } catch {
    return fallbackTimeAgo || 'Published recently';
  }
}

function formatTimeAgo(pubDate) {
  if (!pubDate) return 'Recent';
  try {
    const raw =
      typeof pubDate === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(pubDate.trim())
        ? `${pubDate.trim().replace(' ', 'T')}Z`
        : pubDate;
    const diffMs = Date.now() - new Date(raw).getTime();
    if (Number.isNaN(diffMs) || diffMs < 0) return 'Just now';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days > 30) {
      return new Date(raw).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
    return `${days}d ago`;
  } catch {
    return 'Recent';
  }
}

function rememberArticlesInSession(articles = []) {
  if (typeof window === 'undefined' || !Array.isArray(articles)) return;
  try {
    const existingRaw = sessionStorage.getItem('gio_news_slug_map_v3');
    const map = existingRaw ? JSON.parse(existingRaw) : {};
    for (const raw of articles) {
      const clean = sanitizeArticle(raw);
      if (clean?.slug) {
        map[clean.slug] = clean;
      }
    }
    const keys = Object.keys(map);
    if (keys.length > 140) {
      for (const k of keys.slice(0, keys.length - 140)) {
        delete map[k];
      }
    }
    sessionStorage.setItem('gio_news_slug_map_v3', JSON.stringify(map));
  } catch {}
}

function getLocalCachedEditorial() {
  try {
    const raw = localStorage.getItem(LOCAL_EDITORIAL_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(sanitizeArticle) : null;
  } catch {
    return null;
  }
}

function saveLocalCachedEditorial(articles) {
  try {
    const editorials = (articles || []).filter((a) => a?.editorial);
    if (editorials.length > 0) {
      localStorage.setItem(LOCAL_EDITORIAL_CACHE_KEY, JSON.stringify(editorials));
    }
  } catch {}
}

/**
 * Tier 1A: Browser DOMParser XML extractor via CORS relay
 * Preserves full <media:content> (largest width!), <media:thumbnail>, <enclosure>, <media:credit>, and <content:encoded>
 */
async function fetchRawXmlFeed(feedDef) {
  if (typeof DOMParser === 'undefined') return [];
  const proxies = [
    `${ALLORIGINS_RAW}${encodeURIComponent(feedDef.url)}`,
    `${CODETABS_RAW}${encodeURIComponent(feedDef.url)}`,
  ];

  for (const proxyUrl of proxies) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5500);
      const res = await fetch(proxyUrl, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const xmlText = await res.text();
      if (!xmlText || (!xmlText.includes('<item') && !xmlText.includes('<entry'))) continue;

      const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
      let nodes = Array.from(doc.getElementsByTagName('item'));
      let isAtom = false;
      if (nodes.length === 0) {
        nodes = Array.from(doc.getElementsByTagName('entry'));
        isAtom = true;
      }
      if (nodes.length === 0) continue;

      const parsedItems = nodes.slice(0, 7).map((item, idx) => {
        const getTag = (...names) => {
          for (const n of names) {
            const list = item.getElementsByTagName(n);
            if (list && list.length > 0 && list[0].textContent) {
              return list[0].textContent.trim();
            }
          }
          return '';
        };

        const title = decodeEntities(getTag('title'));
        if (!title) return null;

        let link = '';
        if (isAtom) {
          const linkEls = Array.from(item.getElementsByTagName('link'));
          const alt = linkEls.find((el) => !el.getAttribute('rel') || el.getAttribute('rel') === 'alternate') || linkEls[0];
          link = alt?.getAttribute('href') || '';
        } else {
          link = getTag('link', 'guid');
        }

        const pubDate = getTag('pubDate', 'published', 'updated', 'dc:date');
        const desc = getTag('description', 'summary');
        const contentEncoded = getTag('content:encoded', 'content');
        const author = decodeEntities(getTag('dc:creator', 'author', 'name').replace(/<[^>]*>/g, ''));
        const credit = decodeEntities(getTag('media:credit').replace(/<[^>]*>/g, ''));
        const mediaDesc = decodeEntities(getTag('media:description').replace(/<[^>]*>/g, ''));

        // Pick highest-resolution <media:content>, <media:thumbnail>, or <enclosure>
        let bestImg = null;
        let bestWidth = -1;
        for (const tagName of ['media:content', 'media:thumbnail', 'enclosure']) {
          const els = Array.from(item.getElementsByTagName(tagName));
          for (const el of els) {
            const u = el.getAttribute('url');
            const cand = upgradePressImageUrl(u);
            if (!cand) continue;
            const w = parseInt(el.getAttribute('width') || '500', 10) || 500;
            if (w > bestWidth) {
              bestWidth = w;
              bestImg = cand;
            }
          }
        }
        if (!bestImg) {
          bestImg = extractImageFromHtml(contentEncoded) || extractImageFromHtml(desc);
        }

        const paragraphs = [
          ...extractParagraphsFromHtml(contentEncoded),
          ...extractParagraphsFromHtml(desc),
        ];
        const hook = cleanHookText(desc || contentEncoded, title, feedDef.name);
        const body = paragraphs.length > 0 ? paragraphs.join('\n\n') : hook;
        const caption = mediaDesc
          ? credit && !mediaDesc.includes(credit)
            ? `${mediaDesc} (${credit})`
            : mediaDesc
          : credit
          ? `Photo: ${credit}`
          : null;

        return sanitizeArticle({
          id: `xml-${feedDef.country}-${idx}-${Math.abs(title.length * 41 + idx)}`,
          source: feedDef.name,
          sourceDomain: feedDef.domain,
          authorName: author && author.length < 80 ? author : null,
          badge: feedDef.badge,
          category: feedDef.badge,
          country: feedDef.country,
          title,
          hook,
          summary: hook,
          body,
          url: link,
          pubDate,
          timeAgo: formatTimeAgo(pubDate),
          imageUrl: bestImg,
          imageCaption: caption,
        });
      }).filter(Boolean);

      if (parsedItems.length > 0) return parsedItems;
    } catch {
      // try next proxy
    }
  }
  return [];
}

/**
 * Tier 1B: rss2json fetcher (with automatic XML fallback if rss2json rate-limits)
 */
async function fetchRss2JsonFeed(feedDef) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${RSS2JSON_BASE}${encodeURIComponent(feedDef.url)}`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return fetchRawXmlFeed(feedDef);
    const data = await res.json();
    if (!Array.isArray(data?.items) || data.items.length === 0) {
      return fetchRawXmlFeed(feedDef);
    }

    return data.items.slice(0, 7).map((item, idx) => {
      const title = decodeEntities(item.title || '');
      const rawImg =
        item.enclosure?.link ||
        item.enclosure?.thumbnail ||
        item.thumbnail ||
        extractImageFromHtml(item.content) ||
        extractImageFromHtml(item.description);

      const paragraphs = [
        ...extractParagraphsFromHtml(item.content),
        ...extractParagraphsFromHtml(item.description),
      ];
      const hook = cleanHookText(item.description || item.content, title, feedDef.name);
      const body = paragraphs.length > 0 ? paragraphs.join('\n\n') : hook;

      return sanitizeArticle({
        id: `rss-${feedDef.country}-${idx}-${Math.abs(title.length * 37 + idx)}`,
        source: feedDef.name,
        sourceDomain: feedDef.domain,
        authorName: item.author ? decodeEntities(item.author) : null,
        badge: feedDef.badge,
        category: feedDef.badge,
        country: feedDef.country,
        title,
        hook,
        summary: hook,
        body,
        url: item.link || item.guid,
        pubDate: item.pubDate,
        timeAgo: formatTimeAgo(item.pubDate),
        imageUrl: upgradePressImageUrl(rawImg),
      });
    });
  } catch {
    return fetchRawXmlFeed(feedDef);
  }
}

/**
 * Tier 2: Direct CORS-open JSON News APIs (Zero proxy required, 100% real `image_url` / `urlToImage`)
 */
async function fetchDirectJsonNewsApis(category = 'all', country = 'ALL') {
  const cat = String(category || 'all').toLowerCase();
  const collected = [];

  // 2A. Official Spaceflight & Science News API v4 (live real-time press photos)
  if (cat === 'tech' || cat === 'all' || cat === 'world') {
    try {
      const res = await fetch('https://api.spaceflightnewsapi.net/v4/articles/?limit=8');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.results)) {
          for (const art of data.results) {
            const img = upgradePressImageUrl(art.image_url);
            if (!img) continue;
            collected.push(
              sanitizeArticle({
                id: `snapi-${art.id}`,
                source: art.news_site || 'SpaceNews',
                sourceDomain: extractDomainFromUrl(art.url),
                authorName: art.authors?.[0]?.name || null,
                badge: 'Tech',
                category: 'Tech',
                country: 'ALL',
                title: art.title,
                hook: art.summary,
                summary: art.summary,
                body: art.summary,
                url: art.url,
                pubDate: art.published_at,
                timeAgo: formatTimeAgo(art.published_at),
                imageUrl: img,
              })
            );
          }
        }
      }
    } catch {}
  }

  // 2B. NewsAPI Open JSON Mirror (Reuters, BBC News, CNN, Associated Press, ESPN, TechCrunch)
  try {
    const apiCat =
      cat === 'tech'
        ? 'technology'
        : cat === 'football' || cat === 'sports'
        ? 'sports'
        : cat === 'health'
        ? 'health'
        : 'general';
    const apiCountry = country === 'GB' ? 'gb' : country === 'FR' ? 'fr' : 'us';
    const res = await fetch(`https://saurav.tech/NewsAPI/top-headlines/category/${apiCat}/${apiCountry}.json`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.articles)) {
        for (const art of data.articles.slice(0, 14)) {
          const img = upgradePressImageUrl(art.urlToImage);
          if (!img || !art.title || art.title === '[Removed]') continue;
          const cleanBody = art.content
            ? String(art.content).replace(/\[\+\d+\s*chars\]$/i, '').trim()
            : art.description || '';
          collected.push(
            sanitizeArticle({
              id: `napi-${Math.abs(art.title.length * 53)}-${collected.length}`,
              source: art.source?.name || 'Wire Desk',
              sourceDomain: extractDomainFromUrl(art.url),
              authorName: art.author || null,
              badge: cat === 'tech' ? 'Tech' : cat === 'football' ? 'Sports' : cat === 'health' ? 'Health' : 'Global',
              category: apiCat,
              country: country === 'ALL' ? 'US' : country,
              title: art.title,
              hook: art.description || cleanBody,
              summary: art.description || cleanBody,
              body: [art.description, cleanBody].filter(Boolean).join('\n\n'),
              url: art.url,
              pubDate: art.publishedAt,
              timeAgo: formatTimeAgo(art.publishedAt),
              imageUrl: img,
            })
          );
        }
      }
    }
  } catch {}

  return collected;
}

async function fetchClientPhotoRichNews(country = 'ALL', category = 'all') {
  if (category === 'Community' || category === 'Update') {
    const base = getLocalCachedEditorial() || FALLBACK_NEWS;
    return base.filter((a) => a.badge.toLowerCase() === category.toLowerCase()).map(sanitizeArticle);
  }

  let selectedFeeds = CLIENT_FEEDS.ALL;
  if (category === 'Tech') selectedFeeds = CLIENT_FEEDS.Tech;
  else if (category === 'Football') selectedFeeds = CLIENT_FEEDS.Football;
  else if (category === 'Health') selectedFeeds = CLIENT_FEEDS.Health;
  else if (country && country !== 'ALL' && country !== 'WORLD' && CLIENT_FEEDS[country]) {
    selectedFeeds = CLIENT_FEEDS[country];
  }

  const [feedLists, directJsonArticles] = await Promise.all([
    Promise.all(
      selectedFeeds.map((f) => (f.mode === 'xml' ? fetchRawXmlFeed(f) : fetchRss2JsonFeed(f)))
    ),
    fetchDirectJsonNewsApis(category, country),
  ]);

  const interleaved = [];
  const seen = new Set();
  for (let rank = 0; rank < 7; rank++) {
    for (const list of feedLists) {
      if (rank < list.length) {
        const item = list[rank];
        const key = item.title?.toLowerCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          interleaved.push(item);
        }
      }
    }
  }

  // Append direct JSON API stories (deduplicated) so there is always a rich pool of real API photos
  for (const item of directJsonArticles) {
    const key = item.title?.toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      interleaved.push(item);
    }
  }

  const withRealImages = interleaved.filter((a) => Boolean(a.imageUrl));
  const withoutImages = interleaved.filter((a) => !a.imageUrl);

  // If we have plenty of real image-backed API articles, prioritize them cleanly
  return withRealImages.length >= 4 ? [...withRealImages, ...withoutImages.slice(0, 4)] : [...withRealImages, ...withoutImages];
}

export async function getLiveNews(category = 'all', country = 'ALL', forceRefresh = false) {
  const cacheKey = `gio_news_v5_${country}_${category}`;
  const isEditorialTab = category === 'Community' || category === 'Update';

  let cachedArticles = null;
  try {
    const cached =
      sessionStorage.getItem(cacheKey) ||
      localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (
        Array.isArray(parsed.articles) &&
        parsed.articles.length > 0 &&
        (isEditorialTab || parsed.articles.some((a) => Boolean(a.imageUrl)))
      ) {
        cachedArticles = parsed.articles.map(sanitizeArticle);
      }
    }
  } catch {}

  if (cachedArticles && !forceRefresh) {
    rememberArticlesInSession(cachedArticles);
  }

  if (!forceRefresh && cachedArticles) {
    try {
      const cachedRaw =
        sessionStorage.getItem(cacheKey) ||
        localStorage.getItem(cacheKey);
      const cachedAge = cachedRaw ? Date.now() - (JSON.parse(cachedRaw).timestamp || 0) : Infinity;
      if (cachedAge < 10 * 60 * 1000) {
        return cachedArticles;
      }
      setTimeout(() => {
        getLiveNews(category, country, true).catch(() => {});
      }, 0);
      return cachedArticles;
    } catch {
      return cachedArticles;
    }
  }

  // 1. Query Spring Boot backend (/api/news)
  let backendArticles = [];
  try {
    const res = await api.get('/api/news', {
      params: { country, category, forceRefresh },
      timeout: 3500,
    });
    if (res.data && Array.isArray(res.data) && res.data.length > 0) {
      backendArticles = res.data.map(sanitizeArticle);
      saveLocalCachedEditorial(backendArticles);
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), articles: backendArticles }));
        localStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), articles: backendArticles }));
      } catch {}
    }
  } catch (backendErr) {
    console.warn('Backend /api/news unavailable, using live client News APIs:', backendErr?.message);
  }

  const backendRealImageCount = backendArticles.filter((a) => !a.editorial && Boolean(a.imageUrl)).length;

  // Return backend articles directly if on an editorial tab OR if the backend already returned real press images
  if ((isEditorialTab && backendArticles.length > 0) || backendRealImageCount >= 3) {
    rememberArticlesInSession(backendArticles);
    try {
      sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), articles: backendArticles }));
      localStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), articles: backendArticles }));
    } catch {}
    return backendArticles;
  }

  // 2. If backend is cold-starting OR running an older image-less build, fetch real press-photo News APIs directly!
  const clientArticles = await fetchClientPhotoRichNews(country, category);
  if (clientArticles.length > 0) {
    // Keep any user-published editorial articles alongside the live photo-backed API stories
    const customEditorials = backendArticles.filter((a) => a.editorial && a.dbId);
    const merged = [...customEditorials.filter((a) => Boolean(a.imageUrl)), ...clientArticles];
    rememberArticlesInSession(merged);
    if (merged.some((a) => Boolean(a.imageUrl))) {
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), articles: merged }));
        localStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), articles: merged }));
      } catch {}
    }
    return merged;
  }

  if (backendArticles.length > 0) {
    rememberArticlesInSession(backendArticles);
    return backendArticles;
  }

  const fallback = FALLBACK_NEWS.map(sanitizeArticle);
  rememberArticlesInSession(fallback);
  return fallback;
}

export async function getNewsArticleBySlug(slug) {
  if (!slug) return null;
  const cleanSlug = decodeURIComponent(String(slug).trim());

  try {
    const res = await api.get(`/api/news/article/${encodeURIComponent(cleanSlug)}`, { timeout: 4500 });
    if (res?.data) {
      const clean = sanitizeArticle(res.data);
      rememberArticlesInSession([clean]);
      return clean;
    }
  } catch {}

  try {
    const mapRaw = sessionStorage.getItem('gio_news_slug_map_v3');
    if (mapRaw) {
      const map = JSON.parse(mapRaw);
      if (map[cleanSlug]) return sanitizeArticle(map[cleanSlug]);
    }
  } catch {}

  const pool = [...(getLocalCachedEditorial() || []), ...FALLBACK_NEWS].map(sanitizeArticle);
  return pool.find((a) => a.slug === cleanSlug || String(a.id) === cleanSlug) || null;
}

export async function compressNewsImage(file, { maxWidth = 1280, maxHeight = 960, quality = 0.85 } = {}) {
  if (!file || typeof document === 'undefined' || !file.type?.startsWith('image/')) {
    return { file, suggestedAspect: '16:9' };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      const origW = img.naturalWidth || 1280;
      const origH = img.naturalHeight || 720;
      const ratio = origW / Math.max(1, origH);
      const suggestedAspect = ratio < 1.52 ? '4:3' : '16:9';

      let targetW = origW;
      let targetH = origH;
      if (targetW > maxWidth) {
        targetH = Math.round((targetH * maxWidth) / targetW);
        targetW = maxWidth;
      }
      if (targetH > maxHeight) {
        targetW = Math.round((targetW * maxHeight) / targetH);
        targetH = maxHeight;
      }

      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const baseName = (file.name || 'news-photo').replace(/\.[^.]+$/, '');
        canvas.toBlob(
          (webpBlob) => {
            if (webpBlob && webpBlob.type === 'image/webp') {
              const compressedFile = new File([webpBlob], `${baseName}.webp`, {
                type: 'image/webp',
                lastModified: Date.now(),
              });
              resolve({ file: compressedFile, suggestedAspect, width: targetW, height: targetH });
            } else {
              canvas.toBlob(
                (jpgBlob) => {
                  if (jpgBlob) {
                    const jpgFile = new File([jpgBlob], `${baseName}.jpg`, {
                      type: 'image/jpeg',
                      lastModified: Date.now(),
                    });
                    resolve({ file: jpgFile, suggestedAspect, width: targetW, height: targetH });
                  } else {
                    resolve({ file, suggestedAspect });
                  }
                },
                'image/jpeg',
                quality
              );
            }
          },
          'image/webp',
          quality
        );
      } catch {
        resolve({ file, suggestedAspect });
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve({ file, suggestedAspect: '16:9' });
    };

    img.src = objUrl;
  });
}

export async function uploadNewsImage(rawFile) {
  const { file, suggestedAspect } = await compressNewsImage(rawFile);
  const formData = new FormData();
  formData.append('file', file);
  const res = await api.post('/api/news/upload-image', formData);
  return {
    ...res.data,
    url: resolveBackendUrl(res.data?.url),
    rawUrl: res.data?.url,
    suggestedAspect,
  };
}

export function clearNewsSessionCache() {
  if (typeof window === 'undefined') return;
  try {
    const keysToDelete = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith('gio_news_v')) {
        keysToDelete.push(k);
      }
    }
    keysToDelete.forEach((k) => sessionStorage.removeItem(k));

    const localKeysToDelete = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('gio_news_v')) {
        localKeysToDelete.push(k);
      }
    }
    localKeysToDelete.forEach((k) => localStorage.removeItem(k));
  } catch {}
}

export async function createNewsArticle(payload) {
  const res = await api.post('/api/news', payload);
  clearNewsSessionCache();
  const clean = sanitizeArticle(res.data);
  rememberArticlesInSession([clean]);
  return clean;
}

export async function updateNewsArticle(dbId, payload) {
  const res = await api.put(`/api/news/${dbId}`, payload);
  clearNewsSessionCache();
  const clean = sanitizeArticle(res.data);
  rememberArticlesInSession([clean]);
  return clean;
}

export async function deleteNewsArticle(dbId) {
  const res = await api.delete(`/api/news/${dbId}`);
  clearNewsSessionCache();
  return res.data;
}
