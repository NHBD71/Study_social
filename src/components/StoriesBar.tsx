import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Plus,
  X,
  ImagePlus,
  Type,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import { Avatar, VerifiedBadge } from './SharedUI';
import { getCloudinaryUrl, uploadImageToCloudinary, validateImageFile } from '../lib/cloudinary';
import { createStory, softDeleteStory } from '../lib/firestoreService';
import { getFriendlyErrorMessage } from '../lib/firebase';
import {
  formatRelativeTime,
  type StoryBgTheme,
  type StoryItem,
  type UserProfile,
} from '../types';

const STORY_THEMES: Record<StoryBgTheme, { label: string; className: string; swatch: string }> = {
  obsidian: {
    label: 'Obsidian',
    className: 'bg-gradient-to-br from-[#0D1117] via-[#172030] to-[#0B0F17]',
    swatch: '#0D1117',
  },
  cobalt: {
    label: 'Cobalt',
    className: 'bg-gradient-to-br from-[#1D3FA6] via-[#2554E8] to-[#11266B]',
    swatch: '#2554E8',
  },
  emerald: {
    label: 'Emerald',
    className: 'bg-gradient-to-br from-[#065F46] via-[#059669] to-[#064E3B]',
    swatch: '#059669',
  },
  amber: {
    label: 'Amber',
    className: 'bg-gradient-to-br from-[#92400E] via-[#D97706] to-[#78350F]',
    swatch: '#D97706',
  },
  rose: {
    label: 'Rose',
    className: 'bg-gradient-to-br from-[#9F1239] via-[#E11D48] to-[#881337]',
    swatch: '#E11D48',
  },
};

const STORY_DURATION_MS = 6000;

interface StoryGroup {
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorPhotoUrl: string;
  authorVerified: boolean;
  stories: StoryItem[];
}

export function StoriesBar({
  currentUser,
  stories,
  authorProfiles,
  isEmailVerified,
  isAdmin,
  onViewProfile,
  onNotify,
}: {
  currentUser: UserProfile;
  stories: StoryItem[];
  authorProfiles: Record<string, UserProfile>;
  isEmailVerified: boolean;
  isAdmin: boolean;
  onViewProfile: (uid: string) => void;
  onNotify: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}) {
  const [showComposer, setShowComposer] = useState(false);
  const [viewerState, setViewerState] = useState<{ groupIndex: number; storyIndex: number } | null>(null);
  const [viewedIds, setViewedIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('studyloop_viewed_stories');
      return saved ? new Set(JSON.parse(saved) as string[]) : new Set();
    } catch {
      return new Set();
    }
  });

  const markViewed = (storyId: string) => {
    setViewedIds((prev) => {
      if (prev.has(storyId)) return prev;
      const next = new Set(prev);
      next.add(storyId);
      try {
        localStorage.setItem('studyloop_viewed_stories', JSON.stringify(Array.from(next).slice(-200)));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  // Group active (non-expired) stories by author, with currentUser first if they have stories
  const groups = useMemo<StoryGroup[]>(() => {
    const now = Date.now();
    const active = stories.filter((s) => {
      if (s.isDeleted) return false;
      const exp = s.expiresAt?.toMillis?.();
      if (exp && exp < now) return false;
      return true;
    });

    const map = new Map<string, StoryGroup>();
    for (const s of active) {
      const liveProfile = s.authorId === currentUser.uid ? currentUser : authorProfiles[s.authorId];
      const existing = map.get(s.authorId);
      if (existing) {
        existing.stories.push(s);
      } else {
        map.set(s.authorId, {
          authorId: s.authorId,
          authorName: liveProfile?.fullName || s.authorName,
          authorUsername: liveProfile?.username || s.authorUsername,
          authorPhotoUrl: liveProfile?.photoUrl ?? s.authorPhotoUrl,
          authorVerified: liveProfile ? Boolean(liveProfile.isVerified) : Boolean(s.authorVerified),
          stories: [s],
        });
      }
    }

    // Sort stories within each group oldest -> newest for natural playback
    const list = Array.from(map.values()).map((g) => ({
      ...g,
      stories: [...g.stories].sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0)),
    }));

    // Order: current user's own stories first, then unviewed peers, then viewed peers
    list.sort((a, b) => {
      if (a.authorId === currentUser.uid) return -1;
      if (b.authorId === currentUser.uid) return 1;
      const aUnviewed = a.stories.some((st) => !viewedIds.has(st.id));
      const bUnviewed = b.stories.some((st) => !viewedIds.has(st.id));
      if (aUnviewed !== bUnviewed) return aUnviewed ? -1 : 1;
      const aLatest = a.stories[a.stories.length - 1]?.createdAt?.toMillis?.() || 0;
      const bLatest = b.stories[b.stories.length - 1]?.createdAt?.toMillis?.() || 0;
      return bLatest - aLatest;
    });

    return list;
  }, [stories, currentUser, authorProfiles, viewedIds]);

  const myGroupIndex = groups.findIndex((g) => g.authorId === currentUser.uid);
  const myGroup = myGroupIndex >= 0 ? groups[myGroupIndex] : null;
  const peerGroups = groups.filter((g) => g.authorId !== currentUser.uid);

  const openComposer = () => {
    if (!isEmailVerified) {
      onNotify('Please verify your email before posting a story.', 'error');
      return;
    }
    setShowComposer(true);
  };

  return (
    <>
      <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-3.5 sm:p-4">
        <div className="flex items-center justify-between mb-3 px-0.5">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-sm font-bold text-[#0D1117] dark:text-[#F0F3F8]">
              Stories
            </h2>
            <span className="text-[11px] font-mono text-[#8B95A7] tabular-nums">
              {groups.length > 0 ? `${groups.length} active · 24h` : '24h updates'}
            </span>
          </div>
          <button
            onClick={openComposer}
            className="text-xs font-semibold text-[#2554E8] dark:text-[#608BFF] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Add story
          </button>
        </div>

        <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1 -mx-1 px-1">
          {/* Current User Card: Create or View Own Story */}
          <div className="relative shrink-0 w-[98px] h-[142px] rounded-2xl overflow-hidden border border-[#E5E7EC] dark:border-[#242D3D] bg-[#F6F7F9] dark:bg-[#161C27] group">
            {myGroup ? (
              <>
                <button
                  onClick={() => setViewerState({ groupIndex: myGroupIndex, storyIndex: 0 })}
                  className="w-full h-full block text-left relative"
                >
                  <StoryCardPreview story={myGroup.stories[myGroup.stories.length - 1]} />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#090C12]/80 via-[#090C12]/15 to-transparent" />
                  <div className="absolute top-2.5 left-2.5">
                    <Avatar
                      src={currentUser.photoUrl}
                      name={currentUser.fullName}
                      size="sm"
                      className="ring-2 ring-[#2554E8] dark:ring-[#608BFF]"
                    />
                  </div>
                  <div className="absolute bottom-2.5 left-2.5 right-2.5">
                    <p className="text-[11px] font-semibold text-white truncate leading-tight">
                      Your story
                    </p>
                    <p className="text-[10px] font-mono text-white/70 tabular-nums">
                      {myGroup.stories.length} {myGroup.stories.length === 1 ? 'note' : 'notes'}
                    </p>
                  </div>
                </button>
                <button
                  onClick={openComposer}
                  className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white text-[#0D1117] hover:bg-slate-100 flex items-center justify-center shadow-sm transition-colors"
                  aria-label="Add another story"
                  title="Add another story"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <button
                onClick={openComposer}
                className="w-full h-full flex flex-col justify-between p-0 relative text-left"
              >
                <div className="h-[92px] w-full overflow-hidden bg-[#E5E7EC] dark:bg-[#1C2330] flex items-center justify-center">
                  {currentUser.photoUrl ? (
                    <img
                      src={getCloudinaryUrl(currentUser.photoUrl, 'thumb')}
                      alt={currentUser.fullName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                  ) : (
                    <span className="font-display text-2xl font-bold text-[#0D1117] dark:text-[#F0F3F8]">
                      {(currentUser.fullName || 'S').charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="absolute top-[76px] left-1/2 -translate-x-1/2 w-8 h-8 rounded-full bg-[#0D1117] dark:bg-white text-white dark:text-[#0D1117] border-[3px] border-white dark:border-[#111620] flex items-center justify-center">
                  <Plus className="w-4 h-4" />
                </div>
                <div className="flex-1 flex items-end justify-center pb-2.5 px-2 bg-white dark:bg-[#161C27]">
                  <span className="text-[11px] font-semibold text-[#0D1117] dark:text-[#F0F3F8] truncate">
                    Create story
                  </span>
                </div>
              </button>
            )}
          </div>

          {/* Peer Story Cards */}
          {peerGroups.map((group) => {
            const actualIndex = groups.findIndex((g) => g.authorId === group.authorId);
            const latest = group.stories[group.stories.length - 1];
            const hasUnviewed = group.stories.some((s) => !viewedIds.has(s.id));
            const firstName = (group.authorName || 'Student').split(' ')[0];

            return (
              <button
                key={group.authorId}
                onClick={() => setViewerState({ groupIndex: actualIndex, storyIndex: 0 })}
                className="relative shrink-0 w-[98px] h-[142px] rounded-2xl overflow-hidden text-left group border border-[#E5E7EC] dark:border-[#242D3D] bg-[#0D1117]"
              >
                <StoryCardPreview story={latest} />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090C12]/80 via-[#090C12]/10 to-[#090C12]/20" />
                <div className="absolute top-2.5 left-2.5">
                  <Avatar
                    src={group.authorPhotoUrl}
                    name={group.authorName}
                    size="sm"
                    className={
                      hasUnviewed
                        ? 'ring-2 ring-[#2554E8] dark:ring-[#608BFF]'
                        : 'ring-2 ring-white/50'
                    }
                  />
                </div>
                <div className="absolute bottom-2.5 left-2.5 right-2.5">
                  <p className="text-[11px] font-semibold text-white truncate leading-tight flex items-center gap-0.5">
                    <span className="truncate">{firstName}</span>
                  </p>
                  <p className="text-[10px] font-mono text-white/70 truncate">
                    {formatRelativeTime(latest.createdAt)}
                  </p>
                </div>
              </button>
            );
          })}

          {/* Subtle placeholder hint when feed has no peer stories yet */}
          {peerGroups.length === 0 && (
            <button
              onClick={openComposer}
              className="flex-1 min-w-[180px] h-[142px] rounded-2xl border border-dashed border-[#D5DAE3] dark:border-[#242D3D] bg-[#F6F7F9]/60 dark:bg-[#0D121B]/50 hover:border-[#2554E8]/50 dark:hover:border-[#608BFF]/50 flex flex-col items-center justify-center px-4 text-center gap-1.5 transition-colors"
            >
              <div className="w-8 h-8 rounded-xl bg-white dark:bg-[#19202D] border border-[#E5E7EC] dark:border-[#242D3D] flex items-center justify-center text-[#5B6472] dark:text-[#8B95A7]">
                <ImagePlus className="w-4 h-4" />
              </div>
              <span className="text-xs font-semibold text-[#0D1117] dark:text-[#F0F3F8]">
                Friends&rsquo; stories only
              </span>
              <span className="text-[11px] text-[#8B95A7] leading-snug max-w-[210px]">
                Connect with students to see their 24-hour stories, or share your own.
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Create Story Modal */}
      {showComposer && (
        <StoryComposerModal
          author={currentUser}
          onClose={() => setShowComposer(false)}
          onCreated={() => {
            setShowComposer(false);
            onNotify('Story published for 24 hours!', 'success');
          }}
        />
      )}

      {/* Fullscreen Story Viewer */}
      {viewerState && groups[viewerState.groupIndex] && (
        <StoryViewerModal
          groups={groups}
          groupIndex={viewerState.groupIndex}
          storyIndex={viewerState.storyIndex}
          currentUserId={currentUser.uid}
          isAdmin={isAdmin}
          onChange={(gIdx, sIdx) => setViewerState({ groupIndex: gIdx, storyIndex: sIdx })}
          onViewed={markViewed}
          onClose={() => setViewerState(null)}
          onViewProfile={(uid) => {
            setViewerState(null);
            onViewProfile(uid);
          }}
          onDeleted={() => onNotify('Story deleted.', 'success')}
        />
      )}
    </>
  );
}

function StoryCardPreview({ story }: { story: StoryItem }) {
  if (story.type === 'image' && story.imageUrl) {
    return (
      <img
        src={getCloudinaryUrl(story.imageUrl, 'thumb')}
        alt={story.caption || 'Story'}
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
      />
    );
  }
  const theme = STORY_THEMES[story.bgTheme] || STORY_THEMES.obsidian;
  return (
    <div className={`w-full h-full ${theme.className} p-2.5 flex items-center justify-center`}>
      <p className="text-[10px] font-medium text-white/95 text-center leading-snug line-clamp-4 break-words mt-3">
        {story.caption}
      </p>
    </div>
  );
}

function StoryComposerModal({
  author,
  onClose,
  onCreated,
}: {
  author: UserProfile;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [mode, setMode] = useState<'image' | 'text'>('image');
  const [bgTheme, setBgTheme] = useState<StoryBgTheme>('obsidian');
  const [caption, setCaption] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imagePublicId, setImagePublicId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFilePick = async (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      return;
    }
    setError('');
    setUploading(true);
    try {
      const res = await uploadImageToCloudinary(file, 'stories');
      setImageUrl(res.secureUrl);
      setImagePublicId(res.publicId);
    } catch (uploadErr) {
      setError(getFriendlyErrorMessage(uploadErr));
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'image' && !imageUrl) {
      setError('Please upload a photo or switch to Text Story.');
      return;
    }
    if (mode === 'text' && !caption.trim()) {
      setError('Write a short message for your story.');
      return;
    }

    setSubmitting(true);
    try {
      await createStory({
        author,
        type: mode,
        imageUrl: mode === 'image' ? imageUrl : '',
        imagePublicId: mode === 'image' ? imagePublicId : '',
        caption: caption.trim(),
        bgTheme,
      });
      onCreated();
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const theme = STORY_THEMES[bgTheme];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#090C12]/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#ECEEF2] dark:border-[#1C2330] pb-3.5">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">
              Create Story
            </h2>
            <p className="text-xs text-[#8B95A7]">Visible to all students for 24 hours</p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] transition-colors"
            aria-label="Close story composer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#F4F5F8] dark:bg-[#0D121B] border border-[#ECEEF2] dark:border-[#1C2330] rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('image');
              setError('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'image'
                ? 'bg-white dark:bg-[#19202D] text-[#0D1117] dark:text-white border border-[#E5E7EC] dark:border-[#2A3446]'
                : 'text-[#5B6472] dark:text-[#8B95A7] border border-transparent'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" /> Photo Story
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('text');
              setError('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'text'
                ? 'bg-white dark:bg-[#19202D] text-[#0D1117] dark:text-white border border-[#E5E7EC] dark:border-[#2A3446]'
                : 'text-[#5B6472] dark:text-[#8B95A7] border border-transparent'
            }`}
          >
            <Type className="w-3.5 h-3.5" /> Text Story
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'image' ? (
            <div className="space-y-3">
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFilePick(f);
                  if (fileRef.current) fileRef.current.value = '';
                }}
              />
              {imageUrl ? (
                <div className="relative rounded-2xl overflow-hidden border border-[#E5E7EC] dark:border-[#242D3D] aspect-[9/12] max-h-72 mx-auto bg-[#0D1117]">
                  <img
                    src={getCloudinaryUrl(imageUrl, 'feed')}
                    alt="Story preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {caption.trim() && (
                    <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-[#090C12]/85 via-[#090C12]/40 to-transparent">
                      <p className="text-sm text-white text-center font-medium leading-snug break-words">
                        {caption}
                      </p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="absolute top-3 right-3 px-3 py-1.5 rounded-xl bg-[#0D1117]/80 hover:bg-[#0D1117] text-white text-xs font-medium backdrop-blur-sm"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="w-full h-52 rounded-2xl border border-dashed border-[#CBD2DF] dark:border-[#2A3446] bg-[#F6F7F9] dark:bg-[#0D121B] hover:border-[#2554E8] dark:hover:border-[#608BFF] flex flex-col items-center justify-center gap-2 transition-colors"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-6 h-6 animate-spin text-[#2554E8] dark:text-[#608BFF]" />
                      <span className="text-xs font-medium text-[#5B6472] dark:text-[#8B95A7]">
                        Uploading photo...
                      </span>
                    </>
                  ) : (
                    <>
                      <div className="w-11 h-11 rounded-2xl bg-white dark:bg-[#19202D] border border-[#E5E7EC] dark:border-[#242D3D] flex items-center justify-center text-[#0D1117] dark:text-[#F0F3F8]">
                        <ImagePlus className="w-5 h-5" />
                      </div>
                      <span className="text-sm font-semibold text-[#0D1117] dark:text-[#F0F3F8]">
                        Upload a photo
                      </span>
                      <span className="text-xs text-[#8B95A7]">JPG, PNG, or WebP up to 5 MB</span>
                    </>
                  )}
                </button>
              )}

              <input
                type="text"
                maxLength={240}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a caption (optional)..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:border-[#2554E8] dark:focus:border-[#608BFF]"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div
                className={`w-full h-56 rounded-2xl ${theme.className} p-5 flex items-center justify-center transition-all`}
              >
                <textarea
                  rows={4}
                  maxLength={240}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Share a quick study tip, goal, or update..."
                  className="w-full bg-transparent text-white placeholder:text-white/55 text-center font-display text-lg font-bold resize-none focus:outline-none leading-snug"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#5B6472] dark:text-[#8B95A7]">Theme</span>
                <div className="flex items-center gap-2">
                  {(Object.keys(STORY_THEMES) as StoryBgTheme[]).map((key) => (
                    <button
                      type="button"
                      key={key}
                      onClick={() => setBgTheme(key)}
                      style={{ backgroundColor: STORY_THEMES[key].swatch }}
                      aria-label={STORY_THEMES[key].label}
                      className={`w-6 h-6 rounded-full transition-transform ${
                        bgTheme === key ? 'ring-2 ring-offset-2 ring-[#0D1117] dark:ring-white dark:ring-offset-[#111620] scale-110' : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ECEEF2] dark:border-[#1C2330]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploading}
              className="px-5 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] disabled:opacity-50 rounded-xl inline-flex items-center gap-1.5 transition-colors"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Share Story
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function StoryViewerModal({
  groups,
  groupIndex,
  storyIndex,
  currentUserId,
  isAdmin,
  onChange,
  onViewed,
  onClose,
  onViewProfile,
  onDeleted,
}: {
  groups: StoryGroup[];
  groupIndex: number;
  storyIndex: number;
  currentUserId: string;
  isAdmin: boolean;
  onChange: (gIdx: number, sIdx: number) => void;
  onViewed: (storyId: string) => void;
  onClose: () => void;
  onViewProfile: (uid: string) => void;
  onDeleted: () => void;
}) {
  const group = groups[groupIndex];
  const story = group?.stories[storyIndex];
  const [progress, setProgress] = useState(0);
  const [deleting, setDeleting] = useState(false);

  const goNext = () => {
    if (!group) return;
    if (storyIndex + 1 < group.stories.length) {
      onChange(groupIndex, storyIndex + 1);
    } else if (groupIndex + 1 < groups.length) {
      onChange(groupIndex + 1, 0);
    } else {
      onClose();
    }
  };

  const goPrev = () => {
    if (storyIndex > 0) {
      onChange(groupIndex, storyIndex - 1);
    } else if (groupIndex > 0) {
      const prevGroup = groups[groupIndex - 1];
      onChange(groupIndex - 1, Math.max(0, prevGroup.stories.length - 1));
    }
  };

  useEffect(() => {
    if (!story) return;
    onViewed(story.id);
    setProgress(0);
    const start = Date.now();
    const timer = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / STORY_DURATION_MS) * 100);
      setProgress(pct);
      if (pct >= 100) {
        window.clearInterval(timer);
        goNext();
      }
    }, 60);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupIndex, storyIndex, groups.length]);

  if (!group || !story) return null;

  const canDelete = story.authorId === currentUserId;
  const theme = STORY_THEMES[story.bgTheme] || STORY_THEMES.obsidian;

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await softDeleteStory(story.id);
      onDeleted();
      onClose();
    } catch {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#05070B]/92 backdrop-blur-md flex items-center justify-center p-0 sm:p-6"
      onClick={onClose}
    >
      {/* Desktop Prev Button */}
      {(groupIndex > 0 || storyIndex > 0) && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            goPrev();
          }}
          className="hidden sm:flex absolute left-6 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center transition-colors"
          aria-label="Previous story"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
      )}

      {/* Story Canvas */}
      <div
        className="relative w-full h-full sm:w-[400px] sm:h-[680px] sm:max-h-[90vh] sm:rounded-3xl overflow-hidden bg-[#0D1117] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Content Layer */}
        {story.type === 'image' && story.imageUrl ? (
          <img
            src={getCloudinaryUrl(story.imageUrl, 'feed')}
            alt={story.caption || 'Story'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className={`w-full h-full ${theme.className} flex items-center justify-center p-8`}>
            <p className="font-display text-2xl sm:text-3xl font-bold text-white text-center leading-snug break-words">
              {story.caption}
            </p>
          </div>
        )}

        {/* Top Progress & Author Overlay */}
        <div className="absolute inset-x-0 top-0 p-3.5 sm:p-4 bg-gradient-to-b from-[#05070B]/75 via-[#05070B]/30 to-transparent z-20 space-y-3">
          <div className="flex items-center gap-1">
            {group.stories.map((s, idx) => (
              <div key={s.id} className="flex-1 h-[2.5px] rounded-full bg-white/25 overflow-hidden">
                <div
                  className="h-full bg-white transition-all duration-75 ease-linear"
                  style={{
                    width: idx < storyIndex ? '100%' : idx === storyIndex ? `${progress}%` : '0%',
                  }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              onClick={() => onViewProfile(group.authorId)}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              <Avatar src={group.authorPhotoUrl} name={group.authorName} size="sm" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white flex items-center gap-1 truncate">
                  <span className="truncate">{group.authorName}</span>
                  {group.authorVerified && <VerifiedBadge size="xs" />}
                </div>
                <div className="text-[11px] font-mono text-white/70">
                  @{group.authorUsername} · {formatRelativeTime(story.createdAt)}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              {canDelete && (
                <button
                  onClick={() => void handleDelete()}
                  disabled={deleting}
                  className="w-8 h-8 rounded-full bg-black/30 hover:bg-red-600 text-white flex items-center justify-center transition-colors"
                  aria-label="Delete story"
                >
                  {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                </button>
              )}
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-black/30 hover:bg-black/55 text-white flex items-center justify-center transition-colors"
                aria-label="Close story viewer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Caption for Image Stories */}
        {story.type === 'image' && story.caption && (
          <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-[#05070B]/85 via-[#05070B]/40 to-transparent z-20 pointer-events-none">
            <p className="text-sm text-white text-center leading-relaxed break-words">
              {story.caption}
            </p>
          </div>
        )}

        {/* Invisible Tap Navigation Zones */}
        <button
          onClick={goPrev}
          className="absolute inset-y-20 left-0 w-1/3 z-10 focus:outline-none"
          aria-label="Previous"
        />
        <button
          onClick={goNext}
          className="absolute inset-y-20 right-0 w-2/3 z-10 focus:outline-none"
          aria-label="Next"
        />
      </div>

      {/* Desktop Next Button */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          goNext();
        }}
        className="hidden sm:flex absolute right-6 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center transition-colors"
        aria-label="Next story"
      >
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  );
}
