// Firebase initialisation (browser / CDN build).
// The firebaseConfig object below is the configuration supplied by the site owner, unchanged.
// Only the import lines differ from the original snippet: a plain static site has no bundler,
// so the SDK modules are loaded from Google's CDN instead of the "firebase/..." npm names.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
export const firebaseConfig = {
  apiKey: "AIzaSyD-C4RqQcwXqfMiMwjKfaM4ZyoAyntpDoY",
  authDomain: "fire-org.firebaseapp.com",
  projectId: "fire-org",
  storageBucket: "fire-org.firebasestorage.app",
  messagingSenderId: "757622013205",
  appId: "1:757622013205:web:b3605fef49c248b9a33d1c",
  measurementId: "G-JDHEE3NHVN"
};

// Realtime Database URL.
// Leave empty to use the default instance for the project ("fire-org-default-rtdb.firebaseio.com").
// If your database was created in another region, paste the exact URL shown in
// Firebase Console > Realtime Database, e.g.
//   "https://fire-org-default-rtdb.asia-southeast1.firebasedatabase.app"
export const DATABASE_URL = "";

// Initialize Firebase
export const app = initializeApp(firebaseConfig);

// Analytics is optional and loaded separately: ad blockers / privacy browsers often block it, and a blocked
// analytics file must never stop the page (it used to leave published articles stuck on "loading").
import("https://www.gstatic.com/firebasejs/10.14.1/firebase-analytics.js")
  .then(m => m.isSupported().then(ok => { if (ok) m.getAnalytics(app); }))
  .catch(() => {});
