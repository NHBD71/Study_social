import { useState, useEffect } from 'react';
import {
  Bell,
  UserPlus,
  UserCheck,
  Heart,
  MessageSquare,
  CheckCircle2,
  Check,
  X,
  Trash2,
  Loader2,
  CheckCheck,
} from 'lucide-react';
import { Avatar, VerifiedBadge } from './SharedUI';
import {
  deleteNotification,
  fetchUserProfile,
  markAllNotificationsRead,
  markNotificationRead,
  respondToConnectionRequest,
  createNotification,
} from '../lib/firestoreService';
import {
  formatRelativeTime,
  type ConnectionItem,
  type NotificationItem,
  type UserProfile,
} from '../types';

export function NotificationsView({
  currentUser,
  notifications,
  loading,
  connections,
  onRefreshSafety,
  onViewProfile,
  onOpenPost,
  onNotify,
}: {
  currentUser: UserProfile;
  notifications: NotificationItem[];
  loading: boolean;
  connections: ConnectionItem[];
  onRefreshSafety: () => Promise<void>;
  onViewProfile: (uid: string) => void;
  onOpenPost: (postId: string) => void;
  onNotify: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}) {
  const [filter, setFilter] = useState<'all' | 'requests' | 'activity'>('all');
  const [pendingProfiles, setPendingProfiles] = useState<Record<string, UserProfile>>({});
  const [busyConnId, setBusyConnId] = useState<string | null>(null);

  const pendingRequests = connections.filter(
    (c) => c.status === 'pending' && c.recipientId === currentUser.uid
  );

  useEffect(() => {
    pendingRequests.forEach((req) => {
      if (!pendingProfiles[req.requesterId]) {
        void fetchUserProfile(req.requesterId).then((p) => {
          if (p) setPendingProfiles((prev) => ({ ...prev, [req.requesterId]: p }));
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRequests.length]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleRespond = async (conn: ConnectionItem, decision: 'accepted' | 'declined') => {
    setBusyConnId(conn.id);
    try {
      await respondToConnectionRequest(conn.id, conn.requesterId, conn.recipientId, decision);
      if (decision === 'accepted') {
        await createNotification({
          recipientId: conn.requesterId,
          actor: currentUser,
          type: 'connection_accepted',
        });
      }
      await onRefreshSafety();
      onNotify(
        decision === 'accepted' ? 'Friend request accepted! Messaging unlocked.' : 'Request declined.',
        decision === 'accepted' ? 'success' : 'neutral'
      );
    } catch {
      onNotify('Could not update request. Please try again.', 'error');
    } finally {
      setBusyConnId(null);
    }
  };

  const handleNotificationClick = (n: NotificationItem) => {
    if (!n.isRead) void markNotificationRead(n.id);
    if (n.postId) {
      onOpenPost(n.postId);
    } else {
      onViewProfile(n.actorId);
    }
  };

  const filteredNotifs = notifications.filter((n) => {
    if (filter === 'requests') return n.type === 'connection_request' || n.type === 'connection_accepted';
    if (filter === 'activity') return n.type === 'post_like' || n.type === 'post_comment' || n.type === 'solution_accepted';
    return true;
  });

  const renderBadgeIcon = (type: NotificationItem['type']) => {
    switch (type) {
      case 'connection_request':
        return (
          <div className="w-8 h-8 rounded-xl bg-[#EEF2FE] dark:bg-[#18223A] text-[#2554E8] dark:text-[#608BFF] flex items-center justify-center shrink-0">
            <UserPlus className="w-4 h-4" />
          </div>
        );
      case 'connection_accepted':
        return (
          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <UserCheck className="w-4 h-4" />
          </div>
        );
      case 'post_like':
        return (
          <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <Heart className="w-4 h-4 fill-current" />
          </div>
        );
      case 'post_comment':
        return (
          <div className="w-8 h-8 rounded-xl bg-[#F4F5F8] dark:bg-[#19202D] text-[#0D1117] dark:text-[#E2E8F0] flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </div>
        );
      case 'solution_accepted':
        return (
          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        );
    }
  };

  const renderMessageText = (n: NotificationItem) => {
    switch (n.type) {
      case 'connection_request':
        return 'sent you a friend request.';
      case 'connection_accepted':
        return 'accepted your friend request. You can now message each other.';
      case 'post_like':
        return n.postTitle ? `liked your post "${n.postTitle}".` : 'liked your post.';
      case 'post_comment':
        return n.postTitle ? `commented on "${n.postTitle}".` : 'commented on your post.';
      case 'solution_accepted':
        return n.postTitle ? `marked your answer as the solution on "${n.postTitle}".` : 'accepted your solution.';
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F4F5F8] dark:bg-[#19202D] text-[#0D1117] dark:text-[#F0F3F8] flex items-center justify-center border border-[#E5E7EC] dark:border-[#242D3D]">
              <Bell className="w-4.5 h-4.5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">
                Notifications
              </h1>
              <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] tabular-nums">
                {pendingRequests.length} pending requests · {unreadCount} unread updates
              </p>
            </div>
          </div>

          {unreadCount > 0 && (
            <button
              onClick={async () => {
                await markAllNotificationsRead(notifications);
                onNotify('All notifications marked as read.', 'success');
              }}
              className="px-3.5 py-2 text-xs font-semibold text-[#2554E8] dark:text-[#608BFF] hover:bg-[#EEF2FE] dark:hover:bg-[#18223A]/70 rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F4F5F8] dark:bg-[#0D121B] border border-[#ECEEF2] dark:border-[#1C2330] rounded-xl w-fit">
          {([
            { id: 'all', label: 'All' },
            { id: 'requests', label: `Requests (${pendingRequests.length})` },
            { id: 'activity', label: 'Activity' },
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                filter === t.id
                  ? 'bg-white dark:bg-[#19202D] text-[#0D1117] dark:text-white border border-[#E5E7EC] dark:border-[#2A3446]'
                  : 'text-[#5B6472] dark:text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white border border-transparent'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Pending Friend / Connection Requests Section */}
      {filter !== 'activity' && pendingRequests.length > 0 && (
        <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#ECEEF2] dark:border-[#1C2330] flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[#5B6472] dark:text-[#8B95A7] tabular-nums">
              Friend Requests ({pendingRequests.length})
            </h2>
          </div>
          <div className="divide-y divide-[#ECEEF2] dark:divide-[#1C2330]">
            {pendingRequests.map((conn) => {
              const p = pendingProfiles[conn.requesterId];
              const busy = busyConnId === conn.id;
              return (
                <div key={conn.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <button onClick={() => onViewProfile(conn.requesterId)} className="shrink-0">
                      <Avatar src={p?.photoUrl} name={p?.fullName || 'Student'} size="lg" />
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          onClick={() => onViewProfile(conn.requesterId)}
                          className="font-display text-sm font-bold text-[#0D1117] dark:text-[#F0F3F8] hover:text-[#2554E8] dark:hover:text-[#608BFF] truncate transition-colors"
                        >
                          {p?.fullName || 'Loading student...'}
                        </button>
                        {p?.isVerified && <VerifiedBadge size="xs" />}
                      </div>
                      <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] mt-0.5">
                        sent you a friend request ·{' '}
                        <span className="font-mono text-[#8B95A7]">
                          {formatRelativeTime(conn.createdAt)}
                        </span>
                      </p>
                      {p?.institute && (
                        <p className="text-xs text-[#8B95A7] mt-0.5 truncate">
                          {p.institute} {p.batch ? `· ${p.batch}` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 sm:ml-2">
                    <button
                      disabled={busy}
                      onClick={() => void handleRespond(conn, 'accepted')}
                      className="flex-1 sm:flex-initial px-4 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      Accept
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => void handleRespond(conn, 'declined')}
                      className="flex-1 sm:flex-initial px-4 py-2 text-xs font-medium border border-[#E5E7EC] dark:border-[#242D3D] text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      Decline
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Activity Notifications Feed */}
      <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#ECEEF2] dark:border-[#1C2330]">
          <h2 className="text-xs font-semibold text-[#5B6472] dark:text-[#8B95A7]">
            Recent Activity
          </h2>
        </div>

        {loading ? (
          <div className="py-12 flex items-center justify-center text-sm text-[#8B95A7] gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading notifications...
          </div>
        ) : filteredNotifs.length === 0 ? (
          <div className="p-14 text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F4F5F8] dark:bg-[#19202D] text-[#8B95A7] flex items-center justify-center">
              <Bell className="w-5 h-5" />
            </div>
            <h3 className="font-display text-base font-bold text-[#0D1117] dark:text-[#F0F3F8]">
              All caught up
            </h3>
            <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] max-w-xs mx-auto leading-relaxed">
              When someone sends a friend request, likes your problem, or posts a comment, it will show up right here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#ECEEF2] dark:divide-[#1C2330]">
            {filteredNotifs.map((n) => (
              <div
                key={n.id}
                onClick={() => handleNotificationClick(n)}
                className={`p-4 sm:p-5 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                  n.isRead
                    ? 'hover:bg-[#F6F7F9] dark:hover:bg-[#161D2A]'
                    : 'bg-[#EEF2FE]/60 dark:bg-[#18223A]/40 hover:bg-[#E5ECFE]/70 dark:hover:bg-[#1D2944]/55'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <Avatar src={n.actorPhotoUrl} name={n.actorName} size="md" />
                  <div className="min-w-0 space-y-1.5">
                    <p className="text-sm text-[#3E4654] dark:text-[#C5CDDB] leading-snug">
                      <span className="font-semibold text-[#0D1117] dark:text-white inline-flex items-center gap-1 mr-1">
                        {n.actorName}
                        {n.actorVerified && <VerifiedBadge size="xs" />}
                      </span>
                      {renderMessageText(n)}
                    </p>
                    {n.preview && (
                      <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] line-clamp-2 bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#ECEEF2] dark:border-[#1C2330] rounded-xl px-3 py-2">
                        “{n.preview}”
                      </p>
                    )}
                    <div className="flex items-center gap-2 text-xs text-[#8B95A7] font-mono">
                      <span>{formatRelativeTime(n.createdAt)}</span>
                      {!n.isRead && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans font-semibold text-[#2554E8] dark:text-[#608BFF]">
                            Unread
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {renderBadgeIcon(n.type)}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void deleteNotification(n.id);
                    }}
                    className="p-2 rounded-xl text-[#8B95A7] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                    aria-label="Delete notification"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
