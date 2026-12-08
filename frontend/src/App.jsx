import { useCallback, useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import { useDispatch } from 'react-redux';
import { addMessage, setConversations } from './store/slices/chatSlice';
import { getMyConversations } from './api/conversationApi';
import { updateProfile } from './api/userApi';
import api from './api/axios';
import Navbar from './components/Navbar';
import MobileBottomNav from './components/MobileBottomNav';
import Footer from './components/Footer';
import PWAInstallPrompt from './components/PWAInstallPrompt';
import { LanguageProvider } from './contexts/LanguageContext';
import { useIncomingCallNotifications } from './hooks/useIncomingCallNotifications';
import IncomingCallPopup from './components/IncomingCallPopup';
import TopNotificationToast from './components/TopNotificationToast';
import WeatherModal from './components/WeatherModal';
import ScrollToTopButton from './components/ScrollToTopButton';

// Dynamic code splitting via React.lazy for high-performance chunking
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const FriendsList = lazy(() => import('./pages/FriendsList'));
const Chat = lazy(() => import('./pages/Chat'));
const Calls = lazy(() => import('./pages/Calls'));
const Settings = lazy(() => import('./pages/Settings'));
const CommunityHome = lazy(() => import('./pages/CommunityHome'));
const LegalCenter = lazy(() => import('./pages/LegalCenter'));

function RequireAuth({ isAuthenticated, children }) {
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return children;
}

function IncomingCallManager({ user }) {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const activeUserId = user?.userId || user?.id;
  const handleMessage = useCallback((message) => {
    if (String(message.senderId) !== String(activeUserId)) {
      dispatch(addMessage({ conversationId: message.conversationId, message }));
    }
  }, [dispatch, activeUserId]);
  const { incomingCall, dismissCall, declineCall } = useIncomingCallNotifications(activeUserId, handleMessage);

  useEffect(() => {
    if (!user) return;
    getMyConversations().then((conversations) => dispatch(setConversations(conversations))).catch(() => {});
  }, [dispatch, user]);
  const isCallChatOpen = incomingCall && location.pathname === `/chat/${incomingCall.conversationId}`;

  if (!incomingCall || isCallChatOpen) return null;

  const acceptCall = () => {
    navigate(`/chat/${incomingCall.conversationId}`, {
      state: { friend: incomingCall.friend, incomingCall, autoAccept: true },
    });
    dismissCall();
  };

  return <IncomingCallPopup call={incomingCall} onAccept={acceptCall} onDecline={declineCall} />;
}

export default function App() {
  const { user, loginUser, logout, updateStoredUser, isAuthenticated } = useAuth();
  const location = useLocation();
  const isChatOpen = location.pathname.startsWith('/chat');

  // Pre-warm backend on initial mount (wakes up Render free instance)
  useEffect(() => {
    api.get('/auth/health').catch(() => {});
  }, []);

  // Sync user's preferredLanguage immediately across the app whenever language changes
  useEffect(() => {
    const handleGlobalLangChange = (event) => {
      const nextLang = event?.detail?.language;
      if (!nextLang || !isAuthenticated) return;
      updateStoredUser({ preferredLanguage: nextLang });
      updateProfile({ preferredLanguage: nextLang }).catch(() => {});
    };
    window.addEventListener('giochat-language-changed', handleGlobalLangChange);
    return () => window.removeEventListener('giochat-language-changed', handleGlobalLangChange);
  }, [isAuthenticated, updateStoredUser]);

  // Sync mobile chat state with body to optimize mobile full-height experience
  useEffect(() => {
    if (isChatOpen) {
      document.body.classList.add('is-chat-active');
    } else {
      document.body.classList.remove('is-chat-active');
    }
    return () => {
      document.body.classList.remove('is-chat-active');
    };
  }, [isChatOpen]);

  return (
    <LanguageProvider>
      <div className={`app-shell ${isChatOpen ? 'is-chat-active' : ''} ${isAuthenticated ? 'is-authenticated' : ''}`}>
        <Navbar user={user} onLogout={logout} isChatOpen={isChatOpen} />
        <TopNotificationToast />
        <WeatherModal />
        <IncomingCallManager user={user} />
        <main className="app-main">
          <Suspense fallback={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', color: 'var(--accent)' }}>
              <i className="fa-solid fa-circle-notch fa-spin fa-2x"></i>
            </div>
          }>
            <Routes>
              <Route path="/login" element={isAuthenticated ? <Navigate to="/home" replace /> : <Login onLogin={loginUser} />} />
              <Route path="/register" element={isAuthenticated ? <Navigate to="/home" replace /> : <Register onLogin={loginUser} />} />
              <Route path="/legal" element={<LegalCenter defaultTab="about" />} />
              <Route path="/about" element={<LegalCenter defaultTab="about" />} />
              <Route path="/privacy" element={<LegalCenter defaultTab="privacy" />} />
              <Route path="/terms" element={<LegalCenter defaultTab="terms" />} />
              <Route path="/cookies" element={<LegalCenter defaultTab="cookies" />} />
              <Route path="/ad-choices" element={<LegalCenter defaultTab="ad-choices" />} />
              <Route path="/home" element={<RequireAuth isAuthenticated={isAuthenticated}><CommunityHome user={user} /></RequireAuth>} />
              <Route path="/feed" element={<RequireAuth isAuthenticated={isAuthenticated}><CommunityHome user={user} /></RequireAuth>} />
              <Route path="/friends" element={<RequireAuth isAuthenticated={isAuthenticated}><FriendsList /></RequireAuth>} />
              <Route path="/calls" element={<RequireAuth isAuthenticated={isAuthenticated}><Calls currentUserId={user?.userId || user?.id} /></RequireAuth>} />
              <Route path="/chat/:conversationId" element={<RequireAuth isAuthenticated={isAuthenticated}><Chat currentUserId={user?.userId || user?.id} currentUser={user} /></RequireAuth>} />
              <Route path="/settings" element={<RequireAuth isAuthenticated={isAuthenticated}><Settings user={user} onProfileUpdate={updateStoredUser} onLogout={logout} /></RequireAuth>} />
              <Route path="*" element={<Navigate to={isAuthenticated ? '/home' : '/login'} replace />} />
            </Routes>
          </Suspense>
        </main>
        {isAuthenticated && !isChatOpen && <MobileBottomNav user={user} onLogout={logout} />}
        {!isChatOpen && <ScrollToTopButton />}
        {!isChatOpen && <Footer />}
        {!isChatOpen && <PWAInstallPrompt />}
      </div>
    </LanguageProvider>
  );
}