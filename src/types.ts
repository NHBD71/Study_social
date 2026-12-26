import type { Timestamp } from 'firebase/firestore';

export type StudyLevel = 'SSC' | 'HSC' | 'University' | 'Other';
export type PostStatus = 'Open' | 'Solved';
export type UserRole = 'student' | 'admin';
export type UserStatus = 'active' | 'suspended' | 'banned';
export type ReactionType = 'helpful' | 'insightful' | 'upvote';
export type ConnectionStatus = 'pending' | 'accepted' | 'declined';
export type ReportTargetType = 'user' | 'post' | 'comment' | 'message';
export type ReportStatus = 'open' | 'reviewed' | 'resolved' | 'dismissed';
export type VerificationStatus = 'pending' | 'approved' | 'rejected';

export const SUBJECTS = [
  'Physics',
  'Mathematics',
  'ICT',
  'Coding',
  'Chemistry',
  'Biology',
  'English',
  'Exam Prep',
] as const;

export const STUDY_LEVELS: StudyLevel[] = ['SSC', 'HSC', 'University', 'Other'];

export const REPORT_REASONS = [
  'Spam',
  'Harassment',
  'Academic Dishonesty',
  'Inappropriate Content',
  'Misinformation',
  'Other',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export interface UserProfile {
  uid: string;
  fullName: string;
  fullNameLower: string;
  username: string;
  bio: string;
  institute: string;
  batch: string;
  focusSubjects: string[];
  photoUrl: string;
  photoPublicId: string;
  coverUrl: string;
  coverPublicId: string;
  role: UserRole;
  isVerified: boolean;
  status: UserStatus;
  warningCount: number;
  postsCount: number;
  acceptedAnswersCount: number;
  helpfulReactionsCount: number;
  streakDays: number;
  followersCount: number;
  connectionsCount: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PostItem {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorPhotoUrl: string;
  authorVerified: boolean;
  authorRank: string;
  title: string;
  content: string;
  images: string[];
  imagePublicIds: string[];
  subject: string;
  level: StudyLevel;
  status: PostStatus;
  acceptedCommentId: string;
  reactionsCount: number;
  commentsCount: number;
  bookmarksCount: number;
  keywords: string[];
  isDeleted: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CommentItem {
  id: string;
  postId: string;
  parentId: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorPhotoUrl: string;
  authorVerified: boolean;
  content: string;
  isAccepted: boolean;
  isDeleted: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ConnectionItem {
  id: string;
  users: string[];
  requesterId: string;
  recipientId: string;
  status: ConnectionStatus;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface BlockItem {
  id: string;
  blockerId: string;
  blockedId: string;
  createdAt?: Timestamp | null;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: ReportTargetType;
  targetId: string;
  targetOwnerId: string;
  targetPreview: string;
  reason: ReportReason;
  details: string;
  status: ReportStatus;
  adminNote: string;
  resolvedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface VerificationRequestItem {
  id: string;
  userId: string;
  fullName: string;
  username: string;
  institute: string;
  batch: string;
  note: string;
  status: VerificationStatus;
  adminNote: string;
  reviewedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ConversationItem {
  id: string;
  type: 'direct' | 'group';
  name: string;
  iconUrl: string;
  iconPublicId: string;
  memberIds: string[];
  adminIds: string[];
  createdBy: string;
  mutedBy: string[];
  unreadBy: string[];
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderPhotoUrl: string;
  text: string;
  imageUrl: string;
  imagePublicId: string;
  isDeleted: boolean;
  createdAt?: Timestamp | null;
}

export type NotificationType =
  | 'connection_request'
  | 'connection_accepted'
  | 'post_like'
  | 'post_comment'
  | 'solution_accepted';

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  actorUsername: string;
  actorPhotoUrl: string;
  actorVerified: boolean;
  type: NotificationType;
  postId: string;
  postTitle: string;
  preview: string;
  isRead: boolean;
  createdAt?: Timestamp | null;
}

export type StoryBgTheme = 'obsidian' | 'cobalt' | 'emerald' | 'amber' | 'rose';

export interface StoryItem {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorPhotoUrl: string;
  authorVerified: boolean;
  type: 'image' | 'text';
  imageUrl: string;
  imagePublicId: string;
  caption: string;
  bgTheme: StoryBgTheme;
  isDeleted: boolean;
  createdAt?: Timestamp | null;
  expiresAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface RankInfo {
  label: string;
  tier: 'solver' | 'helper' | 'streak' | 'member';
  score: number;
}

export function getRankInfo(profile: Pick<UserProfile, 'acceptedAnswersCount' | 'helpfulReactionsCount' | 'postsCount' | 'streakDays'>): RankInfo {
  const score =
    (profile.acceptedAnswersCount || 0) * 10 +
    (profile.helpfulReactionsCount || 0) * 3 +
    (profile.postsCount || 0) * 2 +
    (profile.streakDays || 0);

  if ((profile.acceptedAnswersCount || 0) >= 5) {
    return { label: 'Top Solver', tier: 'solver', score };
  }
  if ((profile.helpfulReactionsCount || 0) >= 10 || (profile.acceptedAnswersCount || 0) >= 2) {
    return { label: 'Top Helper', tier: 'helper', score };
  }
  if ((profile.streakDays || 0) >= 7) {
    return { label: 'Study Streak', tier: 'streak', score };
  }
  return { label: 'Learner', tier: 'member', score };
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
}

export function isValidUsernameFormat(u: string): boolean {
  return u.length >= 3 && u.length <= 30 && /^[a-z0-9_.]+$/.test(u);
}

export function extractKeywords(title: string, content: string, subject: string): string[] {
  const stopWords = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'what', 'how', 'why', 'can', 'are', 'you', 'will', 'into', 'when', 'your', 'please', 'help']);
  const tokens = `${title} ${content} ${subject}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  return Array.from(new Set(tokens)).slice(0, 20);
}

export function deterministicPairId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function formatRelativeTime(ts?: Timestamp | null): string {
  if (!ts) return 'Just now';
  try {
    const ms = ts.toMillis();
    const diff = Date.now() - ms;
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return 'Just now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    if (day < 30) return `${day}d ago`;
    return ts.toDate().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return 'Recently';
  }
}

export type AppView = 'feed' | 'notifications' | 'messages' | 'saved' | 'profile' | 'admin';
