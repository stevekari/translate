// Import the functions you need from the SDKs you need
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  RecaptchaVerifier,
  signInWithPhoneNumber,
} from 'firebase/auth';
import { getAnalytics, isSupported } from 'firebase/analytics';

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyDOH0x6KxtJxjKqG7_GpbhliKFfHzs9JSY",
  authDomain: "giochat-7ff08.firebaseapp.com",
  projectId: "giochat-7ff08",
  storageBucket: "giochat-7ff08.firebasestorage.app",
  messagingSenderId: "384987121915",
  appId: "1:384987121915:web:02e89d0bb9858c4301c85e",
  measurementId: "G-9HNCC0YZFX"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

export const analytics = isSupported()
  .then((supported) => (supported ? getAnalytics(app) : null))
  .catch((error) => {
    console.warn('Firebase Analytics is unavailable:', error);
    return null;
  });

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * Trigger Google Sign-In popup with Firebase and format user credential for backend auth
 */
export async function signInWithGoogle() {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const user = result.user;
    const idToken = await user.getIdToken();

    return {
      idToken,
      email: user.email,
      displayName: user.displayName,
      photoUrl: user.photoURL,
      firebaseUid: user.uid
    };
  } catch (error) {
    if (error.code === 'auth/popup-closed-by-user') {
      throw new Error('Sign-in popup was closed before completing.');
    }
    if (error.code === 'auth/cancelled-popup-request') {
      throw new Error('Sign-in cancelled.');
    }
    if (error.code === 'auth/unauthorized-domain') {
      throw new Error('This domain is not authorized in Firebase Console (Authentication > Settings > Authorized domains).');
    }
    throw error;
  }
}

export async function registerFirebaseEmailUser(email, password) {
  if (!email || !password) return null;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    return cred.user;
  } catch (err) {
    if (err?.code === 'auth/email-already-in-use') {
      return null;
    }
    throw err;
  }
}

export async function signInWithFirebaseEmail(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  const idToken = await cred.user.getIdToken();
  return {
    idToken,
    email: cred.user.email,
    displayName: cred.user.displayName,
    photoUrl: cred.user.photoURL,
  };
}

export async function sendFirebaseRecoveryEmail(email) {
  const cleanEmail = (email || '').trim();
  if (!cleanEmail) {
    throw new Error('Enter your email address.');
  }
  const continueUrl = typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;
  try {
    await sendPasswordResetEmail(
      auth,
      cleanEmail,
      continueUrl ? { url: continueUrl, handleCodeInApp: false } : undefined
    );
  } catch (err) {
    if (err?.code === 'auth/user-not-found') {
      throw new Error('No Firebase account found for that email. Try Google Sign-In or check the email spelling.');
    }
    if (err?.code === 'auth/invalid-email') {
      throw new Error('Enter a valid email address.');
    }
    if (err?.code === 'auth/too-many-requests') {
      throw new Error('Too many reset requests. Please wait a few minutes and try again.');
    }
    throw err;
  }
}

export async function confirmFirebaseEmailResetCode(oobCode, newPassword) {
  const email = await verifyPasswordResetCode(auth, oobCode.trim());
  await confirmPasswordReset(auth, oobCode.trim(), newPassword);
  return { email };
}

export async function sendFirebaseSmsRecoveryCode(phoneNumber, containerId) {
  const cleanPhone = (phoneNumber || '').trim().replace(/[\s\-()]/g, '');
  if (!/^\+[0-9]{7,18}$/.test(cleanPhone)) {
    throw new Error('Enter your phone number with country code (for example: +233... or +1...).');
  }
  if (typeof window !== 'undefined') {
    if (window.__gioRecaptchaVerifier) {
      try {
        window.__gioRecaptchaVerifier.clear();
      } catch {}
      window.__gioRecaptchaVerifier = null;
    }
    window.__gioRecaptchaVerifier = new RecaptchaVerifier(auth, containerId, {
      size: 'invisible',
    });
  }
  const confirmationResult = await signInWithPhoneNumber(auth, cleanPhone, window.__gioRecaptchaVerifier);
  return confirmationResult;
}

export async function verifyFirebaseSmsRecoveryCode(confirmationResult, code) {
  const cleanCode = (code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('Enter the 6-digit SMS code sent to your phone.');
  }
  const cred = await confirmationResult.confirm(cleanCode);
  const idToken = await cred.user.getIdToken();
  return {
    idToken,
    phoneNumber: cred.user.phoneNumber,
  };
}

export default app;

