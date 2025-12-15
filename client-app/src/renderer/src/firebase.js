


import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { 
  getFirestore, 
  enableIndexedDbPersistence, 
  collection, 
  addDoc, 
  query, 
  orderBy, 
  onSnapshot, 
  serverTimestamp,
  doc,        // <--- New import
  updateDoc   // <--- New import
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
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();





// Crash Proof / Offline Mode
enableIndexedDbPersistence(db).catch((err) => {
    if (err.code == 'failed-precondition') {
        console.log('Multiple tabs open, persistence can only be enabled in one tab at a time.');
    } else if (err.code == 'unimplemented') {
        console.log('The current browser does not support all of the features required to enable persistence');
    }
});

// Export everything including the new tools
export { 
  auth, 
  db, 
  googleProvider, 
  signInWithPopup, 
  collection, 
  addDoc, 
  query, 
  orderBy, 
  onSnapshot, 
  serverTimestamp,
  doc,        // <--- Exporting it
  updateDoc   // <--- Exporting it
};