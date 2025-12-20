


import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult } from "firebase/auth";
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

// Configure auth for Electron production builds
// In Electron, we need to handle the OAuth flow differently
if (typeof window !== 'undefined' && window.process && window.process.type === 'renderer') {
  // We're in Electron renderer process
  // Firebase auth will work once we configure it properly
}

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
  // Check if we're in Electron
  const isElectron = window.process && window.process.type === 'renderer';
  // Check if we're in production (not localhost)
  const isProduction = window.location.protocol === 'file:' || 
                       (!window.location.hostname.includes('localhost') && 
                        !window.location.hostname.includes('127.0.0.1'));
  return isElectron && isProduction;
};

// Smart sign-in function that works in both dev and production
const signInWithGoogle = async () => {
  // Check if we're in Electron production (file:// protocol)
  const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';
  
  if (isFileProtocol) {
    // For Electron production builds (file://), use redirect which opens system browser
    // This works because the browser can handle OAuth, then we catch the result
    console.log('Using redirect for Electron production build...');
    await signInWithRedirect(auth, googleProvider);
    return null; // Redirect will handle the rest, getRedirectResult will catch it
  } else {
    // For development (localhost), use popup
    try {
      return await signInWithPopup(auth, googleProvider);
    } catch (error) {
      // If popup fails, fall back to redirect
      if (error.code === 'auth/unauthorized-domain' || error.code === 'auth/popup-blocked') {
        console.log('Popup failed, trying redirect...');
        await signInWithRedirect(auth, googleProvider);
        return null;
      }
      throw error;
    }
  }
};

// Export everything including the new tools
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