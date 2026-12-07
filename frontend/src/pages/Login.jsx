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
import gcLogo from '../assets/giostex-logo.jpeg';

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
  const accountDeleted = location.state?.accountDeleted;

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
    <div className="auth-page">
      <div id="firebase-sms-recaptcha" />
      <form
        className="auth-card"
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
          <h1>{recoveryStep === 'login' ? 'Welcome to GioStex 👋' : recoveryStep === 'complete' ? 'Password updated' : 'Recover your password'}</h1>
          <p className="auth-sub">
            {recoveryStep === 'login'
              ? 'Connect, share your moments & chat with friends worldwide'
              : recoveryStep === 'request'
                ? (recoveryChannel === 'sms'
                  ? 'We’ll send a 6-digit SMS text code via Firebase to verify your phone.'
                  : 'We’ll email you a recovery code or link via GioStex / Firebase.')
                : recoveryStep === 'reset'
                  ? 'Enter the 6-digit code and choose a new password.'
                  : recoveryStep === 'firebase_email_sent'
                    ? 'Check your email inbox to finish setting your new password.'
                    : recoveryStep === 'firebase_oob'
                      ? 'Choose a strong new password for your account.'
                      : 'You can now sign in with your new password.'}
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
          onSuccess={handleGoogleSuccess}
          onError={(errMsg) => setError(errMsg)}
        />}

        {recoveryStep === 'login' && <div className="auth-divider"><span>{t('or')}</span></div>}

        {recoveryStep === 'login' && <>
          <label htmlFor="language">{t('language')}</label>
          <select id="language" value={language} onChange={(e) => setLanguage(e.target.value)}>
            {languageOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>

          <label htmlFor="login-username">{t('username')} or Email</label>
          <input id="login-username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Enter username or email" required />

          <label htmlFor="login-password">{t('password')}</label>
          <div className="pwd-input-wrapper">
            <input id="login-password" type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" required />
            <button type="button" className="pwd-toggle-visibility" onClick={() => setShowPassword(!showPassword)} title={showPassword ? 'Hide password' : 'Show password'}>
              <i className={`fa-solid ${showPassword ? 'fa-eye-slash' : 'fa-eye'}`}></i>
            </button>
          </div>
          <button type="button" className="auth-text-button" onClick={() => { setError(''); setRecoveryStep('request'); }}>
            Forgot password?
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
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <i className="fa-regular fa-envelope" style={{ marginRight: 6 }} />
              Email Recovery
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
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <i className="fa-solid fa-comment-sms" style={{ marginRight: 6 }} />
              SMS Text Code
            </button>
          </div>

          {recoveryChannel === 'email' ? (
            <>
              <label htmlFor="recovery-email">Email address</label>
              <input
                id="recovery-email"
                type="email"
                autoComplete="email"
                value={recoveryEmail}
                onChange={(e) => setRecoveryEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </>
          ) : (
            <>
              <label htmlFor="recovery-phone">Phone number (with country code)</label>
              <input
                id="recovery-phone"
                type="tel"
                autoComplete="tel"
                value={recoveryPhone}
                onChange={(e) => setRecoveryPhone(e.target.value)}
                placeholder="+233... or +1..."
                required
              />
            </>
          )}
        </>}

        {recoveryStep === 'reset' && <>
          <label htmlFor="recovery-code">
            6-digit code sent to {recoveryChannel === 'sms' ? recoveryPhone : recoveryEmail}
          </label>
          <input
            id="recovery-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            pattern="[0-9]{6}"
            value={recoveryCode}
            onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="Enter 6-digit code"
            required
          />
          <button
            type="button"
            className="auth-text-button"
            disabled={recoveryBusy}
            onClick={() => handleRequestCode()}
            style={{ marginBottom: 8 }}
          >
            Didn&apos;t get the code? Resend code
          </button>
          <label htmlFor="new-password">New password</label>
          <input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} maxLength={128} placeholder="Enter a new password" required />
          <label htmlFor="confirm-new-password">Confirm new password</label>
          <input id="confirm-new-password" type="password" autoComplete="new-password" value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)} minLength={8} maxLength={128} placeholder="Enter it again" required />
        </>}

        {recoveryStep === 'firebase_oob' && <>
          <label htmlFor="new-password">New password</label>
          <input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} maxLength={128} placeholder="Enter a new password" required />
          <label htmlFor="confirm-new-password">Confirm new password</label>
          <input id="confirm-new-password" type="password" autoComplete="new-password" value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)} minLength={8} maxLength={128} placeholder="Enter it again" required />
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

        {recoveryStep === 'login' && <button type="submit"><i className="fa-solid fa-right-to-bracket" style={{ marginRight: 6 }}></i>{t('login')}</button>}
        {recoveryStep === 'request' && <button type="submit" disabled={recoveryBusy}>{recoveryBusy ? 'Sending…' : recoveryChannel === 'sms' ? 'Send SMS code' : 'Send recovery code'}</button>}
        {(recoveryStep === 'reset' || recoveryStep === 'firebase_oob') && <button type="submit" disabled={recoveryBusy}>{recoveryBusy ? 'Updating…' : 'Set new password'}</button>}
        {(recoveryStep === 'complete' || recoveryStep === 'firebase_email_sent') && (
          <button type="button" onClick={returnToLogin}>Back to sign in</button>
        )}

        {recoveryStep === 'login' ? <p className="auth-switch">
         {t('noAccount')} <Link to="/register"> <span className='Register_C'>{t('register')}</span></Link>
        </p> : (recoveryStep !== 'complete' && recoveryStep !== 'firebase_email_sent') && <button type="button" className="auth-text-button auth-back-button" onClick={returnToLogin}>Back to sign in</button>}
      </form>
    </div>
  );
}
