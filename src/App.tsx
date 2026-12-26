import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Home,
  Bell,
  Search,
  MessageCircle,
  Bookmark,
  User as UserIcon,
  Shield,
  Plus,
  Moon,
  Sun,
  LogOut,
  MailCheck,
  Loader2,
  Award,
  RefreshCw,
  BookOpen,
  X,
  ImagePlus,
  UserPlus,
  PenLine,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { PostComposer } from './components/PostComposer';
import { PostCard } from './components/PostCard';
import { StoriesBar } from './components/StoriesBar';
import { ProfileView } from './components/ProfileView';
import { NotificationsView } from './components/NotificationsView';
import { MessagesView } from './components/MessagesView';
import { AdminPanel } from './components/AdminPanel';
import {
  Avatar,
  ConfirmToast,
  ImageLightbox,
  ReportModal,
  VerifiedBadge,
} from './components/SharedUI';
import { db, getFriendlyErrorMessage } from './lib/firebase';
import {
  blockUser,
  createNotification,
  fetchPostsPage,
  getOrCreateDirectConversation,
  searchUsers,
  sendConnectionRequest,
  submitReport,
  unblockUser,
} from './lib/firestoreService';
import { loadUserAffinity, rankFeedPosts } from './lib/feedAlgorithm';
import { APP_ASSETS } from './config';
import {
  getRankInfo,
  type AppView,
  type NotificationItem,
  type PostItem,
  type ReportReason,
  type ReportTargetType,
  type StoryItem,
  type UserProfile,
} from './types';

function StudyLoopApp() {
  const {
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
  } = useAuth();

  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('studyloop_theme');
      if (saved) return saved === 'dark';
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('studyloop_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [dark]);

  const [view, setView] = useState<AppView>('feed');
  const [profileTargetUid, setProfileTargetUid] = useState<string>('');
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [lastDoc, setLastDoc] = useState<DocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [topSolvers, setTopSolvers] = useState<UserProfile[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [focusedPostId, setFocusedPostId] = useState<string | null>(null);

  // Expandable Top-Header Search
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchUsersResults, setSearchUsersResults] = useState<UserProfile[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Stories & live author profile cache
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [authorProfiles, setAuthorProfiles] = useState<Record<string, UserProfile>>({});
  const [affinityVersion, setAffinityVersion] = useState(0);

  // Real-time Notifications
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);

  // Modals / Overlays
  const [showComposer, setShowComposer] = useState(false);
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    type: ReportTargetType;
    id: string;
    ownerId: string;
    preview: string;
  } | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'neutral' | 'success' | 'error' } | null>(null);
  const [resendingEmail, setResendingEmail] = useState(false);

  const notify = (message: string, tone: 'neutral' | 'success' | 'error' = 'neutral') => {
    setToast({ message, tone });
  };

  // Support deep link ?post=<id>
  const [sharedPostId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('post');
    } catch {
      return null;
    }
  });

  const loadFeed = async (reset = true) => {
    if (!profile) return;
    setLoadingPosts(true);
    try {
      const page = await fetchPostsPage({
        pageSize: 20,
        lastDoc: reset ? null : lastDoc,
      });
      setPosts((prev) => (reset ? page.posts : [...prev, ...page.posts]));
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (err) {
      notify(getFriendlyErrorMessage(err), 'error');
    } finally {
      setLoadingPosts(false);
    }
  };

  useEffect(() => {
    if (!profile) return;
    void loadFeed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile) return;
    void searchUsers('', 10).then((list) => {
      const ranked = [...list]
        .sort((a, b) => getRankInfo(b).score - getRankInfo(a).score)
        .slice(0, 5);
      setTopSolvers(ranked);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  // Live Notifications listener (bounded to latest 40)
  useEffect(() => {
    if (!profile?.uid) return;
    setLoadingNotifs(true);
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', profile.uid),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setNotifications(list);
        setLoadingNotifs(false);
      },
      (err) => {
        console.error('Notifications listener error:', err);
        setLoadingNotifs(false);
      }
    );
    return unsub;
  }, [profile?.uid]);

  // Compute accepted friend UIDs strictly from real-time connections
  const acceptedFriendIds = useMemo(() => {
    const set = new Set<string>();
    if (!profile?.uid) return set;
    for (const c of connections) {
      if (c.status !== 'accepted') continue;
      const other = c.users.find((u) => u !== profile.uid);
      if (other && !blockedByMe.has(other) && !blockedMe.has(other)) {
        set.add(other);
      }
    }
    return set;
  }, [connections, profile?.uid, blockedByMe, blockedMe]);

  const storyAuthorKey = useMemo(() => {
    if (!profile?.uid) return '';
    // Always include self + accepted friends (capped to 29 friends for lean listeners)
    const friends = Array.from(acceptedFriendIds).sort().slice(0, 29);
    return [profile.uid, ...friends].join(',');
  }, [profile?.uid, acceptedFriendIds]);

  // Live Stories listeners — strictly scoped to self + accepted friends only
  // Matches Firestore security rules so non-friends can never read stories
  useEffect(() => {
    if (!profile?.uid || !storyAuthorKey) {
      setStories([]);
      return;
    }
    const allowedUids = storyAuthorKey.split(',').filter(Boolean);
    const storiesByAuthor = new Map<string, StoryItem[]>();

    const rebuildStories = () => {
      const now = Date.now();
      const merged: StoryItem[] = [];
      storiesByAuthor.forEach((items) => {
        for (const s of items) {
          if (s.isDeleted) continue;
          if (s.expiresAt && s.expiresAt.toMillis() <= now) continue;
          merged.push(s);
        }
      });
      merged.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
      setStories(merged);
    };

    const unsubs = allowedUids.map((uid) => {
      const q = query(
        collection(db, 'stories'),
        where('authorId', '==', uid),
        where('isDeleted', '==', false),
        limit(10)
      );
      return onSnapshot(
        q,
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoryItem, 'id'>) }));
          storiesByAuthor.set(uid, list);
          rebuildStories();
        },
        () => {
          storiesByAuthor.delete(uid);
          rebuildStories();
        }
      );
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [profile?.uid, storyAuthorKey]);

  // Compute unique peer author IDs currently visible across posts, stories, and top solvers
  const visibleAuthorKey = useMemo(() => {
    if (!profile?.uid) return '';
    const ids = new Set<string>();
    posts.forEach((p) => {
      if (p.authorId && p.authorId !== profile.uid) ids.add(p.authorId);
    });
    stories.forEach((s) => {
      if (s.authorId && s.authorId !== profile.uid) ids.add(s.authorId);
    });
    topSolvers.forEach((u) => {
      if (u.uid && u.uid !== profile.uid) ids.add(u.uid);
    });
    return Array.from(ids).slice(0, 25).sort().join(',');
  }, [posts, stories, topSolvers, profile?.uid]);

  // Real-time listeners for visible peer author profiles
  // Ensures verified badges and updated profile photos immediately show on BOTH old and new posts
  useEffect(() => {
    if (!profile?.uid || !visibleAuthorKey) return;
    const uids = visibleAuthorKey.split(',').filter(Boolean);

    const unsubs = uids.map((uid) =>
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as UserProfile;
          setAuthorProfiles((prev) => ({ ...prev, [uid]: data }));
        },
        () => {
          // ignore transient listener errors for individual profile docs
        }
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [visibleAuthorKey, profile?.uid]);

  // Always overlay the live authenticated user's profile so photo/name updates show everywhere instantly
  const resolvedAuthorProfiles = useMemo(() => {
    if (!profile) return authorProfiles;
    return { ...authorProfiles, [profile.uid]: profile };
  }, [authorProfiles, profile]);

  // Focus input when expandable header search opens
  useEffect(() => {
    if (searchOpen) {
      const t = setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => clearTimeout(t);
    }
  }, [searchOpen]);

  // Live Universal User Search when typing in header search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || !profile) {
      setSearchUsersResults([]);
      setSearchingUsers(false);
      return;
    }
    setSearchingUsers(true);
    const timer = setTimeout(async () => {
      try {
        const found = await searchUsers(trimmed, 8);
        setSearchUsersResults(
          found.filter((u) => u.uid !== profile.uid && !blockedByMe.has(u.uid) && !blockedMe.has(u.uid))
        );
      } catch {
        setSearchUsersResults([]);
      } finally {
        setSearchingUsers(false);
      }
    }, 220);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, profile?.uid, blockedByMe.size, blockedMe.size]);

  const visiblePosts = useMemo(() => {
    let list = posts.filter((p) => !blockedByMe.has(p.authorId) && !blockedMe.has(p.authorId));
    if (view === 'saved') {
      return list.filter((p) => bookmarkedIds.has(p.id));
    }
    const q = searchQuery.trim().toLowerCase();
    if (q && view === 'feed') {
      list = list.filter((p) => {
        const liveAuthor = resolvedAuthorProfiles[p.authorId];
        const authorName = (liveAuthor?.fullName || p.authorName).toLowerCase();
        return (
          p.title.toLowerCase().includes(q) ||
          p.content.toLowerCase().includes(q) ||
          p.subject.toLowerCase().includes(q) ||
          p.level.toLowerCase().includes(q) ||
          authorName.includes(q) ||
          p.authorUsername.toLowerCase().includes(q)
        );
      });
    } else if (view === 'feed' && profile) {
      // Personalized algorithm: accepted friends first + boosted by liked/commented subjects & authors
      const affinity = loadUserAffinity(profile.uid);
      list = rankFeedPosts(list, {
        currentUser: profile,
        acceptedFriendIds,
        affinity,
      });
    }
    const priorityId = focusedPostId || sharedPostId;
    if (priorityId) {
      const target = list.find((p) => p.id === priorityId);
      if (target) return [target, ...list.filter((p) => p.id !== priorityId)];
    }
    return list;
  }, [
    posts,
    blockedByMe,
    blockedMe,
    view,
    bookmarkedIds,
    searchQuery,
    focusedPostId,
    sharedPostId,
    resolvedAuthorProfiles,
    profile,
    acceptedFriendIds,
    affinityVersion,
  ]);

  const handleViewProfile = (uid: string) => {
    setProfileTargetUid(uid);
    setView('profile');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenPostFromNotif = (postId: string) => {
    setFocusedPostId(postId);
    setSearchQuery('');
    setView('feed');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartDM = async (peerUid: string) => {
    if (!profile) return;
    if (!isEmailVerified) {
      notify('Verify your email to send direct messages.', 'error');
      return;
    }
    try {
      const conv = await getOrCreateDirectConversation(profile.uid, peerUid);
      setActiveConvId(conv.id);
      setView('messages');
    } catch (err) {
      notify(getFriendlyErrorMessage(err), 'error');
    }
  };

  const handleQuickConnect = async (recipientUid: string) => {
    if (!profile) return;
    if (!isEmailVerified) {
      notify('Verify your email to send friend requests.', 'error');
      return;
    }
    try {
      await sendConnectionRequest(profile.uid, recipientUid);
      void createNotification({
        recipientId: recipientUid,
        actor: profile,
        type: 'connection_request',
      });
      await refreshSafetyData();
      notify('Friend request sent!', 'success');
    } catch (err) {
      notify(getFriendlyErrorMessage(err), 'error');
    }
  };

  const handleBlockUser = async (targetUid: string) => {
    if (!profile) return;
    try {
      await blockUser(profile.uid, targetUid);
      await refreshSafetyData();
      notify('User blocked. Their posts and messages are now hidden.', 'success');
    } catch (err) {
      notify(getFriendlyErrorMessage(err), 'error');
    }
  };

  const handleUnblockUser = async (targetUid: string) => {
    if (!profile) return;
    try {
      await unblockUser(profile.uid, targetUid);
      await refreshSafetyData();
      notify('User unblocked.');
    } catch (err) {
      notify(getFriendlyErrorMessage(err), 'error');
    }
  };

  const handleSubmitReport = async (reason: ReportReason, details: string) => {
    if (!profile || !reportTarget) return;
    await submitReport({
      reporter: profile,
      targetType: reportTarget.type,
      targetId: reportTarget.id,
      targetOwnerId: reportTarget.ownerId,
      targetPreview: reportTarget.preview,
      reason,
      details,
    });
    notify('Report sent to moderators for review.', 'success');
  };

  const handleToggleBookmarkLocal = (postId: string, saved: boolean) => {
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (saved) next.add(postId);
      else next.delete(postId);
      return next;
    });
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F6F7F9] dark:bg-[#090C12] text-[#5B6472] gap-3 text-sm">
        <div className="w-10 h-10 rounded-xl bg-[#0D1117] dark:bg-white text-white dark:text-[#0D1117] flex items-center justify-center">
          <BookOpen className="w-5 h-5" />
        </div>
        <div className="flex items-center gap-2 text-xs font-medium">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2554E8] dark:text-[#608BFF]" />
          <span>Loading StudyLoop...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return <AuthScreen dark={dark} onToggleTheme={() => setDark((d) => !d)} />;
  }

  const rank = getRankInfo(profile);
  const incomingRequestCount = connections.filter(
    (c) => c.status === 'pending' && c.recipientId === profile.uid
  ).length;
  const unreadNotifCount = notifications.filter((n) => !n.isRead).length + incomingRequestCount;

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#090C12] text-[#0D1117] dark:text-[#F0F3F8] pb-22 lg:pb-14">
      {/* Top Bar Contract: Brand | Nav | Expandable Search + Ask Problem */}
      <header className="sticky top-0 z-30 h-14 bg-white/92 dark:bg-[#0E131D]/92 backdrop-blur-md border-b border-[#E5E7EC] dark:border-[#1F2633]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-6">
          {/* Zone 1: Clean Brand Wordmark (hides only on narrow mobile when search is expanded) */}
          <button
            onClick={() => {
              setFocusedPostId(null);
              setView('feed');
            }}
            className={`font-display text-[17px] font-bold tracking-[-0.02em] text-[#0D1117] dark:text-white whitespace-nowrap shrink-0 items-center gap-2 ${
              searchOpen ? 'hidden sm:flex' : 'flex'
            }`}
          >
            <span className="w-7 h-7 rounded-lg bg-[#0D1117] dark:bg-white text-white dark:text-[#0D1117] inline-flex items-center justify-center">
              <BookOpen className="w-3.5 h-3.5" />
            </span>
            StudyLoop
          </button>

          {/* Zone 2: Concise single-line desktop nav links (hidden while search expands on medium screens to give roomy input) */}
          <nav
            className={`${
              searchOpen ? 'hidden lg:flex' : 'hidden md:flex'
            } items-center gap-7 h-full text-sm font-medium text-[#5B6472] dark:text-[#8B95A7]`}
          >
            {[
              { id: 'feed' as AppView, label: 'Feed', badge: 0 },
              { id: 'notifications' as AppView, label: 'Notifications', badge: unreadNotifCount },
              { id: 'messages' as AppView, label: 'Messages', badge: 0 },
              { id: 'saved' as AppView, label: 'Saved', badge: 0 },
              ...(isAdmin ? [{ id: 'admin' as AppView, label: 'Admin', badge: 0 }] : []),
            ].map((tab) => {
              const active = view === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    if (tab.id === 'feed') {
                      setFocusedPostId(null);
                      setAffinityVersion((v) => v + 1);
                    }
                    setView(tab.id);
                  }}
                  className={`relative h-full inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#0D1117] dark:text-white font-semibold'
                      : 'hover:text-[#0D1117] dark:hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.badge > 0 && (
                    <span className="min-w-[17px] h-[17px] px-1 rounded-full bg-[#2554E8] dark:bg-[#608BFF] text-white dark:text-[#090C12] text-[10px] font-bold font-mono inline-flex items-center justify-center tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#0D1117] dark:bg-white rounded-t-full" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Expandable Search + Ask Problem */}
          <div className={`flex items-center gap-2 ${searchOpen ? 'flex-1 sm:flex-initial justify-end' : 'shrink-0'}`}>
            <div
              className={`relative flex items-center transition-all duration-250 ease-out overflow-hidden rounded-xl border ${
                searchOpen
                  ? 'flex-1 sm:flex-initial w-full sm:w-64 lg:w-72 bg-[#F6F7F9] dark:bg-[#141A26] border-[#D2D6DF] dark:border-[#2A3346] focus-within:border-[#2554E8] dark:focus-within:border-[#608BFF] focus-within:ring-2 focus-within:ring-[#2554E8]/15'
                  : 'w-9 h-9 border-[#E5E7EC] dark:border-[#242D3D] bg-[#F6F7F9] dark:bg-[#141A26] hover:bg-[#ECEEF3] dark:hover:bg-[#1B2231]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (!searchOpen) {
                    setSearchOpen(true);
                  } else {
                    searchInputRef.current?.focus();
                  }
                }}
                aria-label="Search students or problems"
                className={`shrink-0 flex items-center justify-center text-[#5B6472] dark:text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white transition-colors ${
                  searchOpen ? 'w-9 h-9 pl-0.5' : 'w-full h-full'
                }`}
              >
                <Search className="w-4 h-4" />
              </button>

              {searchOpen && (
                <>
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchQuery(val);
                      if (val.trim() && view !== 'feed') setView('feed');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setSearchQuery('');
                        setSearchOpen(false);
                      }
                    }}
                    onBlur={() => {
                      if (!searchQuery.trim()) setSearchOpen(false);
                    }}
                    placeholder="Search students, @user, problems..."
                    className="flex-1 min-w-0 h-9 pr-1 text-[13px] bg-transparent text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      if (searchQuery) {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      } else {
                        setSearchOpen(false);
                      }
                    }}
                    aria-label={searchQuery ? 'Clear search' : 'Close search'}
                    className="w-8 h-8 mr-0.5 rounded-lg flex items-center justify-center text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white hover:bg-[#E5E7EC]/60 dark:hover:bg-[#1F2633] shrink-0 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>

            <button
              onClick={() => {
                if (!isEmailVerified) {
                  notify('Please verify your email before posting a problem.', 'error');
                  return;
                }
                setShowComposer(true);
              }}
              className={`h-9 px-3.5 sm:px-4 text-xs font-semibold text-white bg-[#0D1117] hover:bg-[#1E2634] dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] rounded-xl items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                searchOpen ? 'hidden sm:inline-flex' : 'inline-flex'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ask Problem</span>
            </button>
          </div>
        </div>
      </header>

      {/* Email Verification Gate Banner */}
      {!isEmailVerified && (
        <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900/60">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <MailCheck className="w-4 h-4 shrink-0" />
              <span>
                Verify your email (<strong>{firebaseUser.email}</strong>) to unlock posting, answers, and messaging.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={async () => {
                  setResendingEmail(true);
                  try {
                    await resendVerification();
                    notify('Verification email sent! Check your inbox.', 'success');
                  } catch (err) {
                    notify(getFriendlyErrorMessage(err), 'error');
                  } finally {
                    setResendingEmail(false);
                  }
                }}
                disabled={resendingEmail}
                className="px-3 py-1 rounded-lg bg-amber-900/10 hover:bg-amber-900/20 dark:bg-amber-200/10 font-medium"
              >
                {resendingEmail ? 'Sending...' : 'Resend email'}
              </button>
              <button
                onClick={async () => {
                  await refreshAuthState();
                  notify('Verification status refreshed.');
                }}
                className="px-3 py-1 rounded-lg bg-amber-700 text-white hover:bg-amber-800 font-medium inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> I verified
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Responsive Workspace */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 sm:pt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Navigation & Profile Rail (Desktop) */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-4 sticky top-20">
          <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl overflow-hidden">
            <div className="h-14 bg-[#F1F3F6] dark:bg-[#161C27] bg-subtle-grid border-b border-[#E5E7EC] dark:border-[#1F2633]" />
            <div className="px-5 pb-5 -mt-7 space-y-4">
              <button
                onClick={() => handleViewProfile(profile.uid)}
                className="flex flex-col items-start gap-2.5 text-left w-full group"
              >
                <Avatar
                  src={profile.photoUrl}
                  name={profile.fullName}
                  size="lg"
                  className="ring-4 ring-white dark:ring-[#111620]"
                />
                <div className="min-w-0 w-full">
                  <div className="flex items-center gap-1">
                    <span className="font-display text-[15px] font-bold text-[#0D1117] dark:text-[#F0F3F8] group-hover:text-[#2554E8] dark:group-hover:text-[#608BFF] transition-colors truncate">
                      {profile.fullName}
                    </span>
                    {profile.isVerified && <VerifiedBadge size="xs" />}
                  </div>
                  <p className="text-xs font-mono text-[#5B6472] dark:text-[#8B95A7] truncate">
                    @{profile.username}
                  </p>
                  <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] mt-0.5">{rank.label}</p>
                </div>
              </button>

              <div className="grid grid-cols-3 gap-2 py-3.5 border-y border-[#ECEEF2] dark:border-[#1C2330] text-center">
                <div>
                  <div className="font-display text-base font-bold tabular-nums text-[#0D1117] dark:text-[#F0F3F8]">
                    {profile.postsCount}
                  </div>
                  <div className="text-[11px] text-[#5B6472] dark:text-[#8B95A7]">Posts</div>
                </div>
                <div>
                  <div className="font-display text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {profile.acceptedAnswersCount}
                  </div>
                  <div className="text-[11px] text-[#5B6472] dark:text-[#8B95A7]">Solved</div>
                </div>
                <div>
                  <div className="font-display text-base font-bold tabular-nums text-[#0D1117] dark:text-[#F0F3F8]">
                    {profile.connectionsCount}
                  </div>
                  <div className="text-[11px] text-[#5B6472] dark:text-[#8B95A7]">Peers</div>
                </div>
              </div>

              <div className="space-y-0.5 text-[13px] font-medium">
                <button
                  onClick={() => handleViewProfile(profile.uid)}
                  className="w-full px-3 py-2 rounded-xl text-left text-[#363E4B] dark:text-[#C9D1DF] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] flex items-center gap-2.5 transition-colors"
                >
                  <UserIcon className="w-4 h-4 text-[#5B6472] dark:text-[#8B95A7]" /> My Profile
                </button>
                {isAdmin && (
                  <button
                    onClick={() => setView('admin')}
                    className="w-full px-3 py-2 rounded-xl text-left text-[#2554E8] dark:text-[#608BFF] hover:bg-[#EEF2FE] dark:hover:bg-[#18223A] flex items-center gap-2.5 transition-colors"
                  >
                    <Shield className="w-4 h-4" /> Admin Panel
                  </button>
                )}
                <button
                  onClick={() => setDark((d) => !d)}
                  className="w-full px-3 py-2 rounded-xl text-left text-[#363E4B] dark:text-[#C9D1DF] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] flex items-center gap-2.5 transition-colors"
                >
                  {dark ? <Sun className="w-4 h-4 text-[#5B6472] dark:text-[#8B95A7]" /> : <Moon className="w-4 h-4 text-[#5B6472]" />}
                  {dark ? 'Light Mode' : 'Dark Mode'}
                </button>
                <button
                  onClick={() => void logout()}
                  className="w-full px-3 py-2 rounded-xl text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2.5 transition-colors"
                >
                  <LogOut className="w-4 h-4" /> Log Out
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Center Main Content */}
        <section
          className={
            view === 'messages' || view === 'admin'
              ? 'lg:col-span-9 min-w-0'
              : 'lg:col-span-6 min-w-0 space-y-5'
          }
        >
          {(view === 'feed' || view === 'saved') && (
            <>
              {view === 'feed' ? (
                <div className="space-y-4">
                  {/* Active Search Results Strip (when user searches from header) */}
                  {searchQuery.trim() ? (
                    <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs text-[#5B6472] dark:text-[#8B95A7] min-w-0">
                          <Search className="w-3.5 h-3.5 shrink-0 text-[#2554E8] dark:text-[#608BFF]" />
                          <span className="truncate">
                            Results for <strong className="text-[#0D1117] dark:text-white">&ldquo;{searchQuery.trim()}&rdquo;</strong>
                          </span>
                        </div>
                        <button
                          onClick={() => {
                            setSearchQuery('');
                            setSearchOpen(false);
                          }}
                          className="text-xs font-semibold text-[#2554E8] dark:text-[#608BFF] hover:underline shrink-0"
                        >
                          Clear
                        </button>
                      </div>

                      {(searchingUsers || searchUsersResults.length > 0) && (
                        <div className="pt-2.5 border-t border-[#ECEEF2] dark:border-[#1C2330] space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8B95A7]">
                              Students
                            </span>
                            {searchingUsers && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8B95A7]" />}
                          </div>
                          <div className="divide-y divide-[#ECEEF2] dark:divide-[#1C2330]">
                            {searchUsersResults.map((u) => {
                              const existingConn = connections.find((c) => c.users.includes(u.uid));
                              return (
                                <div
                                  key={u.uid}
                                  className="py-2.5 flex items-center justify-between gap-3"
                                >
                                  <button
                                    onClick={() => handleViewProfile(u.uid)}
                                    className="flex items-center gap-2.5 min-w-0 text-left group"
                                  >
                                    <Avatar src={u.photoUrl} name={u.fullName} size="sm" />
                                    <div className="min-w-0">
                                      <div className="text-sm font-semibold text-[#0D1117] dark:text-[#F0F3F8] group-hover:text-[#2554E8] dark:group-hover:text-[#608BFF] flex items-center gap-1 truncate">
                                        {u.fullName}
                                        {u.isVerified && <VerifiedBadge size="xs" />}
                                      </div>
                                      <div className="text-xs text-[#5B6472] dark:text-[#8B95A7] truncate">
                                        <span className="font-mono">@{u.username}</span>
                                        {u.institute ? ` · ${u.institute}` : ''}
                                      </div>
                                    </div>
                                  </button>
                                  {!existingConn ? (
                                    <button
                                      onClick={() => void handleQuickConnect(u.uid)}
                                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0D1117] hover:bg-[#1E2634] dark:bg-white dark:text-[#0D1117] dark:hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 shrink-0 transition-colors"
                                    >
                                      <UserPlus className="w-3.5 h-3.5" /> Add
                                    </button>
                                  ) : existingConn.status === 'accepted' ? (
                                    <button
                                      onClick={() => void handleStartDM(u.uid)}
                                      className="px-3 py-1.5 text-xs font-medium border border-[#E5E7EC] dark:border-[#1F2633] text-[#0D1117] dark:text-[#F0F3F8] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] rounded-lg shrink-0 transition-colors"
                                    >
                                      Message
                                    </button>
                                  ) : (
                                    <span className="text-xs text-[#8B95A7] font-medium shrink-0">Pending</span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Stories Strip (replaces old feed search bar) */}
                      <StoriesBar
                        stories={stories.filter(
                          (s) => !blockedByMe.has(s.authorId) && !blockedMe.has(s.authorId)
                        )}
                        currentUser={profile}
                        authorProfiles={resolvedAuthorProfiles}
                        isAdmin={isAdmin}
                        isEmailVerified={isEmailVerified}
                        onViewProfile={handleViewProfile}
                        onNotify={notify}
                      />

                      {/* Upgraded Quick Share / Post Composer Bar */}
                      <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-4 space-y-3 hover:border-[#D2D6DF] dark:hover:border-[#2C3546] transition-colors">
                        <div className="flex items-center gap-3">
                          <button
                            onClick={() => handleViewProfile(profile.uid)}
                            className="shrink-0 rounded-full"
                          >
                            <Avatar src={profile.photoUrl} name={profile.fullName} size="md" />
                          </button>
                          <button
                            onClick={() => {
                              if (!isEmailVerified) {
                                notify('Please verify your email before posting a problem.', 'error');
                                return;
                              }
                              setShowComposer(true);
                            }}
                            className="flex-1 text-left px-4 py-2.5 rounded-xl bg-[#F4F5F8] dark:bg-[#161D29] hover:bg-[#ECEEF3] dark:hover:bg-[#1C2434] border border-transparent hover:border-[#E2E5EC] dark:hover:border-[#263044] text-sm text-[#5B6472] dark:text-[#8B95A7] transition-all truncate"
                          >
                            What study problem are you working on, {profile.fullName.split(' ')[0]}?
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#ECEEF2] dark:border-[#1C2330]">
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => {
                                if (!isEmailVerified) {
                                  notify('Please verify your email before posting a problem.', 'error');
                                  return;
                                }
                                setShowComposer(true);
                              }}
                              className="px-3 py-1.5 rounded-xl text-xs font-medium text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] hover:text-[#0D1117] dark:hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                              <ImagePlus className="w-4 h-4 text-[#2554E8] dark:text-[#608BFF]" />
                              <span>Photo</span>
                            </button>
                            <button
                              onClick={() => {
                                if (!isEmailVerified) {
                                  notify('Please verify your email before posting a problem.', 'error');
                                  return;
                                }
                                setShowComposer(true);
                              }}
                              className="px-3 py-1.5 rounded-xl text-xs font-medium text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] hover:text-[#0D1117] dark:hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                              <PenLine className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>Write Question</span>
                            </button>
                          </div>

                          <button
                            onClick={() => {
                              if (!isEmailVerified) {
                                notify('Please verify your email before posting a problem.', 'error');
                                return;
                              }
                              setShowComposer(true);
                            }}
                            className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#0D1117] hover:bg-[#1E2634] dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Share Post</span>
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-5 sm:p-6">
                  <h1 className="font-display text-xl font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">
                    Saved Problems
                  </h1>
                  <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] mt-1">
                    {visiblePosts.length} bookmarked posts ready for exam revision
                  </p>
                </div>
              )}

              {loadingPosts && posts.length === 0 ? (
                <div className="space-y-4">
                  {[1, 2].map((i) => (
                    <div
                      key={i}
                      className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-6 space-y-3 animate-pulse"
                    >
                      <div className="h-4 w-40 bg-[#ECEEF2] dark:bg-[#1C2330] rounded" />
                      <div className="h-5 w-3/4 bg-[#ECEEF2] dark:bg-[#1C2330] rounded" />
                      <div className="h-16 w-full bg-[#F4F5F8] dark:bg-[#171D29] rounded-xl" />
                    </div>
                  ))}
                </div>
              ) : visiblePosts.length === 0 ? (
                <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl overflow-hidden">
                  <div className="grid sm:grid-cols-2 items-stretch">
                    <div className="p-6 sm:p-8 flex flex-col justify-center space-y-3">
                      <h3 className="font-display text-lg font-bold text-[#0D1117] dark:text-[#F0F3F8]">
                        {view === 'saved'
                          ? 'No bookmarked problems yet'
                          : searchQuery.trim()
                          ? 'No matching problems found'
                          : 'Start the study feed'}
                      </h3>
                      <p className="text-sm text-[#5B6472] dark:text-[#8B95A7] leading-relaxed">
                        {view === 'saved'
                          ? 'Bookmark tricky questions so you can review accepted solutions before exams.'
                          : searchQuery.trim()
                          ? `Try searching another keyword, subject, or @username.`
                          : 'Post your first Physics, Math, ICT, or Coding problem with clear photos to get peer solutions.'}
                      </p>
                      {view === 'feed' && !searchQuery.trim() && (
                        <button
                          onClick={() => {
                            if (!isEmailVerified) {
                              notify('Verify your email to post a question.', 'error');
                              return;
                            }
                            setShowComposer(true);
                          }}
                          className="w-fit mt-2 px-4 py-2 text-xs font-semibold text-white bg-[#0D1117] hover:bg-[#1E2634] dark:bg-white dark:text-[#0D1117] rounded-xl inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Plus className="w-4 h-4" /> Ask First Problem
                        </button>
                      )}
                    </div>
                    <img
                      src={APP_ASSETS.samplePhysics}
                      alt="Sample physics problem diagram"
                      referrerPolicy="no-referrer"
                      className="w-full h-48 sm:h-full object-cover bg-[#F4F5F8] dark:bg-[#171D29]"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {visiblePosts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      currentUser={profile}
                      authorProfiles={resolvedAuthorProfiles}
                      isAdmin={isAdmin}
                      isEmailVerified={isEmailVerified}
                      isBookmarked={bookmarkedIds.has(post.id)}
                      onToggleBookmarkLocal={handleToggleBookmarkLocal}
                      onOpenLightbox={(imgs, idx) => setLightbox({ images: imgs, index: idx })}
                      onViewProfile={handleViewProfile}
                      onReport={(type, id, ownerId, preview) =>
                        setReportTarget({ type, id, ownerId, preview })
                      }
                      onBlockUser={(uid) => void handleBlockUser(uid)}
                      onPostChanged={() => void loadFeed(true)}
                      onNotify={notify}
                      initialExpanded={post.id === (focusedPostId || sharedPostId)}
                    />
                  ))}

                  {view === 'feed' && hasMore && !searchQuery.trim() && (
                    <div className="flex justify-center pt-2">
                      <button
                        onClick={() => void loadFeed(false)}
                        disabled={loadingPosts}
                        className="px-5 py-2.5 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-200 shadow-xs transition-colors"
                      >
                        {loadingPosts ? 'Loading...' : 'Load more problems'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {view === 'notifications' && (
            <NotificationsView
              currentUser={profile}
              notifications={notifications}
              loading={loadingNotifs}
              connections={connections}
              onRefreshSafety={refreshSafetyData}
              onViewProfile={handleViewProfile}
              onOpenPost={handleOpenPostFromNotif}
              onNotify={notify}
            />
          )}

          {view === 'messages' && (
            <MessagesView
              currentUser={profile}
              isEmailVerified={isEmailVerified}
              connections={connections}
              blockedByMe={blockedByMe}
              blockedMe={blockedMe}
              initialConvId={activeConvId}
              onOpenLightbox={(imgs, idx) => setLightbox({ images: imgs, index: idx })}
              onReport={(type, id, ownerId, preview) => setReportTarget({ type, id, ownerId, preview })}
              onNotify={notify}
            />
          )}

          {view === 'profile' && (
            <ProfileView
              targetUid={profileTargetUid || profile.uid}
              currentUser={profile}
              isAdmin={isAdmin}
              isEmailVerified={isEmailVerified}
              connections={connections}
              blockedByMe={blockedByMe}
              blockedMe={blockedMe}
              bookmarkedIds={bookmarkedIds}
              onToggleBookmarkLocal={handleToggleBookmarkLocal}
              onRefreshSafety={refreshSafetyData}
              onStartDM={(uid) => void handleStartDM(uid)}
              onOpenLightbox={(imgs, idx) => setLightbox({ images: imgs, index: idx })}
              onViewProfile={handleViewProfile}
              onReport={(type, id, ownerId, preview) => setReportTarget({ type, id, ownerId, preview })}
              onBlockUser={(uid) => void handleBlockUser(uid)}
              onUnblockUser={(uid) => void handleUnblockUser(uid)}
              onNotify={notify}
              onLogout={() => void logout()}
              dark={dark}
              onToggleTheme={() => setDark((d) => !d)}
              onOpenAdmin={() => setView('admin')}
            />
          )}

          {view === 'admin' && isAdmin && (
            <AdminPanel
              currentUser={profile}
              onNotify={notify}
              onPostDeleted={() => void loadFeed(true)}
              onUserVerifiedChanged={(uid, isVerified) => {
                setAuthorProfiles((prev) =>
                  prev[uid] ? { ...prev, [uid]: { ...prev[uid], isVerified } } : prev
                );
                setPosts((prev) =>
                  prev.map((p) => (p.authorId === uid ? { ...p, authorVerified: isVerified } : p))
                );
              }}
            />
          )}
        </section>

        {/* Right Utility Rail (Desktop Feed / Notifications / Profile / Saved) */}
        {view !== 'messages' && view !== 'admin' && (
          <aside className="hidden lg:flex lg:col-span-3 flex-col gap-4 sticky top-20">
            <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-[#0D1117] dark:text-[#F0F3F8] flex items-center gap-2">
                  <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Top Solvers
                </h2>
                <span className="text-[11px] font-mono text-[#8B95A7]">Rank</span>
              </div>
              {topSolvers.length === 0 ? (
                <p className="text-xs text-[#5B6472] dark:text-[#8B95A7]">Ranks update as answers are accepted.</p>
              ) : (
                <div className="space-y-3">
                  {topSolvers.map((s, idx) => {
                    const liveSolver = resolvedAuthorProfiles[s.uid] || s;
                    return (
                      <button
                        key={s.uid}
                        onClick={() => handleViewProfile(s.uid)}
                        className="w-full flex items-center justify-between gap-2.5 text-left group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-5 text-[11px] font-mono tabular-nums text-[#8B95A7] shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <Avatar src={liveSolver.photoUrl} name={liveSolver.fullName} size="sm" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#0D1117] dark:text-[#F0F3F8] group-hover:text-[#2554E8] dark:group-hover:text-[#608BFF] flex items-center gap-1 truncate">
                              {liveSolver.fullName} {liveSolver.isVerified && <VerifiedBadge size="xs" />}
                            </div>
                            <div className="text-[11px] text-[#5B6472] dark:text-[#8B95A7] font-mono truncate">
                              @{liveSolver.username}
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                          {liveSolver.acceptedAnswersCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl overflow-hidden">
              <div className="relative h-28 overflow-hidden bg-[#0D1117]">
                <img
                  src={APP_ASSETS.sampleMath}
                  alt="Calculus notes preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090C12]/70 via-transparent to-transparent" />
              </div>
              <div className="p-4 space-y-1.5">
                <h3 className="font-display text-sm font-semibold text-[#0D1117] dark:text-[#F0F3F8]">
                  Clear photos get faster answers
                </h3>
                <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] leading-relaxed">
                  Upload neat notebook sketches (JPG, PNG, WebP up to 5 MB) and mark the accepted solution once solved.
                </p>
              </div>
            </div>
          </aside>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#0E131D]/95 backdrop-blur-lg border-t border-[#E5E7EC] dark:border-[#1F2633] grid grid-cols-5 h-16 pb-safe"
        aria-label="Primary navigation"
      >
        {[
          { id: 'feed' as AppView, label: 'Feed', icon: Home, badge: 0 },
          { id: 'notifications' as AppView, label: 'Alerts', icon: Bell, badge: unreadNotifCount },
          { id: 'messages' as AppView, label: 'Chat', icon: MessageCircle, badge: 0 },
          { id: 'saved' as AppView, label: 'Saved', icon: Bookmark, badge: 0 },
          { id: 'profile' as AppView, label: 'Profile', icon: UserIcon, badge: 0 },
        ].map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                if (item.id === 'profile') setProfileTargetUid(profile.uid);
                setView(item.id);
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                active
                  ? 'text-[#0D1117] dark:text-white'
                  : 'text-[#6B7482] dark:text-[#7E899B]'
              }`}
            >
              {active && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-[2px] rounded-b-full bg-[#0D1117] dark:bg-white" />
              )}
              <span className="relative">
                <Icon className="w-5 h-5" />
                {item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#2554E8] dark:bg-[#608BFF] text-white dark:text-[#090C12] text-[9px] font-bold font-mono flex items-center justify-center tabular-nums">
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals & Overlays */}
      {showComposer && (
        <PostComposer
          author={profile}
          existingPosts={posts}
          onClose={() => setShowComposer(false)}
          onCreated={() => loadFeed(true)}
        />
      )}

      {lightbox && (
        <ImageLightbox
          images={lightbox.images}
          initialIndex={lightbox.index}
          onClose={() => setLightbox(null)}
        />
      )}

      {reportTarget && (
        <ReportModal
          targetType={reportTarget.type}
          targetLabel={reportTarget.preview}
          onSubmit={handleSubmitReport}
          onClose={() => setReportTarget(null)}
        />
      )}

      {toast && (
        <ConfirmToast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <StudyLoopApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
