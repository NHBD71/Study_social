import { useState, useEffect, useRef } from 'react';
import {
  Camera,
  Check,
  Edit3,
  MessageCircle,
  UserPlus,
  UserCheck,
  UserMinus,
  Ban,
  Flag,
  BadgeCheck,
  Loader2,
  X,
  LogOut,
  Moon,
  Sun,
  Shield,
} from 'lucide-react';
import { Avatar, VerifiedBadge, RankLabel } from './SharedUI';
import { PostCard } from './PostCard';
import { getCloudinaryUrl, uploadImageToCloudinary } from '../lib/cloudinary';
import {
  createNotification,
  fetchMyVerificationRequests,
  fetchPostsPage,
  fetchUserProfile,
  removeConnection,
  respondToConnectionRequest,
  sendConnectionRequest,
  submitVerificationRequest,
  updateUserProfile,
} from '../lib/firestoreService';
import { APP_ASSETS } from '../config';
import { getFriendlyErrorMessage } from '../lib/firebase';
import {
  getRankInfo,
  SUBJECTS,
  type ConnectionItem,
  type PostItem,
  type UserProfile,
  type VerificationRequestItem,
} from '../types';

export function ProfileView({
  targetUid,
  currentUser,
  isAdmin,
  isEmailVerified,
  connections,
  blockedByMe,
  blockedMe,
  bookmarkedIds,
  onToggleBookmarkLocal,
  onRefreshSafety,
  onStartDM,
  onOpenLightbox,
  onViewProfile,
  onReport,
  onBlockUser,
  onUnblockUser,
  onNotify,
  onLogout,
  dark,
  onToggleTheme,
  onOpenAdmin,
}: {
  targetUid: string;
  currentUser: UserProfile;
  isAdmin: boolean;
  isEmailVerified: boolean;
  connections: ConnectionItem[];
  blockedByMe: Set<string>;
  blockedMe: Set<string>;
  bookmarkedIds: Set<string>;
  onToggleBookmarkLocal: (postId: string, saved: boolean) => void;
  onRefreshSafety: () => Promise<void>;
  onStartDM: (peerUid: string) => void;
  onOpenLightbox: (images: string[], idx: number) => void;
  onViewProfile: (uid: string) => void;
  onReport: (type: 'post' | 'comment' | 'user', id: string, ownerId: string, preview: string) => void;
  onBlockUser: (uid: string) => void;
  onUnblockUser: (uid: string) => void;
  onNotify: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
  onLogout?: () => void;
  dark?: boolean;
  onToggleTheme?: () => void;
  onOpenAdmin?: () => void;
}) {
  const isOwn = targetUid === currentUser.uid;
  const [profile, setProfile] = useState<UserProfile | null>(isOwn ? currentUser : null);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showVerifModal, setShowVerifModal] = useState(false);
  const [verifRequests, setVerifRequests] = useState<VerificationRequestItem[]>([]);

  // Edit fields
  const [fullName, setFullName] = useState('');
  const [bio, setBio] = useState('');
  const [institute, setInstitute] = useState('');
  const [batch, setBatch] = useState('');
  const [focusSubjects, setFocusSubjects] = useState<string[]>([]);

  // Verification form fields
  const [verifInstitute, setVerifInstitute] = useState('');
  const [verifBatch, setVerifBatch] = useState('');
  const [verifNote, setVerifNote] = useState('');
  const [submittingVerif, setSubmittingVerif] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [p, feed] = await Promise.all([
        isOwn ? Promise.resolve(currentUser) : fetchUserProfile(targetUid),
        fetchPostsPage({ authorId: targetUid, pageSize: 20 }),
      ]);
      setProfile(p);
      setPosts(feed.posts);
      if (isOwn && p) {
        setFullName(p.fullName);
        setBio(p.bio);
        setInstitute(p.institute);
        setBatch(p.batch);
        setFocusSubjects(p.focusSubjects || []);
        setVerifInstitute(p.institute);
        setVerifBatch(p.batch);
        const reqs = await fetchMyVerificationRequests(currentUser.uid);
        setVerifRequests(reqs);
      }
    } catch (err) {
      onNotify(getFriendlyErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetUid]);

  useEffect(() => {
    if (isOwn) {
      setProfile(currentUser);
    }
  }, [isOwn, currentUser]);

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center text-[#8B95A7] text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading profile...
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-10 text-center space-y-2">
        <h3 className="font-display text-base font-bold text-[#0D1117] dark:text-[#F0F3F8]">Profile not found</h3>
        <p className="text-sm text-[#5B6472] dark:text-[#8B95A7]">This account may have been removed.</p>
      </div>
    );
  }

  const isBlocked = blockedByMe.has(targetUid) || blockedMe.has(targetUid);
  const rank = getRankInfo(profile);
  const conn = connections.find((c) => c.users.includes(targetUid));
  const pendingVerif = verifRequests.find((r) => r.status === 'pending');

  const handleUploadImage = async (file: File, kind: 'avatar' | 'cover') => {
    const setBusy = kind === 'avatar' ? setUploadingAvatar : setUploadingCover;
    setBusy(true);
    try {
      const res = await uploadImageToCloudinary(file, kind === 'avatar' ? 'profiles' : 'covers');
      await updateUserProfile(
        currentUser.uid,
        kind === 'avatar'
          ? { photoUrl: res.secureUrl, photoPublicId: res.publicId }
          : { coverUrl: res.secureUrl, coverPublicId: res.publicId }
      );
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              ...(kind === 'avatar'
                ? { photoUrl: res.secureUrl, photoPublicId: res.publicId }
                : { coverUrl: res.secureUrl, coverPublicId: res.publicId }),
            }
          : prev
      );
      onNotify(kind === 'avatar' ? 'Profile photo updated.' : 'Cover photo updated.', 'success');
    } catch (err) {
      onNotify(getFriendlyErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateUserProfile(currentUser.uid, {
        fullName,
        bio,
        institute,
        batch,
        focusSubjects,
      });
      setProfile((prev) => (prev ? { ...prev, fullName, bio, institute, batch, focusSubjects } : prev));
      setEditing(false);
      onNotify('Profile updated.', 'success');
    } catch (err) {
      onNotify(getFriendlyErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConnectAction = async (action: 'send' | 'accept' | 'decline' | 'remove') => {
    if (!isEmailVerified) {
      onNotify('Verify your email to connect with students.', 'error');
      return;
    }
    try {
      if (action === 'send') {
        await sendConnectionRequest(currentUser.uid, targetUid);
        void createNotification({
          recipientId: targetUid,
          actor: currentUser,
          type: 'connection_request',
        });
        onNotify('Friend request sent.', 'success');
      } else if (action === 'accept' && conn) {
        await respondToConnectionRequest(conn.id, conn.requesterId, conn.recipientId, 'accepted');
        void createNotification({
          recipientId: conn.requesterId,
          actor: currentUser,
          type: 'connection_accepted',
        });
        onNotify('Connection accepted! Direct messaging is now unlocked.', 'success');
      } else if (action === 'decline' && conn) {
        await respondToConnectionRequest(conn.id, conn.requesterId, conn.recipientId, 'declined');
        onNotify('Request declined.');
      } else if (action === 'remove' && conn) {
        await removeConnection(conn.id, conn.status === 'accepted', conn.requesterId, conn.recipientId);
        onNotify('Connection removed.');
      }
      await onRefreshSafety();
    } catch (err) {
      onNotify(getFriendlyErrorMessage(err), 'error');
    }
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEmailVerified) {
      onNotify('Verify your email before requesting a Blue Badge.', 'error');
      return;
    }
    if (verifNote.trim().length < 10) {
      onNotify('Please provide a short note (at least 10 characters).', 'error');
      return;
    }
    setSubmittingVerif(true);
    try {
      await submitVerificationRequest({
        user: currentUser,
        institute: verifInstitute,
        batch: verifBatch,
        note: verifNote,
      });
      const reqs = await fetchMyVerificationRequests(currentUser.uid);
      setVerifRequests(reqs);
      setShowVerifModal(false);
      setVerifNote('');
      onNotify('Verification request submitted to the Admin queue.', 'success');
    } catch (err) {
      onNotify(getFriendlyErrorMessage(err), 'error');
    } finally {
      setSubmittingVerif(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Profile Card */}
      <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl overflow-hidden">
        {/* Cover */}
        <div className="relative h-44 sm:h-52 bg-[#E5E7EC] dark:bg-[#19202D]">
          <img
            src={getCloudinaryUrl(profile.coverUrl || APP_ASSETS.defaultCover, 'cover')}
            alt={`${profile.fullName} cover`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#090C12]/45 via-transparent to-transparent pointer-events-none" />
          {isOwn && (
            <>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadImage(f, 'cover');
                }}
              />
              <button
                onClick={() => coverInputRef.current?.click()}
                disabled={uploadingCover}
                className="absolute bottom-3.5 right-3.5 px-3 py-1.5 rounded-xl bg-[#0D1117]/75 hover:bg-[#0D1117]/90 backdrop-blur-sm text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {uploadingCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                Change cover
              </button>
            </>
          )}
        </div>

        {/* Profile Info */}
        <div className="px-5 sm:px-6 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 mb-4">
            <div className="relative w-fit">
              <Avatar
                src={profile.photoUrl}
                name={profile.fullName}
                size="xl"
                className="ring-4 ring-white dark:ring-[#111620]"
              />
              {isOwn && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadImage(f, 'avatar');
                    }}
                  />
                  <button
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={uploadingAvatar}
                    className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#0D1117] hover:bg-[#1E2634] dark:bg-white dark:hover:bg-slate-200 text-white dark:text-[#0D1117] border-2 border-white dark:border-[#111620] flex items-center justify-center transition-colors"
                    aria-label="Change profile photo"
                  >
                    {uploadingAvatar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isOwn ? (
                <>
                  <button
                    onClick={() => setEditing((v) => !v)}
                    className="px-3.5 py-2 text-xs font-semibold border border-[#E5E7EC] dark:border-[#242D3D] text-[#0D1117] dark:text-[#E2E8F0] hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit profile
                  </button>
                  {!profile.isVerified && !pendingVerif && (
                    <button
                      onClick={() => setShowVerifModal(true)}
                      className="px-3.5 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <BadgeCheck className="w-3.5 h-3.5" /> Request verification
                    </button>
                  )}
                  {pendingVerif && (
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                      Verification pending review
                    </span>
                  )}
                  {onLogout && (
                    <button
                      onClick={onLogout}
                      className="px-3.5 py-2 text-xs font-semibold text-red-600 dark:text-red-400 border border-red-200/80 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Log Out
                    </button>
                  )}
                </>
              ) : (
                <>
                  {!isBlocked && (
                    <>
                      {!conn && (
                        <button
                          onClick={() => handleConnectAction('send')}
                          className="px-4 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <UserPlus className="w-3.5 h-3.5" /> Connect
                        </button>
                      )}
                      {conn?.status === 'pending' && conn.requesterId === currentUser.uid && (
                        <button
                          onClick={() => handleConnectAction('remove')}
                          className="px-3.5 py-2 text-xs font-medium border border-[#E5E7EC] dark:border-[#242D3D] text-[#5B6472] dark:text-[#9AA3B5] rounded-xl hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] whitespace-nowrap"
                        >
                          Requested · Cancel
                        </button>
                      )}
                      {conn?.status === 'pending' && conn.recipientId === currentUser.uid && (
                        <>
                          <button
                            onClick={() => handleConnectAction('accept')}
                            className="px-4 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" /> Accept
                          </button>
                          <button
                            onClick={() => handleConnectAction('decline')}
                            className="px-3.5 py-2 text-xs font-medium border border-[#E5E7EC] dark:border-[#242D3D] text-[#5B6472] dark:text-[#9AA3B5] rounded-xl hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] whitespace-nowrap"
                          >
                            Decline
                          </button>
                        </>
                      )}
                      {conn?.status === 'accepted' && (
                        <>
                          <button
                            onClick={() => onStartDM(targetUid)}
                            className="px-4 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5" /> Message
                          </button>
                          <button
                            onClick={() => handleConnectAction('remove')}
                            className="px-3.5 py-2 text-xs font-medium border border-[#E5E7EC] dark:border-[#242D3D] text-[#5B6472] dark:text-[#9AA3B5] rounded-xl inline-flex items-center gap-1.5 hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] whitespace-nowrap"
                          >
                            <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Connected
                          </button>
                        </>
                      )}
                      {conn?.status === 'declined' && conn.requesterId === currentUser.uid && (
                        <button
                          onClick={() => handleConnectAction('send')}
                          className="px-3.5 py-2 text-xs font-semibold border border-[#E5E7EC] dark:border-[#242D3D] text-[#0D1117] dark:text-[#E2E8F0] hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] rounded-xl whitespace-nowrap"
                        >
                          Send request again
                        </button>
                      )}
                    </>
                  )}

                  {blockedByMe.has(targetUid) ? (
                    <button
                      onClick={() => onUnblockUser(targetUid)}
                      className="px-3 py-2 text-xs font-medium border border-[#E5E7EC] dark:border-[#242D3D] text-[#5B6472] dark:text-[#9AA3B5] rounded-xl inline-flex items-center gap-1.5 hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] whitespace-nowrap"
                    >
                      <UserMinus className="w-3.5 h-3.5" /> Unblock
                    </button>
                  ) : (
                    <button
                      onClick={() => onBlockUser(targetUid)}
                      className="px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Ban className="w-3.5 h-3.5" /> Block
                    </button>
                  )}

                  <button
                    onClick={() => onReport('user', profile.uid, profile.uid, `${profile.fullName} (@${profile.username})`)}
                    className="p-2 text-[#8B95A7] hover:text-red-600 hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] rounded-xl transition-colors"
                    aria-label="Report user"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">
                {profile.fullName}
              </h1>
              {profile.isVerified && <VerifiedBadge size="md" />}
              <RankLabel label={rank.label} />
              {profile.status !== 'active' && (
                <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                  · {profile.status}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap text-sm text-[#5B6472] dark:text-[#8B95A7]">
              <span className="font-mono text-[13px]">@{profile.username}</span>
              {profile.institute && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{profile.institute}</span>
                </>
              )}
              {profile.batch && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{profile.batch}</span>
                </>
              )}
            </div>

            {profile.bio && (
              <p className="text-sm text-[#3E4654] dark:text-[#C5CDDB] leading-[1.65] max-w-2xl pt-1">
                {profile.bio}
              </p>
            )}

            {profile.focusSubjects && profile.focusSubjects.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap text-xs text-[#5B6472] dark:text-[#8B95A7] pt-1">
                <span className="font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Focus:</span>
                <span>{profile.focusSubjects.join(' · ')}</span>
              </div>
            )}
          </div>

          {/* Metrics Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5 mt-5 border-t border-[#ECEEF2] dark:border-[#1C2330]">
            <div>
              <div className="font-display text-xl font-bold tabular-nums text-[#0D1117] dark:text-[#F0F3F8]">
                {profile.connectionsCount}
              </div>
              <div className="text-xs text-[#8B95A7]">Connections</div>
            </div>
            <div>
              <div className="font-display text-xl font-bold tabular-nums text-[#0D1117] dark:text-[#F0F3F8]">
                {profile.postsCount}
              </div>
              <div className="text-xs text-[#8B95A7]">Problems Asked</div>
            </div>
            <div>
              <div className="font-display text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {profile.acceptedAnswersCount}
              </div>
              <div className="text-xs text-[#8B95A7]">Accepted Solutions</div>
            </div>
            <div>
              <div className="font-display text-xl font-bold tabular-nums text-[#0D1117] dark:text-[#F0F3F8]">
                {profile.streakDays}d
              </div>
              <div className="text-xs text-[#8B95A7]">Study Streak</div>
            </div>
          </div>

          {/* Mobile & Quick Account Controls */}
          {isOwn && (
            <div className="flex flex-wrap items-center gap-2 pt-4 mt-4 border-t border-[#ECEEF2] dark:border-[#1C2330] lg:hidden">
              {onToggleTheme && (
                <button
                  onClick={onToggleTheme}
                  className="px-3.5 py-2 text-xs font-medium border border-[#E5E7EC] dark:border-[#242D3D] text-[#0D1117] dark:text-[#E2E8F0] rounded-xl inline-flex items-center gap-1.5 hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] whitespace-nowrap"
                >
                  {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  {dark ? 'Light Mode' : 'Dark Mode'}
                </button>
              )}
              {isAdmin && onOpenAdmin && (
                <button
                  onClick={onOpenAdmin}
                  className="px-3.5 py-2 text-xs font-semibold border border-[#C7D7FE] dark:border-[#273A66] text-[#2554E8] dark:text-[#608BFF] rounded-xl inline-flex items-center gap-1.5 hover:bg-[#EEF2FE] dark:hover:bg-[#18223A]/60 whitespace-nowrap"
                >
                  <Shield className="w-3.5 h-3.5" /> Admin Panel
                </button>
              )}
            </div>
          )}

          {/* Inline Edit Profile Form */}
          {editing && isOwn && (
            <form onSubmit={handleSaveProfile} className="mt-6 pt-5 border-t border-[#ECEEF2] dark:border-[#1C2330] space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Full Name</label>
                  <input
                    required
                    maxLength={80}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] focus:outline-none focus:border-[#2554E8] dark:focus:border-[#608BFF] focus:ring-2 focus:ring-[#2554E8]/15"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Institute</label>
                  <input
                    maxLength={100}
                    value={institute}
                    onChange={(e) => setInstitute(e.target.value)}
                    placeholder="e.g. Dhaka College / BUET"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:border-[#2554E8] dark:focus:border-[#608BFF] focus:ring-2 focus:ring-[#2554E8]/15"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Batch / Level</label>
                  <input
                    maxLength={40}
                    value={batch}
                    onChange={(e) => setBatch(e.target.value)}
                    placeholder="e.g. HSC 2026 / CSE '27"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:border-[#2554E8] dark:focus:border-[#608BFF] focus:ring-2 focus:ring-[#2554E8]/15"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Bio</label>
                  <input
                    maxLength={300}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="What are you currently preparing for?"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:border-[#2554E8] dark:focus:border-[#608BFF] focus:ring-2 focus:ring-[#2554E8]/15"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Focus Subjects</label>
                <div className="flex flex-wrap gap-1.5">
                  {SUBJECTS.map((subj) => {
                    const active = focusSubjects.includes(subj);
                    return (
                      <button
                        type="button"
                        key={subj}
                        onClick={() =>
                          setFocusSubjects((prev) =>
                            active ? prev.filter((s) => s !== subj) : [...prev, subj].slice(0, 8)
                          )
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-xl border transition-colors ${
                          active
                            ? 'bg-[#0D1117] dark:bg-white text-white dark:text-[#0D1117] border-[#0D1117] dark:border-white'
                            : 'border-[#E5E7EC] dark:border-[#242D3D] text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F6F7F9] dark:hover:bg-[#19202D]'
                        }`}
                      >
                        {subj}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 text-xs font-medium text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] disabled:opacity-50 rounded-xl transition-colors"
                >
                  {saving ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* User's Posts */}
      <div className="space-y-4">
        <h2 className="font-display text-lg font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">
          {isOwn ? 'Your Posted Problems' : `Problems by ${profile.fullName}`}
        </h2>
        {isBlocked && !isOwn ? (
          <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-10 text-center text-sm text-[#5B6472] dark:text-[#8B95A7]">
            Posts and direct messaging are hidden while a block is active between these accounts.
          </div>
        ) : posts.length === 0 ? (
          <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-10 text-center text-sm text-[#5B6472] dark:text-[#8B95A7]">
            No problems posted yet.
          </div>
        ) : (
          posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentUser={currentUser}
              authorProfiles={{ [profile.uid]: profile }}
              isAdmin={isAdmin}
              isEmailVerified={isEmailVerified}
              isBookmarked={bookmarkedIds.has(post.id)}
              onToggleBookmarkLocal={onToggleBookmarkLocal}
              onOpenLightbox={onOpenLightbox}
              onViewProfile={onViewProfile}
              onReport={onReport}
              onBlockUser={onBlockUser}
              onPostChanged={() => void loadData()}
              onNotify={onNotify}
            />
          ))
        )}
      </div>

      {/* Verification Request Modal */}
      {showVerifModal && (
        <div
          className="fixed inset-0 z-50 bg-[#090C12]/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowVerifModal(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8] flex items-center gap-1.5">
                  <BadgeCheck className="w-4.5 h-4.5 text-[#2554E8] dark:text-[#608BFF]" /> Request Blue Verification
                </h3>
                <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] mt-1">
                  Reviewed directly by StudyLoop admins. Never self-assigned.
                </p>
              </div>
              <button
                onClick={() => setShowVerifModal(false)}
                className="p-1.5 rounded-xl text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitVerification} className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Institute Name</label>
                <input
                  required
                  value={verifInstitute}
                  onChange={(e) => setVerifInstitute(e.target.value)}
                  placeholder="Your school, college, or university"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:border-[#2554E8] dark:focus:border-[#608BFF] focus:ring-2 focus:ring-[#2554E8]/15"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Batch / Department</label>
                <input
                  required
                  value={verifBatch}
                  onChange={(e) => setVerifBatch(e.target.value)}
                  placeholder="e.g. HSC 2026, Science"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:border-[#2554E8] dark:focus:border-[#608BFF] focus:ring-2 focus:ring-[#2554E8]/15"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Proof Note / Reason</label>
                <textarea
                  required
                  rows={3}
                  minLength={10}
                  maxLength={600}
                  value={verifNote}
                  onChange={(e) => setVerifNote(e.target.value)}
                  placeholder="Share your student role, institutional email hint, or Olympiad/club contribution..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] resize-none focus:outline-none focus:border-[#2554E8] dark:focus:border-[#608BFF] focus:ring-2 focus:ring-[#2554E8]/15"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowVerifModal(false)}
                  className="px-4 py-2 text-xs font-medium text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingVerif}
                  className="px-4 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] disabled:opacity-50 rounded-xl transition-colors"
                >
                  {submittingVerif ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
