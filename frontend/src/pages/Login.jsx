import { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { confirmPasswordReset, login, requestPasswordReset, extractAuthErrorMessage } from '../api/authApi';
import { useLanguage } from '../contexts/LanguageContext';
import GoogleSignInButton from '../components/GoogleSignInButton';
import gcLogo from '../assets/giostex-logo.jpeg';

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [recoveryStep, setRecoveryStep] = useState('login');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { language, setLanguage, languageOptions, t } = useLanguage();
  const accountDeleted = location.state?.accountDeleted;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const response = await login(username, password);
      const uId = response?.user?.id || response?.userId;
      if (uId) {
        localStorage.removeItem(`gio_welcome_seen_${uId}`);
        sessionStorage.setItem('just_logged_in', 'true');
      }
      onLogin(response);
      navigate('/home');
    } catch (err) {
      setError(extractAuthErrorMessage(err, t('loginFailed')));
    }
  };

  const handleGoogleSuccess = (response) => {
    const uId = response?.user?.id || response?.userId;
    if (uId) {
      localStorage.removeItem(`gio_welcome_seen_${uId}`);
      sessionStorage.setItem('just_logged_in', 'true');
    }
    onLogin(response);
    navigate('/home');
  };

  const handleRequestCode = async (e) => {
    e.preventDefault();
    setError('');
    setRecoveryMessage('');
    setRecoveryBusy(true);
    try {
      const response = await requestPasswordReset(recoveryEmail);
      setRecoveryMessage(response?.message || 'If an account exists for that email, a recovery code has been sent.');
      setRecoveryStep('reset');
    } catch (err) {
      const data = err.response?.data;
      setError(typeof data === 'string' ? data : data?.message || 'Could not send the recovery code. Please try again.');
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
      const response = await confirmPasswordReset(recoveryEmail, recoveryCode, newPassword);
      setRecoveryMessage(response?.message || 'Your password has been updated. You can now sign in.');
      setRecoveryStep('complete');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      const data = err.response?.data;
      setError(typeof data === 'string' ? data : data?.message || 'Could not reset the password. Please try again.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const returnToLogin = () => {
    setRecoveryStep('login');
    setError('');
    setRecoveryMessage('');
    setRecoveryCode('');
  };

  return (
    <div className="auth-page">
      <form
        className="auth-card"
        onSubmit={(e) => {
          if (recoveryStep === 'complete') {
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
                ? 'We’ll email you a code to verify your account.'
                : recoveryStep === 'reset'
                  ? 'Enter the 6-digit code and choose a new password.'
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

          <label htmlFor="login-username">{t('username')}</label>
          <input id="login-username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Enter username" required />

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
          <label htmlFor="recovery-email">Email address</label>
          <input id="recovery-email" type="email" autoComplete="email" value={recoveryEmail} onChange={(e) => setRecoveryEmail(e.target.value)} placeholder="you@example.com" required />
        </>}

        {recoveryStep === 'reset' && <>
          <label htmlFor="recovery-code">Recovery code</label>
          <input id="recovery-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={recoveryCode} onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit code" required />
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
        {recoveryStep === 'request' && <button type="submit" disabled={recoveryBusy}>{recoveryBusy ? 'Sending…' : 'Send recovery code'}</button>}
        {recoveryStep === 'reset' && <button type="submit" disabled={recoveryBusy}>{recoveryBusy ? 'Updating…' : 'Set new password'}</button>}
        {recoveryStep === 'complete' && <button type="button" onClick={returnToLogin}>Back to sign in</button>}

        {recoveryStep === 'login' ? <p className="auth-switch">
         {t('noAccount')} <Link to="/register"> <span className='Register_C'>{t('register')}</span></Link>
        </p> : recoveryStep !== 'complete' && <button type="button" className="auth-text-button auth-back-button" onClick={returnToLogin}>Back to sign in</button>}
      </form>
    </div>
  );
}

