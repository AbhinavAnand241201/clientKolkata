import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signInWithCredential } from "firebase/auth";
import { 
  getFirestore, 
  enableIndexedDbPersistence, 
  collection, 
  addDoc, 
  query, 
  orderBy, 
  onSnapshot, 
  serverTimestamp,
  doc,
  updateDoc,
  deleteDoc,
  getDocs,
  setDoc
} from "firebase/firestore";

// --- PASTE YOUR KEYS HERE ---
const firebaseConfig = {
  apiKey: "AIzaSyCTr9Wb9H0nzGuaE8rYMdBGcq5Agxbqxt4",
  authDomain: "clientdataapp-773fe.firebaseapp.com",
  projectId: "clientdataapp-773fe",
  storageBucket: "clientdataapp-773fe.firebasestorage.app",
  messagingSenderId: "1039859056118",
  appId: "1:1039859056118:web:a9425d79c1cb77ad509bd7"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Keep existing Electron detection for other branches, but we will use main-process OAuth when available.
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

// Set custom parameters for OAuth
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

// Crash Proof / Offline Mode
enableIndexedDbPersistence(db).catch((err) => {
    if (err.code == 'failed-precondition') {
        console.log('Multiple tabs open, persistence can only be enabled in one tab at a time.');
    } else if (err.code == 'unimplemented') {
        console.log('The current browser does not support all of the features required to enable persistence');
    }
});

// Helper function to detect if we're in Electron production
const isElectronProduction = () => {
  if (typeof window === 'undefined') return false;
  const isElectron = (typeof process !== 'undefined' && process.versions?.electron) || (navigator.userAgent && navigator.userAgent.toLowerCase().includes('electron'));
  const isProduction = window.location.protocol === 'file:' || 
                       (!window.location.hostname.includes('localhost') && 
                        !window.location.hostname.includes('127.0.0.1'));
  return isElectron && isProduction;
};

// Smart sign-in function that works in both dev and production
const signInWithGoogle = async () => {
  // Prefer main-process OAuth when available (desktop production)
  try {
    if (typeof window !== 'undefined' && window.api && typeof window.api.googleOAuth === 'function' && isElectronProduction()) {
      // Ask main to perform OAuth (opens native window). main returns tokens including id_token
      const result = await window.api.googleOAuth();
      if (!result || !result.success) {
        // If main process failed, fall back to legacy flows (popup/redirect)
        console.warn('Main-process OAuth failed or not configured:', result?.error);
        // continue to fallback flow below
      } else {
        const tokens = result.tokens;
        if (tokens && tokens.id_token) {
          // Sign in Firebase with the Google id_token obtained from main process
          const credential = GoogleAuthProvider.credential(tokens.id_token);
          return await signInWithCredential(auth, credential);
        } else {
          console.warn('No id_token returned by main OAuth: ', tokens);
          // fallthrough to fallback flow below
        }
      }
    }

    // Fallback: if not in production electron or main OAuth not available, use popup/redirect
    const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';
    
    if (isFileProtocol) {
      // For Electron production builds (file://) fallback to redirect (but may fail if not configured)
      console.log('Using redirect for Electron production build (fallback) ...');
      await signInWithRedirect(auth, googleProvider);
      return null; // redirect flow will complete via getRedirectResult
    } else {
      try {
        return await signInWithPopup(auth, googleProvider);
      } catch (error) {
        if (error.code === 'auth/unauthorized-domain' || error.code === 'auth/popup-blocked') {
          console.log('Popup failed, trying redirect...');
          await signInWithRedirect(auth, googleProvider);
          return null;
        }
        throw error;
      }
    }
  } catch (err) {
    // Bubble the error up to caller (App.jsx has a try/catch)
    throw err;
  }
};

export { 
  auth, 
  db, 
  googleProvider, 
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithGoogle, // Use this instead of signInWithPopup directly
  collection, 
  addDoc, 
  query, 
  orderBy, 
  onSnapshot, 
  serverTimestamp,
  doc,
  updateDoc,
  deleteDoc,
  getDocs,
  setDoc
};
