import type { PostItem, UserProfile } from '../types';

export interface UserAffinity {
  subjects: Record<string, number>;
  levels: Record<string, number>;
  authors: Record<string, number>;
  updatedAt: number;
}

export type EngagementAction = 'like' | 'unlike' | 'comment' | 'bookmark';

const MAX_SCORE = 60;
const STORAGE_PREFIX = 'studyloop_affinity_';

function storageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid}`;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(MAX_SCORE, Math.round(value * 10) / 10));
}

export function loadUserAffinity(uid: string): UserAffinity {
  const empty: UserAffinity = {
    subjects: {},
    levels: {},
    authors: {},
    updatedAt: Date.now(),
  };
  if (!uid) return empty;
  try {
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<UserAffinity>;
    return {
      subjects: parsed.subjects && typeof parsed.subjects === 'object' ? parsed.subjects : {},
      levels: parsed.levels && typeof parsed.levels === 'object' ? parsed.levels : {},
      authors: parsed.authors && typeof parsed.authors === 'object' ? parsed.authors : {},
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return empty;
  }
}

/**
 * Records a user's like/comment/bookmark interaction so the feed algorithm
 * gradually promotes more posts of the same subject, level, and author.
 */
export function recordEngagement(
  uid: string,
  post: Pick<PostItem, 'subject' | 'level' | 'authorId'>,
  action: EngagementAction
): void {
  if (!uid) return;
  const affinity = loadUserAffinity(uid);

  const deltas: Record<EngagementAction, { subject: number; level: number; author: number }> = {
    like: { subject: 3, level: 1, author: 2 },
    unlike: { subject: -2, level: -0.5, author: -1 },
    comment: { subject: 5, level: 2, author: 4 },
    bookmark: { subject: 4, level: 1.5, author: 2 },
  };
  const d = deltas[action];

  if (post.subject) {
    affinity.subjects[post.subject] = clampScore((affinity.subjects[post.subject] || 0) + d.subject);
  }
  if (post.level) {
    affinity.levels[post.level] = clampScore((affinity.levels[post.level] || 0) + d.level);
  }
  if (post.authorId && post.authorId !== uid) {
    affinity.authors[post.authorId] = clampScore((affinity.authors[post.authorId] || 0) + d.author);
  }

  affinity.updatedAt = Date.now();
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify(affinity));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Ranks feed posts with a balanced friends + discovery blend:
 * 1. Own brand-new post (< 30 min) stays at the very top right after posting.
 * 2. Friends' posts are prioritized (more frequent & higher weighted),
 *    while high-interest / fresh non-friend posts naturally interleave (2:1 rhythm)
 *    so students keep discovering new posts and potential friends.
 * 3. Within both pools, posts matching liked/commented/bookmarked subjects,
 *    levels, and authors rise to the top.
 */
export function rankFeedPosts(
  posts: PostItem[],
  options: {
    currentUser: Pick<UserProfile, 'uid' | 'focusSubjects'>;
    acceptedFriendIds: Set<string>;
    affinity: UserAffinity;
  }
): PostItem[] {
  const { currentUser, acceptedFriendIds, affinity } = options;
  const now = Date.now();
  const focusSet = new Set(currentUser.focusSubjects || []);

  const scoreRelevance = (post: PostItem, isFriend: boolean, isOwn: boolean): number => {
    const createdMs = post.createdAt?.toMillis?.() || now;
    const hoursAgo = Math.max(0, (now - createdMs) / (1000 * 60 * 60));

    // Interest match from likes/comments/bookmarks (+ baseline for profile focusSubjects)
    const subjectScore = (affinity.subjects[post.subject] || 0) + (focusSet.has(post.subject) ? 2 : 0);
    const levelScore = affinity.levels[post.level] || 0;
    const authorScore = affinity.authors[post.authorId] || 0;
    const interestScore = subjectScore * 10 + levelScore * 5 + authorScore * 6;

    // Community engagement (capped so one viral old post doesn't bury fresh posts)
    const rawEngagement =
      (post.reactionsCount || 0) * 3 +
      (post.commentsCount || 0) * 4 +
      (post.bookmarksCount || 0) * 2;
    const engagementScore = Math.min(rawEngagement, 80);

    // Smooth recency decay
    const recencyScore = 120 / Math.pow(hoursAgo + 2, 0.75);

    // Light quality & relationship bonuses
    const qualityScore =
      (post.status === 'Open' ? 4 : 0) +
      (post.images && post.images.length > 0 ? 3 : 0) +
      (post.authorVerified ? 4 : 0);
    const relationshipBonus = isFriend ? 35 : isOwn ? 20 : 0;

    return interestScore + engagementScore + recencyScore + qualityScore + relationshipBonus;
  };

  const pinnedOwn: { post: PostItem; score: number }[] = [];
  const friendPool: { post: PostItem; score: number }[] = [];
  const discoveryPool: { post: PostItem; score: number }[] = [];

  for (const post of posts) {
    const isOwn = post.authorId === currentUser.uid;
    const isFriend = acceptedFriendIds.has(post.authorId);
    const createdMs = post.createdAt?.toMillis?.() || now;
    const hoursAgo = Math.max(0, (now - createdMs) / (1000 * 60 * 60));
    const entry = { post, score: scoreRelevance(post, isFriend, isOwn) };

    if (isOwn && hoursAgo < 0.5) {
      pinnedOwn.push(entry);
    } else if (isFriend) {
      friendPool.push(entry);
    } else {
      discoveryPool.push(entry);
    }
  }

  pinnedOwn.sort((a, b) => b.score - a.score);
  friendPool.sort((a, b) => b.score - a.score);
  discoveryPool.sort((a, b) => b.score - a.score);

  // Interleave in a 2:1 rhythm (2 friends/priority posts, then 1 discovery post)
  // so friends show up more often while non-friends regularly appear for discovery
  const result: PostItem[] = pinnedOwn.map((e) => e.post);
  let fi = 0;
  let di = 0;

  while (fi < friendPool.length || di < discoveryPool.length) {
    // Take up to 2 from friends pool
    for (let k = 0; k < 2 && fi < friendPool.length; k++) {
      result.push(friendPool[fi++].post);
    }
    // Slip in 1 top discovery post matching user's interests / freshness
    if (di < discoveryPool.length) {
      result.push(discoveryPool[di++].post);
    }
  }

  return result;
}
