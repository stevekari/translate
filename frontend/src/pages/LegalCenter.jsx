import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import '../styles/legal.css';

const TABS = [
  { id: 'about', label: 'About GioStex', icon: 'fa-solid fa-sparkles' },
  { id: 'privacy', label: 'Privacy Policy', icon: 'fa-solid fa-user-shield' },
  { id: 'terms', label: 'Terms of Service', icon: 'fa-solid fa-file-contract' },
  { id: 'cookies', label: 'Cookies', icon: 'fa-solid fa-cookie-bite' },
  { id: 'ad-choices', label: 'Ad Choices', icon: 'fa-solid fa-sliders' },
];

const PREF_STORAGE_KEY = 'giochat_privacy_preferences';

function loadPreferences() {
  try {
    const raw = localStorage.getItem(PREF_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        functionalStorage: parsed.functionalStorage !== false,
        diagnostics: Boolean(parsed.diagnostics),
        adPersonalization: Boolean(parsed.adPersonalization),
      };
    }
  } catch {
    // ignore invalid local storage
  }
  return {
    functionalStorage: true,
    diagnostics: false,
    adPersonalization: false,
  };
}

export default function LegalCenter({ defaultTab = 'about' }) {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [prefs, setPrefs] = useState(loadPreferences);
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    setActiveTab(defaultTab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [defaultTab]);

  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    const routeMap = {
      about: '/about',
      privacy: '/privacy',
      terms: '/terms',
      cookies: '/cookies',
      'ad-choices': '/ad-choices',
    };
    navigate(routeMap[tabId] || '/legal', { replace: true });
  };

  const updatePref = (key) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
    setSavedNotice('Preferences saved on this device.');
    setTimeout(() => setSavedNotice(''), 2500);
  };

  return (
    <div className="legal-center-page">
      <div className="legal-center-shell">
        <section className="legal-hero-card">
          <div className="legal-hero-top">
            <span className="legal-brand-badge">
              <i className="fa-solid fa-globe" /> GioStex Trust &amp; Legal Center
            </span>
            <Link to={isAuthenticated ? '/home' : '/login'} className="legal-back-link">
              <i className="fa-solid fa-arrow-left" />
              <span>{isAuthenticated ? 'Back to GioStex' : 'Back to Sign In'}</span>
            </Link>
          </div>

          <h1>Built for Real-Time Global Connection &amp; Privacy</h1>
          <p className="legal-hero-subtitle">
            GioStex connects friends and families across languages with instant translation, HD live dual-view video and voice calling,
            voice/video notes, and community moments — engineered so you stay in control of your conversations, contacts, and data.
          </p>

          <div className="legal-meta-row">
            <span><i className="fa-regular fa-calendar" /> Effective: December 2026</span>
            <span><i className="fa-solid fa-building-shield" /> Operated by GioStex</span>
            <span><i className="fa-regular fa-envelope" /> Support: support@gios.chat</span>
          </div>
        </section>

        <nav className="legal-tabs-bar" aria-label="Legal and policy sections">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`legal-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => handleSelectTab(tab.id)}
            >
              <i className={tab.icon} />
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>

        <article className="legal-content-card">
          {activeTab === 'about' && (
            <>
              <header className="legal-doc-header">
                <h2><i className="fa-solid fa-sparkles" /> About GioStex</h2>
                <p className="legal-doc-lead">
                  Language should never keep people apart. GioStex brings multilingual messaging, natural speech translation,
                  peer-to-peer calling, and trusted community spaces into one fast Progressive Web App.
                </p>
              </header>

              <div className="legal-highlight-grid">
                <div className="legal-highlight-box">
                  <i className="fa-solid fa-language" />
                  <h4>Live Multilingual Chat</h4>
                  <p>Send messages in your own language and let friends read or hear them automatically in theirs across 100+ languages.</p>
                </div>
                <div className="legal-highlight-box">
                  <i className="fa-solid fa-video" />
                  <h4>Dual-View Video &amp; Voice Calls</h4>
                  <p>Cross-network WebRTC calling with TURN relay support, live dual camera view, corner toggle, and instant swap.</p>
                </div>
                <div className="legal-highlight-box">
                  <i className="fa-solid fa-user-check" />
                  <h4>Friends-First Messaging</h4>
                  <p>Connect safely: friend requests stay in your Friends list, and direct chat &amp; community visibility stay limited to accepted friends.</p>
                </div>
                <div className="legal-highlight-box">
                  <i className="fa-solid fa-wand-magic-sparkles" />
                  <h4>GioAI &amp; Voice Polos</h4>
                  <p>Record voice notes, quick video polos, check live news &amp; sports, and get instant in-chat AI language help.</p>
                </div>
              </div>

              <section className="legal-section">
                <h3>1. Our Mission</h3>
                <p>
                  GioStex was crafted to help families, international friends, travelers, and teams talk effortlessly — whether
                  texting across time zones or hopping onto a live video call across continents.
                </p>
              </section>

              <section className="legal-section">
                <h3>2. Core Principles</h3>
                <ul>
                  <li><strong>Consent-Based Social Graph:</strong> You choose who enters your circle. Non-friends cannot message you directly or inspect your friends-only community management space.</li>
                  <li><strong>Low-Latency Media:</strong> Audio and video calls stream peer-to-peer over encrypted WebRTC channels (DTLS/SRTP) with global TURN relay fallback when networks require it.</li>
                  <li><strong>Zero Ad-Surveillance:</strong> GioStex does not sell your message history, call metadata, or friend graph to advertising brokers.</li>
                </ul>
              </section>
            </>
          )}

          {activeTab === 'privacy' && (
            <>
              <header className="legal-doc-header">
                <h2><i className="fa-solid fa-user-shield" /> Privacy Policy</h2>
                <p className="legal-doc-lead">
                  Your trust matters more than anything else. This Privacy Policy explains what information GioStex collects,
                  how it is used to deliver translation and communication features, and how you control it.
                </p>
              </header>

              <section className="legal-section">
                <h3>1. Information You Provide</h3>
                <ul>
                  <li><strong>Account Details:</strong> Username, display name, email address, hashed password (using BCrypt) or OAuth sign-in details (such as Google or Supabase Auth), profile photo, bio, and preferred language settings.</li>
                  <li><strong>Messages &amp; Shared Media:</strong> Text messages, translated snippets, reactions, replies, voice recordings, video polos, documents, and community posts or comments you choose to share with accepted friends.</li>
                  <li><strong>Friend Connections &amp; Safety Actions:</strong> Friend requests you send or accept, block lists, and support/feedback submissions.</li>
                </ul>
              </section>

              <section className="legal-section">
                <h3>2. Camera, Microphone &amp; Real-Time Calls</h3>
                <ul>
                  <li><strong>Explicit Device Permission:</strong> GioStex accesses your camera or microphone only when you start or accept a voice/video call or record a voice note, video polo, or voice translation.</li>
                  <li><strong>Encrypted Transmission:</strong> Live WebRTC audio and video streams are encrypted in transit (DTLS-SRTP) directly between participants or relayed transiently over TURN servers when needed to traverse firewalls — live call video and audio streams are not recorded or stored by GioStex.</li>
                  <li><strong>Call Records:</strong> Minimal call metadata (participants, audio/video type, and missed or completed status) may be shown in your Calls history.</li>
                </ul>
              </section>

              <section className="legal-section">
                <h3>3. How We Use Information</h3>
                <ul>
                  <li>To authenticate your account, deliver real-time WebSocket messages, and enforce friends-only messaging and blocking protections.</li>
                  <li>To translate messages into your chosen language and provide optional GioAI writing, cultural dictionary, or pronunciation assistance.</li>
                  <li>To store uploaded avatars and media assets reliably (such as via Supabase Storage or protected backend storage) and improve app stability.</li>
                  <li>To protect against brute-force logins, spam, abuse, and unauthorized access.</li>
                </ul>
              </section>

              <section className="legal-section">
                <h3>4. Data Sharing &amp; Third-Party Services</h3>
                <p>
                  We <strong>never sell</strong> your personal data. Trusted infrastructure providers are used strictly to operate core app functionality:
                </p>
                <ul>
                  <li><strong>Cloud Database &amp; Media Storage (e.g., Supabase):</strong> Persisting your account data, conversations, and uploaded media securely.</li>
                  <li><strong>Real-Time Translation &amp; AI Inference (e.g., Cloudflare Workers AI / translation engines):</strong> Processing text/prompts you ask to translate or assist with.</li>
                  <li><strong>WebRTC Network Traversal (STUN/TURN, e.g., Cloudflare Realtime):</strong> Establishing cross-network calls cleanly across Wi-Fi and mobile data.</li>
                </ul>
              </section>

              <section className="legal-section">
                <h3>5. Your Controls &amp; Rights</h3>
                <ul>
                  <li><strong>Edit or Remove Content:</strong> Edit or delete your sent messages, remove posts, update profile details, or change your preferred language at any time.</li>
                  <li><strong>Block &amp; Manage Friends:</strong> Unfriend or block any account directly from a profile modal or conversation tools to stop all messages and calls immediately.</li>
                  <li><strong>Account Deletion:</strong> Delete your account anytime in <strong>Settings</strong>. Deleting your account removes active profile access while retaining only minimal anti-abuse / re-registration audit records where required.</li>
                </ul>
              </section>
            </>
          )}

          {activeTab === 'terms' && (
            <>
              <header className="legal-doc-header">
                <h2><i className="fa-solid fa-file-contract" /> Terms of Service</h2>
                <p className="legal-doc-lead">
                  By creating a GioStex account or using GioStex services, you agree to use the platform safely, lawfully, and respectfully.
                </p>
              </header>

              <section className="legal-section">
                <h3>1. Eligibility &amp; Account Responsibility</h3>
                <ul>
                  <li>You must be at least 13 years old (or the minimum legal age in your country) to register for GioStex.</li>
                  <li>You are responsible for keeping your password secure and for activity occurring under your account. Provide accurate registration details and do not impersonate other people or brands.</li>
                </ul>
              </section>

              <section className="legal-section">
                <h3>2. Respectful Community &amp; Acceptable Use</h3>
                <ul>
                  <li><strong>Friends-Only Respect:</strong> Do not harass, spam, stalk, threaten, or send unwanted explicit or unlawful content to other users.</li>
                  <li><strong>No Abuse or Exploitation:</strong> Do not attempt to bypass friend-request restrictions, security controls, rate limits, or WebRTC signaling endpoints, or upload malware.</li>
                  <li><strong>Enforcement:</strong> We may restrict, lock, or remove accounts or content that violate these rules or pose safety or security risks.</li>
                </ul>
              </section>

              <section className="legal-section">
                <h3>3. User Content &amp; AI Translation Notice</h3>
                <ul>
                  <li>You keep ownership of the photos, videos, messages, and posts you create. You grant GioStex a limited license solely to transmit, translate, store, and display that content to the recipients or audiences you select.</li>
                  <li>Automated translations and GioAI answers are provided for convenience and cross-language understanding; nuance can vary, so always double-check critical legal, medical, or financial information.</li>
                </ul>
              </section>

              <section className="legal-section">
                <h3>4. Service Availability &amp; Disclaimers</h3>
                <p>
                  We continuously improve GioStex, add features, and work to keep calls and messaging fast and dependable. However,
                  because real-time messaging and WebRTC video depend on third-party networks, internet connectivity, and browser hardware,
                  GioStex is provided &ldquo;as is&rdquo; without uninterrupted uptime guarantees and is not intended for emergency calling (e.g., 911 / 112).
                </p>
              </section>
            </>
          )}

          {activeTab === 'cookies' && (
            <>
              <header className="legal-doc-header">
                <h2><i className="fa-solid fa-cookie-bite" /> Cookies &amp; Local Storage Policy</h2>
                <p className="legal-doc-lead">
                  GioStex keeps browser storage minimal and transparent. We primarily use secure tokens and local preferences so
                  the app feels instant — not tracking cookies that follow you around the web.
                </p>
              </header>

              <section className="legal-section">
                <h3>1. Strictly Necessary Storage (Always Active)</h3>
                <ul>
                  <li><strong>Authentication Session (`token`, `user`):</strong> Keeps you signed in safely and authenticates API requests and WebSocket chat connections.</li>
                  <li><strong>Security Protections:</strong> Supports rate-limiting and CSRF/session integrity so unauthorized actors cannot access your chats.</li>
                </ul>
              </section>

              <section className="legal-section">
                <h3>2. Functional Preferences &amp; Offline PWA Cache</h3>
                <ul>
                  <li><strong>Language &amp; Translation Settings:</strong> Remembers your preferred display language, chat auto-translate toggle, and voice/fading immersion choices.</li>
                  <li><strong>Appearance &amp; Presence Status (`gio_user_status`, theme):</strong> Preserves dark/light UI choices and your online/busy indicator.</li>
                  <li><strong>Service Worker Assets:</strong> Caches static app files (`sw.js`) for faster reloads and Progressive Web App home-screen support.</li>
                </ul>
              </section>

              <div className="legal-pref-panel">
                <div className="legal-pref-row">
                  <div className="legal-pref-info">
                    <strong>Essential Auth &amp; Security Storage</strong>
                    <span>Required for login, WebSockets, and friend messaging protection.</span>
                  </div>
                  <button type="button" className="legal-toggle-btn enabled" disabled>
                    Always Active
                  </button>
                </div>

                <div className="legal-pref-row">
                  <div className="legal-pref-info">
                    <strong>Functional Convenience Preferences</strong>
                    <span>Remembers theme, language, and UI comfort choices on this device.</span>
                  </div>
                  <button
                    type="button"
                    className={`legal-toggle-btn ${prefs.functionalStorage ? 'enabled' : ''}`}
                    onClick={() => updatePref('functionalStorage')}
                  >
                    {prefs.functionalStorage ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="legal-pref-row">
                  <div className="legal-pref-info">
                    <strong>Anonymous Call &amp; App Diagnostics</strong>
                    <span>Optional client-side performance signals to help detect call connection drops.</span>
                  </div>
                  <button
                    type="button"
                    className={`legal-toggle-btn ${prefs.diagnostics ? 'enabled' : ''}`}
                    onClick={() => updatePref('diagnostics')}
                  >
                    {prefs.diagnostics ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                {savedNotice && (
                  <span className="legal-saved-toast">
                    <i className="fa-solid fa-circle-check" /> {savedNotice}
                  </span>
                )}
              </div>
            </>
          )}

          {activeTab === 'ad-choices' && (
            <>
              <header className="legal-doc-header">
                <h2><i className="fa-solid fa-sliders" /> Ad Choices &amp; Zero-Tracking Pledge</h2>
                <p className="legal-doc-lead">
                  Right now, GioStex operates <strong>100% ad-free</strong> without third-party advertising networks, behavioral
                  ad pixels, or cross-site tracking scripts.
                </p>
              </header>

              <section className="legal-section">
                <h3>1. Our Stance on Advertising</h3>
                <ul>
                  <li><strong>Private Conversations Stay Private:</strong> Your direct messages, translated texts, voice notes, video polos, and video/voice calls are never scanned for targeted advertising.</li>
                  <li><strong>No Third-Party Ad Trackers:</strong> We do not embed third-party programmatic ad exchanges or sell user profiles to data brokers.</li>
                </ul>
              </section>

              <section className="legal-section">
                <h3>2. Future Community Promotions &amp; Your Choice</h3>
                <p>
                  If GioStex ever introduces clearly labeled community recommendations, sports/news partner placements, or optional
                  promotions in the future, they will be strictly separated from private chats and calls — and you can opt out of personalization right here.
                </p>
              </section>

              <div className="legal-pref-panel">
                <div className="legal-pref-row">
                  <div className="legal-pref-info">
                    <strong>Personalized Recommendations &amp; Ad Relevance</strong>
                    <span>Off by default. Keep disabled for strictly non-personalized content only.</span>
                  </div>
                  <button
                    type="button"
                    className={`legal-toggle-btn ${prefs.adPersonalization ? 'enabled' : ''}`}
                    onClick={() => updatePref('adPersonalization')}
                  >
                    {prefs.adPersonalization ? 'Allowed' : 'Opted Out'}
                  </button>
                </div>

                {savedNotice && (
                  <span className="legal-saved-toast">
                    <i className="fa-solid fa-circle-check" /> {savedNotice}
                  </span>
                )}
              </div>
            </>
          )}
        </article>
      </div>
    </div>
  );
}
