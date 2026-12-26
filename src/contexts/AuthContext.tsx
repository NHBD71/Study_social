import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  onIdTokenChanged,
  signOut,
  sendEmailVerification,
  type User,
} from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, testConnection } from '../lib/firebase';
import { fetchUserBlocks, fetchUserConnections, fetchBookmarkedPostIds } from '../lib/firestoreService';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../config';
import type { ConnectionItem, UserProfile } from '../types';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  isEmailVerified: boolean;
  blockedByMe: Set<string>;
  blockedMe: Set<string>;
  connections: ConnectionItem[];
  bookmarkedIds: Set<string>;
  refreshSafetyData: () => Promise<void>;
  refreshAuthState: () => Promise<void>;
  resendVerification: () => Promise<void>;
  logout: () => Promise<void>;
  setBookmarkedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [emailVerifiedClaim, setEmailVerifiedClaim] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [blockedByMe, setBlockedByMe] = useState<Set<string>>(new Set());
  const [blockedMe, setBlockedMe] = useState<Set<string>>(new Set());
  const [connections, setConnections] = useState<ConnectionItem[]>([]);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    void testConnection();
    const unsub = onIdTokenChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setEmailVerifiedClaim(false);
        setProfile(null);
        setBlockedByMe(new Set());
        setBlockedMe(new Set());
        setConnections([]);
        setBookmarkedIds(new Set());
      } else {
        try {
          const tokenRes = await user.getIdTokenResult(false);
          setEmailVerifiedClaim(tokenRes.claims.email_verified === true);
        } catch {
          setEmailVerifiedClaim(Boolean(user.emailVerified));
        }
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Real-time listener strictly on the current user's own single profile doc (1 read unit)
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid) return;
    const unsub = onSnapshot(
      doc(db, 'users', firebaseUser.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        } else {
          setProfile(null);
        }
      },
      (err) => {
        console.error('Profile listener error:', err);
      }
    );
    return unsub;
  }, [authReady, firebaseUser?.uid]);

  const refreshSafetyData = async () => {
    if (!firebaseUser?.uid) return;
    try {
      const [blocksRes, conns, bookmarks] = await Promise.all([
        fetchUserBlocks(firebaseUser.uid),
        fetchUserConnections(firebaseUser.uid),
        fetchBookmarkedPostIds(firebaseUser.uid),
      ]);
      setBlockedByMe(blocksRes.blockedByMe);
      setBlockedMe(blocksRes.blockedMe);
      setConnections(conns);
      setBookmarkedIds(bookmarks);
    } catch (err) {
      console.error('Failed to load user relationship data:', err);
    }
  };

  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !profile) return;
    void refreshSafetyData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, firebaseUser?.uid, Boolean(profile)]);

  // Real-time listener on user's own connections so accepting a friend request
  // immediately unlocks friends-only Stories and prioritizes their posts in the feed
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid) return;
    const q = query(
      collection(db, 'connections'),
      where('users', 'array-contains', firebaseUser.uid),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ConnectionItem, 'id'>) }));
        setConnections(list);
      },
      (err) => {
        console.error('Connections listener error:', err);
      }
    );
    return unsub;
  }, [authReady, firebaseUser?.uid]);

  const refreshAuthState = async () => {
    const user = auth.currentUser;
    if (!user) return;
    await user.reload();
    // Force a brand-new ID token so Firestore immediately sees email_verified == true
    const tokenRes = await user.getIdTokenResult(true);
    setEmailVerifiedClaim(tokenRes.claims.email_verified === true);
    setFirebaseUser(auth.currentUser);
  };

  const resendVerification = async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  };

  const logout = async () => {
    await signOut(auth);
  };

  const isEmailVerified = emailVerifiedClaim || Boolean(firebaseUser?.emailVerified && emailVerifiedClaim);
  const isAdmin =
    isEmailVerified &&
    (firebaseUser?.email === BOOTSTRAPPED_ADMIN_EMAIL || profile?.role === 'admin');

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        isAdmin,
        isEmailVerified,
        blockedByMe,
        blockedMe,
        connections,
        bookmarkedIds,
        refreshSafetyData,
        refreshAuthState,
        resendVerification,
        logout,
        setBookmarkedIds,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
