import { useState, useEffect } from 'react';
import { Search, UserPlus, Check, X, MessageCircle, Loader2 } from 'lucide-react';
import { Avatar, VerifiedBadge, RankLabel } from './SharedUI';
import { PostCard } from './PostCard';
import {
  fetchPostsPage,
  fetchUserProfile,
  respondToConnectionRequest,
  searchUsers,
  sendConnectionRequest,
} from '../lib/firestoreService';
import { getRankInfo, SUBJECTS, type ConnectionItem, type PostItem, type UserProfile } from '../types';

export function DiscoverView({
  currentUser,
  isAdmin,
  isEmailVerified,
  connections,
  blockedByMe,
  blockedMe,
  bookmarkedIds,
  onToggleBookmarkLocal,
  onRefreshSafety,
  onViewProfile,
  onStartDM,
  onOpenLightbox,
  onReport,
  onBlockUser,
  onNotify,
}: {
  currentUser: UserProfile;
  isAdmin: boolean;
  isEmailVerified: boolean;
  connections: ConnectionItem[];
  blockedByMe: Set<string>;
  blockedMe: Set<string>;
  bookmarkedIds: Set<string>;
  onToggleBookmarkLocal: (postId: string, saved: boolean) => void;
  onRefreshSafety: () => Promise<void>;
  onViewProfile: (uid: string) => void;
  onStartDM: (peerUid: string) => void;
  onOpenLightbox: (images: string[], idx: number) => void;
  onReport: (type: 'post' | 'comment' | 'user', id: string, ownerId: string, preview: string) => void;
  onBlockUser: (uid: string) => void;
  onNotify: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}) {
  const [tab, setTab] = useState<'students' | 'posts' | 'requests'>('students');
  const [queryText, setQueryText] = useState('');
  const [subject, setSubject] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Open' | 'Solved'>('All');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [pendingProfiles, setPendingProfiles] = useState<Record<string, UserProfile>>({});
  const [loading, setLoading] = useState(false);

  const incomingRequests = connections.filter(
    (c) => c.status === 'pending' && c.recipientId === currentUser.uid
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        if (tab === 'students') {
          const found = await searchUsers(queryText, 30);
          if (active) {
            setUsers(
              found.filter(
                (u) => u.uid !== currentUser.uid && !blockedByMe.has(u.uid) && !blockedMe.has(u.uid)
              )
            );
          }
        } else if (tab === 'posts') {
          const page = await fetchPostsPage({ subject, status: statusFilter, pageSize: 30 });
          const term = queryText.trim().toLowerCase();
          const filtered = page.posts.filter((p) => {
            if (blockedByMe.has(p.authorId) || blockedMe.has(p.authorId)) return false;
            if (!term) return true;
            return (
              p.title.toLowerCase().includes(term) ||
              p.content.toLowerCase().includes(term) ||
              p.subject.toLowerCase().includes(term) ||
              p.authorName.toLowerCase().includes(term)
            );
          });
          if (active) setPosts(filtered);
        } else if (tab === 'requests') {
          const map: Record<string, UserProfile> = {};
          for (const req of incomingRequests) {
            const p = await fetchUserProfile(req.requesterId);
            if (p) map[req.requesterId] = p;
          }
          if (active) setPendingProfiles(map);
        }
      } catch {
        // silent fallback
      } finally {
        if (active) setLoading(false);
      }
    };
    const t = setTimeout(() => void load(), 200);
    return () => {
      active = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, queryText, subject, statusFilter, connections.length, blockedByMe.size, blockedMe.size]);

  const handleConnect = async (recipientId: string) => {
    if (!isEmailVerified) {
      onNotify('Verify your email to send connection requests.', 'error');
      return;
    }
    try {
      await sendConnectionRequest(currentUser.uid, recipientId);
      await onRefreshSafety();
      onNotify('Connection request sent.', 'success');
    } catch {
      onNotify('Could not send request.', 'error');
    }
  };

  const handleRespond = async (conn: ConnectionItem, decision: 'accepted' | 'declined') => {
    try {
      await respondToConnectionRequest(conn.id, conn.requesterId, conn.recipientId, decision);
      await onRefreshSafety();
      onNotify(decision === 'accepted' ? 'Connected! Direct messages unlocked.' : 'Request declined.');
    } catch {
      onNotify('Could not update request.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">Discover & Search</h1>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
            {(['students', 'posts', 'requests'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === t
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t === 'students' ? 'Students' : t === 'posts' ? 'Problems' : `Requests (${incomingRequests.length})`}
              </button>
            ))}
          </div>
        </div>

        {tab !== 'requests' && (
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder={
                  tab === 'students'
                    ? 'Search students by full name, @username, or institute...'
                    : 'Search problems by keyword, subject, or author...'
                }
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600"
              />
            </div>

            {tab === 'posts' && (
              <div className="flex gap-2">
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                >
                  <option value="All">All Subjects</option>
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'All' | 'Open' | 'Solved')}
                  className="px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                >
                  <option value="All">All Status</option>
                  <option value="Open">Open</option>
                  <option value="Solved">Solved</option>
                </select>
              </div>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="py-12 flex items-center justify-center text-slate-500 text-sm gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Searching...
        </div>
      ) : tab === 'students' ? (
        <div className="grid sm:grid-cols-2 gap-4">
          {users.length === 0 ? (
            <div className="sm:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching students found.
            </div>
          ) : (
            users.map((u) => {
              const conn = connections.find((c) => c.users.includes(u.uid));
              const rank = getRankInfo(u);
              return (
                <div
                  key={u.uid}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button onClick={() => onViewProfile(u.uid)} className="shrink-0">
                      <Avatar src={u.photoUrl} name={u.fullName} size="lg" />
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => onViewProfile(u.uid)}
                          className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 truncate"
                        >
                          {u.fullName}
                        </button>
                        {u.isVerified && <VerifiedBadge size="xs" />}
                      </div>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                        @{u.username}
                      </p>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {u.institute && <span className="truncate">{u.institute}</span>}
                        <RankLabel label={rank.label} />
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {!conn ? (
                      <button
                        onClick={() => handleConnect(u.uid)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-1"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Connect
                      </button>
                    ) : conn.status === 'accepted' ? (
                      <button
                        onClick={() => onStartDM(u.uid)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> Message
                      </button>
                    ) : conn.status === 'pending' && conn.recipientId === currentUser.uid ? (
                      <button
                        onClick={() => handleRespond(conn, 'accepted')}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                      >
                        Accept
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400 font-medium">Pending</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : tab === 'requests' ? (
        <div className="space-y-3">
          {incomingRequests.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No pending connection requests.
            </div>
          ) : (
            incomingRequests.map((conn) => {
              const p = pendingProfiles[conn.requesterId];
              return (
                <div
                  key={conn.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={p?.photoUrl} name={p?.fullName || 'Student'} size="md" />
                    <div className="min-w-0">
                      <button
                        onClick={() => onViewProfile(conn.requesterId)}
                        className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:underline truncate flex items-center gap-1"
                      >
                        {p?.fullName || 'Student'}
                        {p?.isVerified && <VerifiedBadge size="xs" />}
                      </button>
                      <p className="text-xs font-mono text-slate-500">@{p?.username || conn.requesterId.slice(0, 8)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleRespond(conn, 'accepted')}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Accept
                    </button>
                    <button
                      onClick={() => handleRespond(conn, 'declined')}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" /> Decline
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : posts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No matching study problems found.
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentUser={currentUser}
              isAdmin={isAdmin}
              isEmailVerified={isEmailVerified}
              isBookmarked={bookmarkedIds.has(post.id)}
              onToggleBookmarkLocal={onToggleBookmarkLocal}
              onOpenLightbox={onOpenLightbox}
              onViewProfile={onViewProfile}
              onReport={onReport}
              onBlockUser={onBlockUser}
              onPostChanged={() => setTab('posts')}
              onNotify={onNotify}
            />
          ))}
        </div>
      )}
    </div>
  );
}
