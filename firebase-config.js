// Public Firebase web app configuration for Wake and Mistake.
//
// These values are NOT secrets. Firebase web config is designed to be shipped
// to the browser; access is protected by Firebase Auth (sign-ups disabled) and
// by the Cloudflare Worker, which verifies every ID token and checks the
// allowlisted email before calling Gemini.

export const firebaseConfig = {
  apiKey: "AIzaSyDbEka56pueBlGQxnchBtAqHhnSHJQzy4w",
  authDomain: "wake-mistake.firebaseapp.com",
  projectId: "wake-mistake",
  storageBucket: "wake-mistake.firebasestorage.app",
  messagingSenderId: "271656264187",
  appId: "1:271656264187:web:045c0a43b5e6ec6f562b5e",
};

// The only account allowed to use the app (checked again server-side).
export const ALLOWED_EMAIL = "reception@cowgatehostel.co.uk";

// URL of the deployed Cloudflare Worker. `wrangler deploy` prints it, e.g.
// https://wake-and-mistake.<your-subdomain>.workers.dev
// On localhost, add ?worker=local to the page URL to use `wrangler dev` instead.
export const WORKER_URL = "https://wake-and-mistake.isingingbanana.workers.dev";

export const LOCAL_WORKER_URL = "http://localhost:8787";
