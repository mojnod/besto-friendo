/** Sign-in lives in ./session.ts (AniList OAuth). This module keeps the old import path working. */
export {
  auth,
  authRedirectUrl,
  completeSignIn,
  currentSession,
  currentUserId,
  currentViewer,
  isAuthConfigured,
  loadSession,
  onSessionChange,
  refreshViewer,
  signInWithAniList,
  signOut,
  type Session,
  type Viewer,
} from "./session";
