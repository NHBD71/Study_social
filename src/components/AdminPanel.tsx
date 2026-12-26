import { useState, useEffect } from 'react';
import { Shield, Check, X, AlertTriangle, Trash2, BadgeCheck, Ban, Loader2 } from 'lucide-react';
import { Avatar, VerifiedBadge } from './SharedUI';
import {
  fetchAdminStats,
  fetchAllUsersAdmin,
  fetchPostsPage,
  fetchReportsAdmin,
  fetchVerificationRequestsAdmin,
  resolveReportAdmin,
  reviewVerificationRequestAdmin,
  softDeletePost,
  updateUserAdmin,
} from '../lib/firestoreService';
import {
  formatRelativeTime,
  type PostItem,
  type ReportItem,
  type UserProfile,
  type VerificationRequestItem,
} from '../types';

export function AdminPanel({
  currentUser,
  onNotify,
  onPostDeleted,
  onUserVerifiedChanged,
}: {
  currentUser: UserProfile;
  onNotify: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
  onPostDeleted?: () => void;
  onUserVerifiedChanged?: (uid: string, isVerified: boolean) => void;
}) {
  const [tab, setTab] = useState<'reports' | 'posts' | 'verifications' | 'users'>('reports');
  const [stats, setStats] = useState({ totalUsers: 0, totalPosts: 0, openReports: 0, pendingVerifications: 0 });
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [adminPosts, setAdminPosts] = useState<PostItem[]>([]);
  const [verifs, setVerifs] = useState<VerificationRequestItem[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [s, r, p, v, u] = await Promise.all([
        fetchAdminStats(),
        fetchReportsAdmin(60),
        fetchPostsPage({ pageSize: 50 }),
        fetchVerificationRequestsAdmin(60),
        fetchAllUsersAdmin(100),
      ]);
      setStats(s);
      setReports(r);
      setAdminPosts(p.posts);
      setVerifs(v);
      setUsers(u);
    } catch {
      onNotify('Admin access denied by Firestore rules or failed to load queues.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleReportAction = async (
    report: ReportItem,
    action: 'warn' | 'delete' | 'suspend' | 'dismiss'
  ) => {
    try {
      await resolveReportAdmin({
        reportId: report.id,
        adminUid: currentUser.uid,
        status: action === 'dismiss' ? 'dismissed' : 'resolved',
        adminNote: `Action taken: ${action}`,
        warnOwnerUid: action === 'warn' ? report.targetOwnerId || undefined : undefined,
        suspendOwnerUid: action === 'suspend' ? report.targetOwnerId || undefined : undefined,
        deleteTarget:
          action === 'delete' && (report.targetType === 'post' || report.targetType === 'comment')
            ? { type: report.targetType, id: report.targetId }
            : undefined,
      });
      onNotify(`Report marked ${action === 'dismiss' ? 'dismissed' : 'resolved'}.`, 'success');
      await loadAll();
    } catch {
      onNotify('Failed to apply moderation action.', 'error');
    }
  };

  const handleVerifAction = async (req: VerificationRequestItem, decision: 'approved' | 'rejected') => {
    try {
      await reviewVerificationRequestAdmin({
        requestId: req.id,
        userId: req.userId,
        adminUid: currentUser.uid,
        decision,
        adminNote: decision === 'approved' ? 'Verified via Admin Panel.' : 'Insufficient verification details.',
      });
      onNotify(
        decision === 'approved' ? `Approved blue badge for @${req.username}.` : `Rejected request for @${req.username}.`,
        'success'
      );
      if (decision === 'approved') {
        onUserVerifiedChanged?.(req.userId, true);
      }
      await loadAll();
    } catch {
      onNotify('Could not review verification request.', 'error');
    }
  };

  const handleAdminDeletePost = async (post: PostItem) => {
    setDeletingPostId(post.id);
    try {
      await softDeletePost(post.id);
      setAdminPosts((prev) => prev.filter((p) => p.id !== post.id));
      setStats((prev) => ({ ...prev, totalPosts: Math.max(0, prev.totalPosts - 1) }));
      onNotify('Post deleted from Admin Panel.', 'success');
      onPostDeleted?.();
    } catch {
      onNotify('Could not delete post. Check admin permissions.', 'error');
    } finally {
      setDeletingPostId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F4F5F8] dark:bg-[#19202D] text-[#0D1117] dark:text-[#F0F3F8] flex items-center justify-center border border-[#E5E7EC] dark:border-[#242D3D]">
              <Shield className="w-4.5 h-4.5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">Admin Moderation Panel</h1>
              <p className="text-xs text-[#5B6472] dark:text-[#8B95A7]">
                Role-protected actions enforced by Cloud Firestore Security Rules.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#F4F5F8] dark:bg-[#0D121B] border border-[#ECEEF2] dark:border-[#1C2330] rounded-xl w-fit flex-wrap">
            {(['reports', 'posts', 'verifications', 'users'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  tab === t
                    ? 'bg-white dark:bg-[#19202D] text-[#0D1117] dark:text-white border border-[#E5E7EC] dark:border-[#2A3446]'
                    : 'text-[#5B6472] dark:text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white border border-transparent'
                }`}
              >
                {t === 'reports'
                  ? `Reports (${stats.openReports})`
                  : t === 'posts'
                  ? `Posts (${adminPosts.length})`
                  : t === 'verifications'
                  ? `Badges (${stats.pendingVerifications})`
                  : 'Users'}
              </button>
            ))}
          </div>
        </div>

        {/* Platform Stats Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-5 border-t border-[#ECEEF2] dark:border-[#1C2330]">
          <div>
            <div className="font-display text-2xl font-bold tabular-nums text-[#0D1117] dark:text-[#F0F3F8]">
              {stats.totalUsers}
            </div>
            <div className="text-xs text-[#8B95A7]">Total Students</div>
          </div>
          <div>
            <div className="font-display text-2xl font-bold tabular-nums text-[#0D1117] dark:text-[#F0F3F8]">
              {stats.totalPosts}
            </div>
            <div className="text-xs text-[#8B95A7]">Active Posts</div>
          </div>
          <div>
            <div className="font-display text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
              {stats.openReports}
            </div>
            <div className="text-xs text-[#8B95A7]">Open Reports</div>
          </div>
          <div>
            <div className="font-display text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
              {stats.pendingVerifications}
            </div>
            <div className="text-xs text-[#8B95A7]">Pending Badges</div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-12 flex items-center justify-center text-sm text-[#8B95A7] gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading moderation queues...
        </div>
      ) : tab === 'reports' ? (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-10 text-center text-sm text-[#8B95A7]">
              No reports in the queue.
            </div>
          ) : (
            reports.map((r) => (
              <div
                key={r.id}
                className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-medium text-[#0D1117] dark:text-[#E2E8F0] flex-wrap">
                    <span className="capitalize font-semibold">{r.targetType} report</span>
                    <span aria-hidden="true" className="text-[#8B95A7]">·</span>
                    <span className="text-red-600 dark:text-red-400">{r.reason}</span>
                    <span aria-hidden="true" className="text-[#8B95A7]">·</span>
                    <span className="text-[#5B6472] dark:text-[#8B95A7]">by {r.reporterName}</span>
                    <span aria-hidden="true" className="text-[#8B95A7]">·</span>
                    <span className="font-mono text-[#8B95A7]">{formatRelativeTime(r.createdAt)}</span>
                  </div>
                  <span
                    className={`font-semibold capitalize ${
                      r.status === 'open'
                        ? 'text-amber-700 dark:text-amber-400'
                        : r.status === 'resolved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[#8B95A7]'
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
                <p className="text-sm text-[#3E4654] dark:text-[#C5CDDB] bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#ECEEF2] dark:border-[#1C2330] rounded-xl p-3.5">
                  {r.targetPreview}
                  {r.details ? ` — ${r.details}` : ''}
                </p>
                {r.status === 'open' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => handleReportAction(r, 'warn')}
                      className="px-3 py-1.5 text-xs font-semibold border border-amber-300 dark:border-amber-800/80 text-amber-800 dark:text-amber-300 rounded-xl hover:bg-amber-50 dark:hover:bg-amber-950/30 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" /> Warn User
                    </button>
                    {(r.targetType === 'post' || r.targetType === 'comment') && (
                      <button
                        onClick={() => handleReportAction(r, 'delete')}
                        className="px-3 py-1.5 text-xs font-semibold border border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-300 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete Content
                      </button>
                    )}
                    <button
                      onClick={() => handleReportAction(r, 'suspend')}
                      className="px-3 py-1.5 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-red-600 dark:hover:bg-red-700 rounded-xl inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Ban className="w-3.5 h-3.5" /> Suspend User
                    </button>
                    <button
                      onClick={() => handleReportAction(r, 'dismiss')}
                      className="px-3 py-1.5 text-xs font-medium text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] rounded-xl transition-colors"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : tab === 'posts' ? (
        <div className="space-y-3">
          {adminPosts.length === 0 ? (
            <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-10 text-center text-sm text-[#8B95A7]">
              No active posts found.
            </div>
          ) : (
            adminPosts.map((p) => (
              <div
                key={p.id}
                className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#5B6472] dark:text-[#8B95A7] flex-wrap">
                    <span className="font-semibold text-[#0D1117] dark:text-[#F0F3F8]">{p.authorName}</span>
                    <span className="font-mono">@{p.authorUsername}</span>
                    <span aria-hidden="true">·</span>
                    <span>{p.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{formatRelativeTime(p.createdAt)}</span>
                  </div>
                  <h3 className="font-display text-base font-bold text-[#0D1117] dark:text-[#F0F3F8] leading-snug">
                    {p.title}
                  </h3>
                  <p className="text-sm text-[#5B6472] dark:text-[#9AA3B5] line-clamp-2 break-words">
                    {p.content}
                  </p>
                </div>
                <button
                  onClick={() => void handleAdminDeletePost(p)}
                  disabled={deletingPostId === p.id}
                  className="px-3.5 py-2 text-xs font-semibold border border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-300 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {deletingPostId === p.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  Delete Post
                </button>
              </div>
            ))
          )}
        </div>
      ) : tab === 'verifications' ? (
        <div className="space-y-3">
          {verifs.length === 0 ? (
            <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-10 text-center text-sm text-[#8B95A7]">
              No verification requests yet.
            </div>
          ) : (
            verifs.map((v) => (
              <div
                key={v.id}
                className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm">
                    <span className="font-display font-bold text-[#0D1117] dark:text-[#F0F3F8]">{v.fullName}</span>{' '}
                    <span className="font-mono text-xs text-[#8B95A7]">@{v.username}</span>
                    <span className="text-xs text-[#8B95A7]">
                      {' '}· {v.institute} · {v.batch}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-semibold capitalize ${
                      v.status === 'pending'
                        ? 'text-amber-700 dark:text-amber-400'
                        : v.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {v.status}
                  </span>
                </div>
                <p className="text-sm text-[#3E4654] dark:text-[#C5CDDB] bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#ECEEF2] dark:border-[#1C2330] rounded-xl p-3.5">
                  {v.note}
                </p>
                {v.status === 'pending' && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleVerifAction(v, 'approved')}
                      className="px-3.5 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] rounded-xl inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve Blue Badge
                    </button>
                    <button
                      onClick={() => handleVerifAction(v, 'rejected')}
                      className="px-3.5 py-2 text-xs font-medium border border-[#E5E7EC] dark:border-[#242D3D] text-[#5B6472] dark:text-[#9AA3B5] rounded-xl inline-flex items-center gap-1.5 hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] transition-colors"
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-[#ECEEF2] dark:border-[#1C2330] text-xs text-[#8B95A7] bg-[#F6F7F9]/60 dark:bg-[#0D121B]/50">
              <tr>
                <th className="py-3 px-4 font-semibold">Student</th>
                <th className="py-3 px-4 font-semibold">Role</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Warnings</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEEF2] dark:divide-[#1C2330]">
              {users.map((u) => (
                <tr key={u.uid} className="hover:bg-[#F6F7F9]/70 dark:hover:bg-[#161D2A] transition-colors">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <Avatar src={u.photoUrl} name={u.fullName} size="sm" />
                      <div>
                        <div className="font-semibold text-[#0D1117] dark:text-[#F0F3F8] flex items-center gap-1">
                          {u.fullName} {u.isVerified && <VerifiedBadge size="xs" />}
                        </div>
                        <div className="text-xs font-mono text-[#8B95A7]">@{u.username}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs capitalize text-[#5B6472] dark:text-[#9AA3B5]">{u.role}</td>
                  <td className="py-3 px-4 text-xs capitalize">
                    <span
                      className={
                        u.status === 'active'
                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                          : 'text-red-600 dark:text-red-400 font-semibold'
                      }
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#5B6472] dark:text-[#8B95A7]">
                    {u.warningCount}
                  </td>
                  <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                    <button
                      onClick={async () => {
                        const nextVerified = !u.isVerified;
                        await updateUserAdmin(u.uid, { isVerified: nextVerified });
                        onUserVerifiedChanged?.(u.uid, nextVerified);
                        onNotify(nextVerified ? 'Verified student!' : 'Removed blue badge.', 'success');
                        await loadAll();
                      }}
                      className="text-xs font-semibold text-[#2554E8] dark:text-[#608BFF] hover:underline inline-flex items-center gap-1"
                    >
                      <BadgeCheck className="w-3.5 h-3.5" /> {u.isVerified ? 'Unverify' : 'Verify'}
                    </button>
                    {u.uid !== currentUser.uid && (
                      <button
                        onClick={async () => {
                          const next = u.status === 'active' ? 'suspended' : 'active';
                          await updateUserAdmin(u.uid, { status: next });
                          onNotify(`Account set to ${next}.`, 'success');
                          await loadAll();
                        }}
                        className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline"
                      >
                        {u.status === 'active' ? 'Suspend' : 'Restore'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
