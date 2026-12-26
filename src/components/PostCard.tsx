import { useState, useEffect } from 'react';
import {
  ArrowBigUp,
  Bookmark,
  CheckCircle2,
  MessageSquare,
  Share2,
  MoreHorizontal,
  Flag,
  Trash2,
  Ban,
  Send,
  CornerDownRight,
  Loader2,
} from 'lucide-react';
import { Avatar, VerifiedBadge, RankLabel } from './SharedUI';
import { getCloudinaryUrl } from '../lib/cloudinary';
import {
  createComment,
  createNotification,
  fetchCommentsForPost,
  fetchUserReaction,
  markAcceptedSolution,
  softDeleteComment,
  softDeletePost,
  toggleBookmark,
  togglePostReaction,
} from '../lib/firestoreService';
import { recordEngagement } from '../lib/feedAlgorithm';
import { formatRelativeTime, type CommentItem, type PostItem, type UserProfile } from '../types';

export function PostCard({
  post,
  currentUser,
  authorProfiles,
  isAdmin,
  isEmailVerified,
  isBookmarked,
  onToggleBookmarkLocal,
  onOpenLightbox,
  onViewProfile,
  onReport,
  onBlockUser,
  onPostChanged,
  onNotify,
  initialExpanded = false,
}: {
  post: PostItem;
  currentUser: UserProfile;
  authorProfiles?: Record<string, UserProfile>;
  isAdmin: boolean;
  isEmailVerified: boolean;
  isBookmarked: boolean;
  onToggleBookmarkLocal: (postId: string, saved: boolean) => void;
  onOpenLightbox: (images: string[], idx: number) => void;
  onViewProfile: (uid: string) => void;
  onReport: (type: 'post' | 'comment' | 'user', id: string, ownerId: string, preview: string) => void;
  onBlockUser: (uid: string) => void;
  onPostChanged: () => void;
  onNotify: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
  initialExpanded?: boolean;
}) {
  const [reacted, setReacted] = useState(false);
  const [reactionsCount, setReactionsCount] = useState(post.reactionsCount);
  const [commentsCount, setCommentsCount] = useState(post.commentsCount);
  const [status, setStatus] = useState(post.status);
  const [acceptedCommentId, setAcceptedCommentId] = useState(post.acceptedCommentId);
  const [showMenu, setShowMenu] = useState(false);
  const [showComments, setShowComments] = useState(initialExpanded);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyParentId, setReplyParentId] = useState<string>('');
  const [replyParentName, setReplyParentName] = useState<string>('');
  const [submittingComment, setSubmittingComment] = useState(false);

  const isAuthor = currentUser.uid === post.authorId;
  const liveAuthor = isAuthor ? currentUser : authorProfiles?.[post.authorId];
  const displayAuthorPhoto = liveAuthor ? liveAuthor.photoUrl : post.authorPhotoUrl;
  const displayAuthorName = liveAuthor?.fullName || post.authorName;
  const displayAuthorVerified = liveAuthor ? Boolean(liveAuthor.isVerified) : post.authorVerified;

  useEffect(() => {
    setReactionsCount(post.reactionsCount);
    setCommentsCount(post.commentsCount);
    setStatus(post.status);
    setAcceptedCommentId(post.acceptedCommentId);
  }, [post.reactionsCount, post.commentsCount, post.status, post.acceptedCommentId]);

  useEffect(() => {
    let active = true;
    void fetchUserReaction(post.id, currentUser.uid).then((has) => {
      if (active) setReacted(has);
    });
    return () => {
      active = false;
    };
  }, [post.id, currentUser.uid]);

  useEffect(() => {
    if (!showComments) return;
    let active = true;
    setLoadingComments(true);
    void fetchCommentsForPost(post.id)
      .then((list) => {
        if (active) setComments(list);
      })
      .finally(() => {
        if (active) setLoadingComments(false);
      });
    return () => {
      active = false;
    };
  }, [showComments, post.id]);

  const handleReact = async () => {
    if (!isEmailVerified) {
      onNotify('Verify your email to react to problems.', 'error');
      return;
    }
    const prevReacted = reacted;
    const prevCount = reactionsCount;
    setReacted(!prevReacted);
    setReactionsCount(prevReacted ? Math.max(0, prevCount - 1) : prevCount + 1);
    try {
      const added = await togglePostReaction(post.id, post.authorId, currentUser.uid);
      recordEngagement(currentUser.uid, post, added ? 'like' : 'unlike');
      if (added) {
        void createNotification({
          recipientId: post.authorId,
          actor: currentUser,
          type: 'post_like',
          postId: post.id,
          postTitle: post.title,
        });
      }
    } catch {
      setReacted(prevReacted);
      setReactionsCount(prevCount);
      onNotify('Could not update reaction. Please try again.', 'error');
    }
  };

  const handleBookmark = async () => {
    const next = !isBookmarked;
    onToggleBookmarkLocal(post.id, next);
    try {
      await toggleBookmark(post.id, currentUser.uid);
      if (next) recordEngagement(currentUser.uid, post, 'bookmark');
      onNotify(next ? 'Saved to bookmarks.' : 'Removed from bookmarks.');
    } catch {
      onToggleBookmarkLocal(post.id, !next);
      onNotify('Could not update bookmark.', 'error');
    }
  };

  const handleShare = async () => {
    const url = `${window.location.origin}${window.location.pathname}?post=${encodeURIComponent(post.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      onNotify('Post link copied to clipboard.', 'success');
    } catch {
      onNotify('Link ready: ' + url);
    }
  };

  const handleDeletePost = async () => {
    setShowMenu(false);
    if (!isAuthor) {
      onNotify('Only the author can delete this post from the feed. Use the Admin Panel to moderate.', 'error');
      return;
    }
    try {
      await softDeletePost(post.id);
      onNotify('Post removed.', 'success');
      onPostChanged();
    } catch {
      onNotify('Could not delete post.', 'error');
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEmailVerified) {
      onNotify('Verify your email before posting answers.', 'error');
      return;
    }
    if (!replyText.trim()) return;
    setSubmittingComment(true);
    try {
      const created = await createComment({
        postId: post.id,
        parentId: replyParentId || '',
        author: currentUser,
        content: replyText,
      });
      void createNotification({
        recipientId: post.authorId,
        actor: currentUser,
        type: 'post_comment',
        postId: post.id,
        postTitle: post.title,
        preview: replyText.trim().slice(0, 140),
      });
      recordEngagement(currentUser.uid, post, 'comment');
      setComments((prev) => [...prev, created]);
      setCommentsCount((c) => c + 1);
      setReplyText('');
      setReplyParentId('');
      setReplyParentName('');
      onNotify('Answer posted.', 'success');
    } catch {
      onNotify('Could not post comment. Check if the author blocked interactions.', 'error');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleAccept = async (comment: CommentItem) => {
    const prevAccepted = comments.find((c) => c.id === acceptedCommentId);
    try {
      await markAcceptedSolution({
        postId: post.id,
        commentId: comment.id,
        commentAuthorId: comment.authorId,
        previousAcceptedCommentId: acceptedCommentId || undefined,
        previousAcceptedAuthorId: prevAccepted?.authorId,
      });
      const unaccepting = acceptedCommentId === comment.id;
      if (!unaccepting) {
        void createNotification({
          recipientId: comment.authorId,
          actor: currentUser,
          type: 'solution_accepted',
          postId: post.id,
          postTitle: post.title,
          preview: comment.content.slice(0, 140),
        });
      }
      setAcceptedCommentId(unaccepting ? '' : comment.id);
      setStatus(unaccepting ? 'Open' : 'Solved');
      setComments((prev) =>
        prev
          .map((c) => ({
            ...c,
            isAccepted: unaccepting ? false : c.id === comment.id,
          }))
          .sort((a, b) => (a.isAccepted === b.isAccepted ? 0 : a.isAccepted ? -1 : 1))
      );
      onNotify(unaccepting ? 'Solution unmarked.' : 'Marked as Accepted Solution!', 'success');
    } catch {
      onNotify('Could not update accepted solution.', 'error');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    const target = comments.find((c) => c.id === commentId);
    if (!target || target.authorId !== currentUser.uid) {
      onNotify('Only the comment author can delete this comment.', 'error');
      return;
    }
    try {
      await softDeleteComment(commentId, post.id);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setCommentsCount((c) => Math.max(0, c - 1));
      onNotify('Comment deleted.');
    } catch {
      onNotify('Could not delete comment.', 'error');
    }
  };

  const rootComments = comments.filter((c) => !c.parentId);
  const repliesByParent = comments.reduce<Record<string, CommentItem[]>>((acc, c) => {
    if (c.parentId) {
      acc[c.parentId] = acc[c.parentId] || [];
      acc[c.parentId].push(c);
    }
    return acc;
  }, {});

  return (
    <article className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-5 sm:p-6 space-y-4 hover:border-[#D2D6DF] dark:hover:border-[#2C3546] transition-colors">
      {/* Header Row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => onViewProfile(post.authorId)}
            className="shrink-0 rounded-full"
          >
            <Avatar src={displayAuthorPhoto} name={displayAuthorName} size="md" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                onClick={() => onViewProfile(post.authorId)}
                className="text-sm font-semibold text-[#0D1117] dark:text-[#F0F3F8] hover:text-[#2554E8] dark:hover:text-[#608BFF] transition-colors truncate"
              >
                {displayAuthorName}
              </button>
              {displayAuthorVerified && <VerifiedBadge size="xs" />}
              <RankLabel label={post.authorRank} />
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#5B6472] dark:text-[#8B95A7] flex-wrap">
              <span className="font-mono">@{post.authorUsername}</span>
              <span aria-hidden="true">·</span>
              <span>{formatRelativeTime(post.createdAt)}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#363E4B] dark:text-[#C9D1DF] font-medium">{post.subject}</span>
              <span aria-hidden="true">·</span>
              <span>{post.level}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-xs font-semibold flex items-center gap-1 whitespace-nowrap ${
              status === 'Solved'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {status === 'Solved' && <CheckCircle2 className="w-3.5 h-3.5" />}
            {status}
          </span>

          <div className="relative">
            <button
              onClick={() => setShowMenu((v) => !v)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Post options"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {showMenu && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setShowMenu(false)} />
                <div className="absolute right-0 mt-1 w-44 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg py-1 text-sm">
                  {!isAuthor && (
                    <>
                      <button
                        onClick={() => {
                          setShowMenu(false);
                          onReport('post', post.id, post.authorId, post.title);
                        }}
                        className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
                      >
                        <Flag className="w-3.5 h-3.5" /> Report post
                      </button>
                      <button
                        onClick={() => {
                          setShowMenu(false);
                          onBlockUser(post.authorId);
                        }}
                        className="w-full px-3 py-2 text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2"
                      >
                        <Ban className="w-3.5 h-3.5" /> Block @{post.authorUsername}
                      </button>
                    </>
                  )}
                  {isAuthor && (
                    <button
                      onClick={handleDeletePost}
                      className="w-full px-3 py-2 text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete post
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="space-y-2">
        <h3 className="font-display text-[17px] sm:text-[19px] font-bold tracking-[-0.015em] text-[#0D1117] dark:text-[#F0F3F8] leading-snug">
          {post.title}
        </h3>
        <p className="text-sm sm:text-[15px] text-[#363E4B] dark:text-[#C5CDD9] leading-[1.65] whitespace-pre-wrap break-words">
          {post.content}
        </p>
      </div>

      {/* Images Grid */}
      {post.images && post.images.length > 0 && (
        <div
          className={`grid gap-2 ${
            post.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
          }`}
        >
          {post.images.map((url, idx) => (
            <button
              key={url + idx}
              type="button"
              onClick={() => onOpenLightbox(post.images, idx)}
              className="group relative overflow-hidden rounded-xl border border-[#E5E7EC] dark:border-[#1F2633] bg-[#F4F5F8] dark:bg-[#171D29]"
            >
              <img
                src={getCloudinaryUrl(url, 'feed')}
                alt={`${post.title} attachment ${idx + 1}`}
                referrerPolicy="no-referrer"
                className={`w-full object-cover transition-transform duration-200 group-hover:scale-[1.015] ${
                  post.images.length === 1 ? 'max-h-[440px]' : 'aspect-[4/3]'
                }`}
              />
            </button>
          ))}
        </div>
      )}

      {/* Action Bar */}
      <div className="flex items-center justify-between pt-3.5 border-t border-[#ECEEF2] dark:border-[#1C2330]">
        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            onClick={handleReact}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
              reacted
                ? 'bg-[#EEF2FE] dark:bg-[#1A2540] text-[#2554E8] dark:text-[#608BFF]'
                : 'text-[#5B6472] dark:text-[#8B95A7] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] hover:text-[#0D1117] dark:hover:text-white'
            }`}
          >
            <ArrowBigUp className={`w-4 h-4 ${reacted ? 'fill-current' : ''}`} />
            <span className="tabular-nums font-mono">{reactionsCount}</span>
            <span className="hidden sm:inline font-sans">Helpful</span>
          </button>

          <button
            onClick={() => setShowComments((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              showComments
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span className="tabular-nums">{commentsCount}</span>
            <span className="hidden sm:inline">Answers</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={handleBookmark}
            className={`p-2 rounded-lg transition-colors ${
              isBookmarked
                ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark post'}
          >
            <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
          </button>
          <button
            onClick={handleShare}
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Share post link"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Threaded Comments Section */}
      {showComments && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
          {loadingComments ? (
            <div className="flex items-center justify-center py-6 text-slate-500 text-xs gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading answers...
            </div>
          ) : rootComments.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
              No answers yet. Share your solution or a hint below.
            </p>
          ) : (
            <div className="space-y-4">
              {rootComments.map((comment) => (
                <div key={comment.id} className="space-y-2.5">
                  <CommentRow
                    comment={comment}
                    isPostAuthor={isAuthor}
                    currentUser={currentUser}
                    authorProfiles={authorProfiles}
                    isAdmin={isAdmin}
                    onAccept={() => handleAccept(comment)}
                    onReply={() => {
                      const liveName =
                        comment.authorId === currentUser.uid
                          ? currentUser.fullName
                          : authorProfiles?.[comment.authorId]?.fullName || comment.authorName;
                      setReplyParentId(comment.id);
                      setReplyParentName(liveName);
                    }}
                    onDelete={() => handleDeleteComment(comment.id)}
                    onReport={() => onReport('comment', comment.id, comment.authorId, comment.content)}
                    onViewProfile={onViewProfile}
                  />
                  {(repliesByParent[comment.id] || []).length > 0 && (
                    <div className="ml-8 pl-4 border-l border-slate-200 dark:border-slate-700 space-y-2.5">
                      {repliesByParent[comment.id].map((reply) => (
                        <CommentRow
                          key={reply.id}
                          comment={reply}
                          isPostAuthor={isAuthor}
                          currentUser={currentUser}
                          authorProfiles={authorProfiles}
                          isAdmin={isAdmin}
                          isNested
                          onAccept={() => handleAccept(reply)}
                          onReply={() => {
                            const liveName =
                              reply.authorId === currentUser.uid
                                ? currentUser.fullName
                                : authorProfiles?.[reply.authorId]?.fullName || reply.authorName;
                            setReplyParentId(comment.id);
                            setReplyParentName(liveName);
                          }}
                          onDelete={() => handleDeleteComment(reply.id)}
                          onReport={() => onReport('comment', reply.id, reply.authorId, reply.content)}
                          onViewProfile={onViewProfile}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Comment Composer */}
          <form onSubmit={handleSubmitComment} className="space-y-2 pt-2">
            {replyParentName && (
              <div className="flex items-center justify-between text-xs text-blue-600 dark:text-blue-400">
                <span className="flex items-center gap-1">
                  <CornerDownRight className="w-3 h-3" /> Replying to {replyParentName}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setReplyParentId('');
                    setReplyParentName('');
                  }}
                  className="hover:underline"
                >
                  Cancel
                </button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder={isEmailVerified ? 'Write a clear explanation or reply...' : 'Verify your email to post answers'}
                disabled={!isEmailVerified}
                className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600 resize-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={submittingComment || !replyText.trim() || !isEmailVerified}
                className="h-10 px-4 text-xs font-semibold text-white bg-[#0D1117] hover:bg-[#1E2634] dark:bg-white dark:text-[#0D1117] dark:hover:bg-slate-200 disabled:opacity-50 rounded-xl transition-colors flex items-center gap-1.5 shrink-0"
              >
                {submittingComment ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Post
              </button>
            </div>
          </form>
        </div>
      )}
    </article>
  );
}

function CommentRow({
  comment,
  isPostAuthor,
  currentUser,
  authorProfiles,
  isAdmin,
  isNested = false,
  onAccept,
  onReply,
  onDelete,
  onReport,
  onViewProfile,
}: {
  comment: CommentItem;
  isPostAuthor: boolean;
  currentUser: UserProfile;
  authorProfiles?: Record<string, UserProfile>;
  isAdmin: boolean;
  isNested?: boolean;
  onAccept: () => void;
  onReply: () => void;
  onDelete: () => void;
  onReport: () => void;
  onViewProfile: (uid: string) => void;
}) {
  const liveCommentAuthor =
    comment.authorId === currentUser.uid ? currentUser : authorProfiles?.[comment.authorId];
  const displayPhoto = liveCommentAuthor ? liveCommentAuthor.photoUrl : comment.authorPhotoUrl;
  const displayName = liveCommentAuthor?.fullName || comment.authorName;
  const displayVerified = liveCommentAuthor ? Boolean(liveCommentAuthor.isVerified) : comment.authorVerified;

  return (
    <div
      className={`rounded-lg p-3 space-y-2 ${
        comment.isAccepted
          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60'
          : 'bg-slate-50/70 dark:bg-slate-800/40'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button onClick={() => onViewProfile(comment.authorId)} className="shrink-0">
            <Avatar src={displayPhoto} name={displayName} size="xs" />
          </button>
          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <button
              onClick={() => onViewProfile(comment.authorId)}
              className="font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400"
            >
              {displayName}
            </button>
            {displayVerified && <VerifiedBadge size="xs" />}
            <span className="text-slate-400">·</span>
            <span className="text-slate-500 dark:text-slate-400">{formatRelativeTime(comment.createdAt)}</span>
            {comment.isAccepted && (
              <>
                <span className="text-slate-400">·</span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Accepted Solution
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
        {comment.content}
      </p>

      <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
        {!isNested && (
          <button onClick={onReply} className="hover:text-slate-900 dark:hover:text-white font-medium">
            Reply
          </button>
        )}
        {isPostAuthor && (
          <button
            onClick={onAccept}
            className={`font-medium ${
              comment.isAccepted
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'hover:text-emerald-700 dark:hover:text-emerald-400'
            }`}
          >
            {comment.isAccepted ? 'Unmark solution' : 'Accept solution'}
          </button>
        )}
        {comment.authorId !== currentUser.uid && (
          <button onClick={onReport} className="hover:text-red-600 dark:hover:text-red-400">
            Report
          </button>
        )}
        {comment.authorId === currentUser.uid && (
          <button onClick={onDelete} className="hover:text-red-600 dark:hover:text-red-400">
            Delete
          </button>
        )}
      </div>
    </div>
  );
}
