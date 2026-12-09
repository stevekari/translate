import { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  confirmPasswordReset,
  login,
  loginWithFirebaseApi,
  recoverWithFirebaseApi,
  requestPasswordReset,
  extractAuthErrorMessage,
} from '../api/authApi';
import {
  sendFirebaseRecoveryEmail,
  signInWithFirebaseEmail,
  confirmFirebaseEmailResetCode,
  sendFirebaseSmsRecoveryCode,
  verifyFirebaseSmsRecoveryCode,
} from '../firebase';
import { useLanguage } from '../contexts/LanguageContext';
import GoogleSignInButton from '../components/GoogleSignInButton';
import { quickTranslate } from '../api/conversationApi';
import { useAuthFormStrings } from '../utils/authI18n';
import gcLogo from '../assets/giostex-logo.jpeg';
import loginIntroBg from '../assets/login-intro-bg.jpg';

const RTL_LANGS = new Set(['ar', 'he', 'ur', 'fa']);

const INTRO_SUMMARIES = {
  en: {
    badge: 'Global Messenger',
    title: 'Chat & call in any language.',
    summary: 'Connect with family and friends worldwide through instant translation and clear voice & video calls.',
    chips: ['Live Translate', 'Voice & Video', 'Family & Friends'],
  },
  es: {
    badge: 'Mensajería Global',
    title: 'Chatea y llama en cualquier idioma.',
    summary: 'Conecta con tu familia y amigos en todo el mundo con traducción instantánea y llamadas claras de voz y video.',
    chips: ['Traducción en vivo', 'Voz y Video', 'Familia y Amigos'],
  },
  tw: {
    badge: 'Wiase Nkitahodi',
    title: 'Di nkɔmmɔ na frɛ wɔ kasa biara mu.',
    summary: 'Ne w’abusua ne nnamfo a wɔwɔ wiase nyinaa nni nkitaho wɔ kasa nkyerɛaseɛ ntɛmntɛm ne nne ne video frɛ a emu da hɔ mu.',
    chips: ['Kasa Nkyerɛaseɛ', 'Nne & Video Frɛ', 'Abusua & Nnamfo'],
  },
  fr: {
    badge: 'Messagerie Mondiale',
    title: 'Discutez et appelez dans toutes les langues.',
    summary: 'Restez proche de votre famille et de vos amis grâce à la traduction instantanée et aux appels audio et vidéo clairs.',
    chips: ['Traduction en direct', 'Voix & Vidéo', 'Famille & Amis'],
  },
  de: {
    badge: 'Globaler Messenger',
    title: 'Chatten & telefonieren in jeder Sprache.',
    summary: 'Bleibe weltweit mit Familie und Freunden verbunden – mit Sofortübersetzung und klaren Sprach- und Videoanrufen.',
    chips: ['Live-Übersetzung', 'Sprache & Video', 'Familie & Freunde'],
  },
  pt: {
    badge: 'Mensageiro Global',
    title: 'Converse e ligue em qualquer idioma.',
    summary: 'Conecte-se com família e amigos no mundo todo com tradução instantânea e chamadas claras de voz e vídeo.',
    chips: ['Tradução ao vivo', 'Voz e Vídeo', 'Família e Amigos'],
  },
  nl: {
    badge: 'Wereldwijde Messenger',
    title: 'Chat en bel in elke taal.',
    summary: 'Blijf wereldwijd verbonden met familie en vrienden via directe vertaling en heldere spraak- en videogesprekken.',
    chips: ['Live vertaling', 'Spraak & Video', 'Familie & Vrienden'],
  },
  it: {
    badge: 'Messaggeria Globale',
    title: 'Chatta e chiama in qualsiasi lingua.',
    summary: 'Connettiti con famiglia e amici nel mondo grazie alla traduzione istantanea e chiamate vocali e video nitide.',
    chips: ['Traduzione live', 'Voce e Video', 'Famiglia e Amici'],
  },
  ar: {
    badge: 'مراسلة عالمية',
    title: 'تحدث واتصل بأي لغة.',
    summary: 'تواصل مع العائلة والأصدقاء حول العالم بترجمة فورية ومكالمات صوتية ومرئية واضحة.',
    chips: ['ترجمة فورية', 'صوت وفيديو', 'العائلة والأصدقاء'],
  },
  zh: {
    badge: '全球即时通讯',
    title: '用任何语言畅聊与通话。',
    summary: '通过即时翻译和清晰的语音视频通话，与世界各地的家人和朋友轻松联系。',
    chips: ['实时翻译', '语音与视频', '家人与朋友'],
  },
  ja: {
    badge: 'グローバルメッセンジャー',
    title: 'あらゆる言語でチャット＆通話。',
    summary: 'リアルタイム翻訳とクリアな音声・ビデオ通話で、世界中の家族や友人とつながりましょう。',
    chips: ['リアルタイム翻訳', '音声＆ビデオ', '家族＆友だち'],
  },
  ru: {
    badge: 'Глобальный мессенджер',
    title: 'Общайтесь и звоните на любом языке.',
    summary: 'Будьте на связи с семьёй и друзьями по всему миру благодаря мгновенному переводу и чётким звонкам.',
    chips: ['Живой перевод', 'Голос и видео', 'Семья и друзья'],
  },
  hi: {
    badge: 'ग्लोबल मैसेंजर',
    title: 'किसी भी भाषा में चैट और कॉल करें।',
    summary: 'तुरंत अनुवाद और स्पष्ट वॉइस व वीडियो कॉल के साथ दुनिया भर में परिवार और दोस्तों से जुड़ें।',
    chips: ['लाइव अनुवाद', 'वॉइस और वीडियो', 'परिवार और दोस्त'],
  },
  ko: {
    badge: '글로벌 메신저',
    title: '모든 언어로 채팅하고 통화하세요.',
    summary: '실시간 번역과 선명한 음성·영상 통화로 전 세계 가족 및 친구와 연결하세요.',
    chips: ['실시간 번역', '음성 및 영상', '가족 및 친구'],
  },
  tr: {
    badge: 'Küresel Mesajlaşma',
    title: 'İstediğiniz dilde sohbet edin ve arayın.',
    summary: 'Anında çeviri ve net sesli/görüntülü aramalarla dünyadaki aileniz ve arkadaşlarınızla bağ kurun.',
    chips: ['Canlı Çeviri', 'Ses ve Görüntü', 'Aile ve Arkadaşlar'],
  },
  sw: {
    badge: 'Ujumbe wa Kimataifa',
    title: 'Piga gumzo na simu kwa lugha yoyote.',
    summary: 'Ungana na familia na marafiki duniani kote kwa tafsiri ya papo hapo na simu safi za sauti na video.',
    chips: ['Tafsiri ya Moja kwa Moja', 'Sauti na Video', 'Familia na Marafiki'],
  },
  yo: {
    badge: 'Ìbánisọ̀rọ̀ Àgbáyé',
    title: 'Bá ara yín sọ̀rọ̀ ní èdèikédè.',
    summary: 'Sopọ̀ mọ́ ẹbí àti ọ̀rẹ́ káàkiri àgbáyé pẹ̀lú ìtumọ̀ lẹ́sẹ̀kẹsẹ̀ àti ìpè ohùn àti fídíò tó mọ́ kedere.',
    chips: ['Ìtumọ̀ Lẹ́sẹ̀kẹsẹ̀', 'Ohùn & Fídíò', 'Ẹbí & Ọ̀rẹ́'],
  },
  ha: {
    badge: 'Saƙon Duniya',
    title: 'Yi hira da kira cikin kowane harshe.',
    summary: 'Haɗu da iyali da abokai a ko’ina cikin duniya tare da fassara nan take da kiran murya da bidiyo mai kyau.',
    chips: ['Fassara Nan Take', 'Murya & Bidiyo', 'Iyali & Abokai'],
  },
  ig: {
    badge: 'Ozi Ụwa Niile',
    title: 'Kparịta ụka ma kpọọ n’asụsụ ọ bụla.',
    summary: 'Jikọọ gị na ezinụlọ na ndị enyi n’ụwa niile site na ntụgharị asụsụ ozugbo na oku olu na vidiyo doro anya.',
    chips: ['Ntụgharị Ozugbo', 'Olu & Vidiyo', 'Ezinụlọ & Enyi'],
  },
  zu: {
    badge: 'Isithunywa Somhlaba',
    title: 'Xoxa futhi ushayele ucingo nganoma yiluphi ulimi.',
    summary: 'Xhuma nomndeni nabangane emhlabeni wonke ngokuhumusha okusheshayo nezingcingo zezwi nevidiyo ezicacile.',
    chips: ['Ukuhumusha Okubukhoma', 'Izwi & Ividiyo', 'Umndeni & Abangane'],
  },
};

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [recoveryStep, setRecoveryStep] = useState('login'); // 'login' | 'request' | 'reset' | 'firebase_email_sent' | 'firebase_oob' | 'complete'
  const [recoveryChannel, setRecoveryChannel] = useState('email'); // 'email' | 'sms'
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryPhone, setRecoveryPhone] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [firebaseOobCode, setFirebaseOobCode] = useState('');
  const [smsConfirmation, setSmsConfirmation] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { language, setLanguage, languageOptions, t } = useLanguage();
  const { s: formStr, isRtl: isRtlForm } = useAuthFormStrings(language);
  const accountDeleted = location.state?.accountDeleted;
  const [dynamicIntro, setDynamicIntro] = useState(null);

  useEffect(() => {
    const code = String(language || 'en').toLowerCase();
    if (INTRO_SUMMARIES[code]) {
      setDynamicIntro(null);
      return undefined;
    }
    let cancelled = false;
    const base = INTRO_SUMMARIES.en;
    Promise.all([
      quickTranslate(base.badge, code, 'en'),
      quickTranslate(base.title, code, 'en'),
      quickTranslate(base.summary, code, 'en'),
      quickTranslate(base.chips.join(' | '), code, 'en'),
    ])
      .then(([b, ti, su, ch]) => {
        if (cancelled) return;
        const rawChips = (ch?.translatedText || '').split('|').map((s) => s.trim()).filter(Boolean);
        setDynamicIntro({
          lang: code,
          badge: b?.translatedText || base.badge,
          title: ti?.translatedText || base.title,
          summary: su?.translatedText || base.summary,
          chips: rawChips.length === 3 ? rawChips : base.chips,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [language]);

  const langCode = String(language || 'en').toLowerCase();
  const introCopy =
    INTRO_SUMMARIES[langCode] ||
    (dynamicIntro?.lang === langCode ? dynamicIntro : INTRO_SUMMARIES.en);
  const isRtlIntro = RTL_LANGS.has(langCode);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const mode = params.get('mode');
    const oobCode = params.get('oobCode');
    if (mode === 'resetPassword' && oobCode) {
      setFirebaseOobCode(oobCode);
      setRecoveryStep('firebase_oob');
      setError('');
      setRecoveryMessage('Enter your new password below to finish resetting your Firebase account password.');
    }
  }, [location.search]);

  const finishLoginSuccess = (response) => {
    const uId = response?.user?.id || response?.userId;
    if (uId) {
      localStorage.removeItem(`gio_welcome_seen_${uId}`);
      sessionStorage.setItem('just_logged_in', 'true');
    }
    onLogin(response);
    navigate('/home');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const response = await login(username, password);
      finishLoginSuccess(response);
    } catch (err) {
      if (username.includes('@') && err?.response?.status === 401) {
        try {
          const fbCred = await signInWithFirebaseEmail(username, password);
          const synced = await loginWithFirebaseApi({ ...fbCred, password });
          finishLoginSuccess(synced);
          return;
        } catch {
          // fall through to show original login error
        }
      }
      setError(extractAuthErrorMessage(err, t('loginFailed')));
    }
  };

  const handleGoogleSuccess = (response) => {
    finishLoginSuccess(response);
  };

  const handleRequestCode = async (e) => {
    if (e) e.preventDefault();
    setError('');
    setRecoveryMessage('');
    setRecoveryBusy(true);
    try {
      if (recoveryChannel === 'sms') {
        const confirmation = await sendFirebaseSmsRecoveryCode(recoveryPhone, 'firebase-sms-recaptcha');
        setSmsConfirmation(confirmation);
        setRecoveryMessage(`A 6-digit SMS text code was sent to ${recoveryPhone.trim()}.`);
        setRecoveryStep('reset');
        return;
      }

      try {
        const response = await requestPasswordReset(recoveryEmail);
        setRecoveryMessage(response?.message || 'If an account exists for that email, a 6-digit recovery code has been sent.');
        setRecoveryStep('reset');
      } catch (err) {
        const status = err?.response?.status;
        const shouldFallbackToFirebase = !err?.response || status === 503 || status === 502 || status === 504;
        if (!shouldFallbackToFirebase) {
          throw err;
        }
        await sendFirebaseRecoveryEmail(recoveryEmail);
        setRecoveryMessage(
          `Recovery email sent via Firebase to ${recoveryEmail.trim()}. Check your inbox (and spam folder), open the link to set your new password, then sign in with your email and new password.`
        );
        setRecoveryStep('firebase_email_sent');
      }
    } catch (err) {
      setError(extractAuthErrorMessage(err, 'Could not send the recovery code. Please try again.'));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setRecoveryMessage('');
    if (newPassword !== confirmNewPassword) {
      setError('The passwords do not match.');
      return;
    }
    setRecoveryBusy(true);
    try {
      if (recoveryStep === 'firebase_oob') {
        const { email } = await confirmFirebaseEmailResetCode(firebaseOobCode, newPassword);
        try {
          const fbCred = await signInWithFirebaseEmail(email, newPassword);
          await loginWithFirebaseApi({ ...fbCred, password: newPassword });
        } catch {
          // If backend sync fails now, next email sign-in still syncs automatically
        }
        setRecoveryMessage('Your password has been updated. You can now sign in with your email and new password.');
        setRecoveryStep('complete');
        setNewPassword('');
        setConfirmNewPassword('');
        return;
      }

      if (recoveryChannel === 'sms') {
        if (!smsConfirmation) {
          setError('Please send the SMS code first.');
          return;
        }
        const { idToken } = await verifyFirebaseSmsRecoveryCode(smsConfirmation, recoveryCode);
        const response = await recoverWithFirebaseApi({ idToken, newPassword });
        setRecoveryMessage(response?.message || 'Your password has been updated. You can now sign in.');
        setRecoveryStep('complete');
        setNewPassword('');
        setConfirmNewPassword('');
        return;
      }

      const response = await confirmPasswordReset(recoveryEmail, recoveryCode, newPassword);
      setRecoveryMessage(response?.message || 'Your password has been updated. You can now sign in.');
      setRecoveryStep('complete');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      setError(extractAuthErrorMessage(err, 'Could not reset the password. Please try again.'));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const returnToLogin = () => {
    setRecoveryStep('login');
    setError('');
    setRecoveryMessage('');
    setRecoveryCode('');
    setSmsConfirmation(null);
    setFirebaseOobCode('');
  };

  return (
    <div className="auth-page login-split-page">
      <div id="firebase-sms-recaptcha" />
      <div className="auth-split-shell">
        <aside
          className="auth-intro-panel has-photo-bg"
          aria-label="About GioStex"
          dir={isRtlIntro ? 'rtl' : 'ltr'}
        >
          <img
            src={loginIntroBg}
            alt=""
            aria-hidden="true"
            className="auth-intro-bg-img"
          />
          <div className="auth-intro-bg-scrim" aria-hidden="true" />

          <div className="auth-intro-content">
            <div className="auth-intro-top-row">
              <div className="auth-intro-badge">
                <i className="fa-solid fa-earth-africa" />
                <span>GioStex • {introCopy.badge}</span>
              </div>

              <div className="auth-intro-lang-picker">
                <i className="fa-solid fa-globe" aria-hidden="true" />
                <select
                  aria-label="Choose intro language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {languageOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="auth-intro-bottom-summary">
              <h2 className="auth-intro-title">{introCopy.title}</h2>
              <p className="auth-intro-lead">{introCopy.summary}</p>

              <div className="auth-intro-chips">
                <span className="auth-intro-chip">
                  <i className="fa-solid fa-language" /> {introCopy.chips[0]}
                </span>
                <span className="auth-intro-chip">
                  <i className="fa-solid fa-video" /> {introCopy.chips[1]}
                </span>
                <span className="auth-intro-chip">
                  <i className="fa-solid fa-people-roof" /> {introCopy.chips[2]}
                </span>
              </div>
            </div>
          </div>
        </aside>

        <form
          className="auth-card"
          dir={isRtlForm ? 'rtl' : 'ltr'}
          onSubmit={(e) => {
            if (recoveryStep === 'complete' || recoveryStep === 'firebase_email_sent') {
              e.preventDefault();
              return;
            }
            (recoveryStep === 'login' ? handleSubmit : recoveryStep === 'request' ? handleRequestCode : handleResetPassword)(e);
          }}
        >
        <div className="auth-header">
          <img src={gcLogo} alt="GioStex" className="auth-logo" />
          <h1>{recoveryStep === 'login' ? formStr.welcomeTitle : recoveryStep === 'complete' ? formStr.pwdUpdatedTitle : formStr.recoverTitle}</h1>
          <p className="auth-sub">
            {recoveryStep === 'login'
              ? formStr.loginSub
              : recoveryStep === 'request'
                ? (recoveryChannel === 'sms'
                  ? formStr.smsRecovery
                  : formStr.emailRecovery)
                : recoveryStep === 'reset'
                  ? formStr.codeSentLabel
                  : recoveryStep === 'firebase_email_sent'
                    ? formStr.emailRecovery
                    : recoveryStep === 'firebase_oob'
                      ? formStr.newPwdLabel
                      : formStr.pwdUpdatedTitle}
          </p>
        </div>

        {recoveryStep === 'login' && accountDeleted && (
          <div style={{
            background: 'rgba(16, 185, 129, 0.15)',
            border: '1px solid #10b981',
            color: '#10b981',
            padding: '10px 14px',
            borderRadius: '10px',
            marginBottom: '14px',
            fontSize: '0.88rem',
            textAlign: 'center',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px'
          }}>
            <i className="fa-solid fa-circle-check"></i>
            <span>Your account was deleted successfully.</span>
          </div>
        )}

        {recoveryStep === 'login' && <GoogleSignInButton
          label={formStr.googleBtn}
          onSuccess={handleGoogleSuccess}
          onError={(errMsg) => setError(errMsg)}
        />}

        {recoveryStep === 'login' && <div className="auth-divider"><span>{formStr.or}</span></div>}

        {recoveryStep === 'login' && <>
          <label htmlFor="language">{formStr.languageLabel}</label>
          <select id="language" value={language} onChange={(e) => setLanguage(e.target.value)}>
            {languageOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>

          <label htmlFor="login-username">{formStr.usernameOrEmailLabel}</label>
          <input
            id="login-username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={formStr.usernameOrEmailPh}
            required
          />

          <label htmlFor="login-password">{formStr.passwordLabel}</label>
          <div className="pwd-input-wrapper">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={formStr.passwordPh}
              required
            />
            <button type="button" className="pwd-toggle-visibility" onClick={() => setShowPassword(!showPassword)} title={showPassword ? formStr.hidePwd : formStr.showPwd}>
              <i className={`fa-solid ${showPassword ? 'fa-eye-slash' : 'fa-eye'}`}></i>
            </button>
          </div>
          <button type="button" className="auth-text-button" onClick={() => { setError(''); setRecoveryStep('request'); }}>
            {formStr.forgotPwd}
          </button>
        </>}

        {recoveryStep === 'request' && <>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
            <button
              type="button"
              onClick={() => { setRecoveryChannel('email'); setError(''); }}
              style={{
                flex: 1,
                padding: '8px 10px',
                borderRadius: '10px',
                border: recoveryChannel === 'email' ? '1px solid #f59e0b' : '1px solid rgba(255,255,255,0.16)',
                background: recoveryChannel === 'email' ? 'rgba(245,158,11,0.18)' : 'transparent',
                color: 'inherit',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <i className="fa-regular fa-envelope" style={{ marginRight: 6 }} />
              {formStr.emailRecovery}
            </button>
            <button
              type="button"
              onClick={() => { setRecoveryChannel('sms'); setError(''); }}
              style={{
                flex: 1,
                padding: '8px 10px',
                borderRadius: '10px',
                border: recoveryChannel === 'sms' ? '1px solid #f59e0b' : '1px solid rgba(255,255,255,0.16)',
                background: recoveryChannel === 'sms' ? 'rgba(245,158,11,0.18)' : 'transparent',
                color: 'inherit',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <i className="fa-solid fa-comment-sms" style={{ marginRight: 6 }} />
              {formStr.smsRecovery}
            </button>
          </div>

          {recoveryChannel === 'email' ? (
            <>
              <label htmlFor="recovery-email">{formStr.emailLabel}</label>
              <input
                id="recovery-email"
                type="email"
                autoComplete="email"
                value={recoveryEmail}
                onChange={(e) => setRecoveryEmail(e.target.value)}
                placeholder={formStr.emailPh}
                required
              />
            </>
          ) : (
            <>
              <label htmlFor="recovery-phone">{formStr.phoneLabel}</label>
              <input
                id="recovery-phone"
                type="tel"
                autoComplete="tel"
                value={recoveryPhone}
                onChange={(e) => setRecoveryPhone(e.target.value)}
                placeholder={formStr.phonePh}
                required
              />
            </>
          )}
        </>}

        {recoveryStep === 'reset' && <>
          <label htmlFor="recovery-code">
            {formStr.codeSentLabel} ({recoveryChannel === 'sms' ? recoveryPhone : recoveryEmail})
          </label>
          <input
            id="recovery-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            pattern="[0-9]{6}"
            value={recoveryCode}
            onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder={formStr.codePh}
            required
          />
          <button
            type="button"
            className="auth-text-button"
            disabled={recoveryBusy}
            onClick={() => handleRequestCode()}
            style={{ marginBottom: 8 }}
          >
            {formStr.resendCode}
          </button>
          <label htmlFor="new-password">{formStr.newPwdLabel}</label>
          <input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} maxLength={128} placeholder={formStr.newPwdPh} required />
          <label htmlFor="confirm-new-password">{formStr.confirmPwdLabel}</label>
          <input id="confirm-new-password" type="password" autoComplete="new-password" value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)} minLength={8} maxLength={128} placeholder={formStr.confirmPwdPh} required />
        </>}

        {recoveryStep === 'firebase_oob' && <>
          <label htmlFor="new-password">{formStr.newPwdLabel}</label>
          <input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} maxLength={128} placeholder={formStr.newPwdPh} required />
          <label htmlFor="confirm-new-password">{formStr.confirmPwdLabel}</label>
          <input id="confirm-new-password" type="password" autoComplete="new-password" value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)} minLength={8} maxLength={128} placeholder={formStr.confirmPwdPh} required />
        </>}

        {recoveryMessage && <div className="auth-success" role="status">{recoveryMessage}</div>}

        {error && (
          String(error).includes('Lockout') || String(error).includes('locked') || String(error).includes('hacker') ? (
            <div className="auth-lockout-banner">
              <i className="fa-solid fa-shield-halved"></i>
              <div>
                <strong>Hacker Defense Alert</strong>
                <p style={{ margin: '2px 0 0', fontSize: '0.82rem' }}>{String(error)}</p>
              </div>
            </div>
          ) : (
            <div className="auth-error">{String(error)}</div>
          )
        )}

        {recoveryStep === 'login' && <button type="submit"><i className="fa-solid fa-right-to-bracket" style={{ marginRight: 6 }}></i>{formStr.loginBtn}</button>}
        {recoveryStep === 'request' && <button type="submit" disabled={recoveryBusy}>{recoveryBusy ? '…' : recoveryChannel === 'sms' ? formStr.sendSmsBtn : formStr.sendCodeBtn}</button>}
        {(recoveryStep === 'reset' || recoveryStep === 'firebase_oob') && <button type="submit" disabled={recoveryBusy}>{recoveryBusy ? '…' : formStr.setNewPwdBtn}</button>}
        {(recoveryStep === 'complete' || recoveryStep === 'firebase_email_sent') && (
          <button type="button" onClick={returnToLogin}>{formStr.backToLogin}</button>
        )}

        {recoveryStep === 'login' ? <p className="auth-switch">
         {formStr.noAccount} <Link to="/register"> <span className='Register_C'>{formStr.registerLink}</span></Link>
        </p> : (recoveryStep !== 'complete' && recoveryStep !== 'firebase_email_sent') && <button type="button" className="auth-text-button auth-back-button" onClick={returnToLogin}>{formStr.backToLogin}</button>}
      </form>
      </div>
    </div>
  );
}
