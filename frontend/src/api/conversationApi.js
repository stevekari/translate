import api from './axios';

export function startConversation(friendId) {
  return api.post('/conversations/start', { friendId }).then((res) => res.data);
}

export function sendFriendRequest(friendId) {
  return api.post('/conversations/start', { friendId: Number(friendId) })
    .catch((err) => {
      if (err?.response?.status === 401) throw err;
      return api.post('/conversations/request', { friendId: Number(friendId) });
    })
    .then((res) => res.data);
}

export function resendChatRequest(conversationId, friendId) {
  if (friendId) {
    return sendFriendRequest(friendId);
  }
  if (conversationId) {
    return api.post(`/conversations/${conversationId}/resend`)
      .catch(() => api.post('/conversations/start', { conversationId: Number(conversationId) }))
      .then((res) => res.data);
  }
  return Promise.resolve(null);
}

export function getConversationWithUser(friendId) {
  if (!friendId) return Promise.resolve(null);
  return api.get(`/conversations/with/${friendId}`).then((res) => res.data).catch(() => null);
}

export function getConversationDetails(conversationId) {
  if (!conversationId) return Promise.resolve(null);
  return api.get(`/conversations/${conversationId}`).then((res) => res.data).catch(() => null);
}

export function acceptChatRequest(conversationId) {
  if (!conversationId) return Promise.resolve(null);
  return api.post(`/conversations/${conversationId}/accept`).then((res) => res.data);
}

export function declineChatRequest(conversationId) {
  if (!conversationId) return Promise.resolve(null);
  return api.post(`/conversations/${conversationId}/decline`).then((res) => res.data);
}

export function cancelChatRequest(conversationId) {
  if (!conversationId) return Promise.resolve(null);
  return api.post(`/conversations/${conversationId}/cancel`).then((res) => res.data);
}

export function getMyConversations() {
  return api.get('/conversations/mine').then((res) => Array.isArray(res.data) ? res.data : []).catch(() => []);
}


export function getMessages(conversationId) {
  if (!conversationId) return Promise.resolve([]);
  return api
    .get(`/conversations/${conversationId}/messages`)
    .then((res) => (Array.isArray(res.data) ? res.data : []))
    .catch(() => []);
}

export function sendMessageRest(conversationId, content, replyToId = null, replyToSenderName = null, replyToContent = null) {
  return api.post('/messages/send', {
    conversationId,
    content,
    replyToId,
    replyToSenderName,
    replyToContent
  }).then((res) => res.data);
}

export async function markConversationAsRead(conversationId) {
  if (!conversationId) return {};
  try {
    const res = await api.post(`/conversations/${conversationId}/read`);
    return res.data || {};
  } catch (err) {
    return {};
  }
}

export async function editMessage(messageId, content) {
  if (!messageId) return {};
  try {
    const res = await api.put(`/conversations/messages/${messageId}`, { content });
    return res.data || {};
  } catch (err) {
    return {};
  }
}

export async function deleteMessage(messageId) {
  if (!messageId) return {};
  try {
    const res = await api.delete(`/conversations/messages/${messageId}`);
    return res.data || {};
  } catch (err) {
    return {};
  }
}

export function uploadMediaFile(file, kind = 'file') {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('kind', kind);
  return api.post('/media/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }).then((res) => res.data);
}

export function getCalls() {
  return api.get('/conversations/calls').then((res) => Array.isArray(res.data) ? res.data : []).catch(() => []);
}

const TRANSLATION_CACHE_LIMIT = 500;
const messageTranslationCache = new Map();
const quickTranslationCache = new Map();
const inflightTranslations = new Map();

function rememberCache(map, key, value) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= TRANSLATION_CACHE_LIMIT) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

async function browserTranslateFallback(text, targetLang, sourceLang = 'auto') {
  const cleanText = String(text || '').trim();
  if (!cleanText) return null;
  const tl = String(targetLang || 'en').trim().toLowerCase().split(/[-_]/)[0];
  let sl = sourceLang && sourceLang !== 'auto' ? String(sourceLang).trim().toLowerCase().split(/[-_]/)[0] : 'auto';
  if (sl === tl) sl = 'auto';

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&dt=ld&q=${encodeURIComponent(cleanText)}`;
    const resp = await fetch(url);
    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = data[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('').trim();
        const detected = typeof data[2] === 'string' && data[2] ? data[2] : sl === 'auto' ? (tl === 'en' ? 'es' : 'en') : sl;
        if (translated) {
          return {
            originalText: cleanText,
            translatedText: translated,
            sourceLanguage: detected,
            targetLanguage: tl,
          };
        }
      }
    }
  } catch {
    // Ignore CORS/network errors and try next fallback
  }

  try {
    const mmSource = sl === 'auto' ? (tl === 'en' ? 'es' : 'en') : sl;
    if (mmSource !== tl) {
      const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleanText)}&langpair=${encodeURIComponent(`${mmSource}|${tl}`)}`;
      const resp = await fetch(mmUrl);
      if (resp.ok) {
        const json = await resp.json();
        const translated = json?.responseData?.translatedText;
        if (translated && !String(translated).startsWith('MYMEMORY WARNING')) {
          return {
            originalText: cleanText,
            translatedText: String(translated).trim(),
            sourceLanguage: mmSource,
            targetLanguage: tl,
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

export async function translateMessage(messageId, targetLanguage, rawTextHint = '') {
  if (!messageId) return null;
  const normLang = String(targetLanguage || 'en').trim().toLowerCase().split(/[-_]/)[0];
  const key = `msg:${messageId}:${normLang}`;
  if (messageTranslationCache.has(key)) {
    return messageTranslationCache.get(key);
  }
  if (inflightTranslations.has(key)) {
    return inflightTranslations.get(key);
  }
  const req = api
    .post(`/messages/${messageId}/translate`, { targetLanguage: normLang })
    .then(async (res) => {
      let data = res?.data;
      const hint = String(rawTextHint || '').trim().toLowerCase();
      const got = String(data?.translatedText || '').trim().toLowerCase();
      const unchangedCrossLang =
        hint &&
        (!got ||
          (got === hint &&
            String(data?.sourceLanguage || '').toLowerCase() !== normLang));
      const falseSameLang =
        hint &&
        got === hint &&
        String(data?.sourceLanguage || '').toLowerCase() === normLang &&
        /[áéíóúñ¿¡]|\b(fuiste|ayer|tengo|dinero|porque|hombre|hola|como|estas|quiero|necesito|voy|para|gracias|amigo)\b/i.test(hint) &&
        normLang === 'en';

      if ((unchangedCrossLang || falseSameLang) && rawTextHint) {
        const browserRes = await browserTranslateFallback(rawTextHint, normLang);
        if (browserRes?.translatedText && browserRes.translatedText.trim().toLowerCase() !== hint) {
          data = { ...data, ...browserRes, messageId };
        }
      }

      if (data?.translatedText && (!hint || data.translatedText.trim().toLowerCase() !== hint)) {
        rememberCache(messageTranslationCache, key, data);
      }
      return data;
    })
    .finally(() => {
      inflightTranslations.delete(key);
    });
  inflightTranslations.set(key, req);
  return req;
}

export async function getMessageTranslations(messageId) {
  if (!messageId) return [];
  const res = await api.get(`/messages/${messageId}/translations`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function quickTranslate(text, targetLanguage, sourceLanguage) {
  if (!text) return null;
  const normTarget = String(targetLanguage || 'en').trim().toLowerCase();
  const normSource = sourceLanguage && sourceLanguage !== 'auto'
    ? String(sourceLanguage).trim().toLowerCase()
    : 'auto';
  const key = `qt:${normSource}:${normTarget}:${String(text).trim()}`;
  if (quickTranslationCache.has(key)) {
    return quickTranslationCache.get(key);
  }
  if (inflightTranslations.has(key)) {
    return inflightTranslations.get(key);
  }
  const payload = { text, targetLanguage: normTarget };
  if (normSource !== 'auto') {
    payload.sourceLanguage = normSource;
  }
  const req = api
    .post('/translate/quick', payload)
    .then(async (res) => {
      let data = res?.data;
      const origLower = String(text).trim().toLowerCase();
      const gotLower = String(data?.translatedText || '').trim().toLowerCase();
      if (!gotLower || (gotLower === origLower && normSource !== normTarget)) {
        const browserRes = await browserTranslateFallback(text, normTarget, normSource);
        if (browserRes?.translatedText) {
          data = browserRes;
        }
      }
      const changed = data?.translatedText && String(data.translatedText).trim().toLowerCase() !== origLower;
      const samePair = normSource !== 'auto' && normSource === normTarget;
      if (data && (changed || samePair)) {
        rememberCache(quickTranslationCache, key, data);
      }
      return data;
    })
    .catch(async () => {
      const browserRes = await browserTranslateFallback(text, normTarget, normSource);
      return browserRes;
    })
    .finally(() => {
      inflightTranslations.delete(key);
    });
  inflightTranslations.set(key, req);
  return req;
}

export async function reactToMessage(messageId, emoji) {
  if (!messageId || !emoji) return null;
  const res = await api.post(`/messages/${messageId}/react`, { emoji });
  return res.data;
}

export function deleteConversation(conversationId) {
  if (!conversationId) return Promise.resolve(null);
  return api.delete(`/conversations/${conversationId}`).then((res) => res.data).catch(() => ({}));
}

export function deleteConversationWithUser(friendId) {
  if (!friendId) return Promise.resolve(null);
  return api.delete(`/conversations/with/${friendId}`).then((res) => res.data).catch(() => ({}));
}


