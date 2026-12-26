import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentSnapshot,
  type QueryConstraint,
} from 'firebase/firestore';
import { db, ensureFreshVerifiedToken, handleFirestoreError, OperationType } from './firebase';
import {
  deterministicPairId,
  extractKeywords,
  getRankInfo,
  normalizeUsername,
  type BlockItem,
  type CommentItem,
  type ConnectionItem,
  type ConversationItem,
  type MessageItem,
  type NotificationItem,
  type NotificationType,
  type PostItem,
  type ReactionType,
  type ReportItem,
  type ReportReason,
  type ReportStatus,
  type ReportTargetType,
  type StoryBgTheme,
  type StudyLevel,
  type UserProfile,
  type UserStatus,
  type VerificationRequestItem,
} from '../types';
import { APP_ASSETS } from '../config';

// ---------------------------------------------------------------------------
// Username Availability & Profile Provisioning (Transaction-Safe)
// ---------------------------------------------------------------------------
export async function checkUsernameAvailable(rawUsername: string): Promise<boolean> {
  const clean = normalizeUsername(rawUsername);
  if (clean.length < 3) return false;
  try {
    const snap = await getDoc(doc(db, 'usernames', clean));
    return !snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `usernames/${clean}`);
  }
}

export async function createStudentAccountDocs(params: {
  uid: string;
  fullName: string;
  username: string;
  email: string;
}): Promise<UserProfile> {
  const cleanUsername = normalizeUsername(params.username);
  const fullNameTrimmed = params.fullName.trim().slice(0, 80);
  const userRef = doc(db, 'users', params.uid);
  const privateRef = doc(db, 'users', params.uid, 'private', 'info');
  const usernameRef = doc(db, 'usernames', cleanUsername);

  try {
    await runTransaction(db, async (tx) => {
      const existingUsername = await tx.get(usernameRef);
      if (existingUsername.exists()) {
        throw new Error('This username is already taken. Please pick another one.');
      }

      tx.set(usernameRef, {
        uid: params.uid,
        createdAt: serverTimestamp(),
      });

      tx.set(userRef, {
        uid: params.uid,
        fullName: fullNameTrimmed,
        fullNameLower: fullNameTrimmed.toLowerCase(),
        username: cleanUsername,
        bio: '',
        institute: '',
        batch: '',
        focusSubjects: [],
        photoUrl: '',
        photoPublicId: '',
        coverUrl: APP_ASSETS.defaultCover,
        coverPublicId: '',
        role: 'student',
        isVerified: false,
        status: 'active',
        warningCount: 0,
        postsCount: 0,
        acceptedAnswersCount: 0,
        helpfulReactionsCount: 0,
        streakDays: 1,
        followersCount: 0,
        connectionsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(privateRef, {
        uid: params.uid,
        email: params.email.trim().toLowerCase().slice(0, 150),
        createdAt: serverTimestamp(),
      });
    });

    const created = await getDoc(userRef);
    return created.data() as UserProfile;
  } catch (err) {
    if (err instanceof Error && err.message.includes('already taken')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `users/${params.uid}`);
  }
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      'fullName' | 'bio' | 'institute' | 'batch' | 'focusSubjects' | 'photoUrl' | 'photoPublicId' | 'coverUrl' | 'coverPublicId'
    >
  >
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.fullName !== undefined) {
    const clean = updates.fullName.trim().slice(0, 80);
    payload.fullName = clean;
    payload.fullNameLower = clean.toLowerCase();
  }
  if (updates.bio !== undefined) payload.bio = updates.bio.trim().slice(0, 300);
  if (updates.institute !== undefined) payload.institute = updates.institute.trim().slice(0, 100);
  if (updates.batch !== undefined) payload.batch = updates.batch.trim().slice(0, 40);
  if (updates.focusSubjects !== undefined) payload.focusSubjects = updates.focusSubjects.slice(0, 8);
  if (updates.photoUrl !== undefined) payload.photoUrl = updates.photoUrl.slice(0, 500);
  if (updates.photoPublicId !== undefined) payload.photoPublicId = updates.photoPublicId.slice(0, 200);
  if (updates.coverUrl !== undefined) payload.coverUrl = updates.coverUrl.slice(0, 500);
  if (updates.coverPublicId !== undefined) payload.coverPublicId = updates.coverPublicId.slice(0, 200);

  try {
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }

  // Keep denormalized author display fields synced across user's existing posts, comments, and stories
  const syncFields: Record<string, unknown> = {};
  if (updates.photoUrl !== undefined) syncFields.authorPhotoUrl = updates.photoUrl.slice(0, 500);
  if (updates.fullName !== undefined) syncFields.authorName = updates.fullName.trim().slice(0, 80);
  if (Object.keys(syncFields).length > 0) {
    void syncAuthorIdentityAcrossContent(uid, syncFields);
  }
}

async function syncAuthorIdentityAcrossContent(
  uid: string,
  syncFields: Record<string, unknown>,
  asAdmin = false
): Promise<void> {
  try {
    const fetchActiveDocs = async (colName: string, maxDocs: number) => {
      if (asAdmin || colName !== 'posts') {
        const snap = await getDocs(
          query(collection(db, colName), where('authorId', '==', uid), limit(maxDocs))
        );
        return snap.docs.filter((d) => d.data().isDeleted !== true);
      }
      try {
        const snap = await getDocs(
          query(
            collection(db, colName),
            where('authorId', '==', uid),
            where('isDeleted', '==', false),
            limit(maxDocs)
          )
        );
        return snap.docs;
      } catch {
        const snap = await getDocs(
          query(collection(db, colName), where('isDeleted', '==', false), limit(100))
        );
        return snap.docs.filter((d) => d.data().authorId === uid);
      }
    };

    const [postDocs, commentDocs, storyDocs] = await Promise.all([
      fetchActiveDocs('posts', 100),
      fetchActiveDocs('comments', 100),
      fetchActiveDocs('stories', 30),
    ]);

    const refs = [
      ...postDocs.map((d) => d.ref),
      ...commentDocs.map((d) => d.ref),
      ...storyDocs.map((d) => d.ref),
    ];

    // Commit in safe Firestore batch chunks (max 450 writes per batch)
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      refs.slice(i, i + 400).forEach((ref) => {
        batch.update(ref, { ...syncFields, updatedAt: serverTimestamp() });
      });
      await batch.commit();
    }
  } catch (err) {
    console.warn('Background author profile sync skipped:', err);
  }
}

export async function fetchUserProfilesByIds(uids: string[]): Promise<Record<string, UserProfile>> {
  const unique = Array.from(new Set(uids.filter(Boolean))).slice(0, 60);
  if (unique.length === 0) return {};
  const result: Record<string, UserProfile> = {};
  try {
    const snaps = await Promise.all(
      unique.map((uid) => getDoc(doc(db, 'users', uid)).catch(() => null))
    );
    snaps.forEach((snap) => {
      if (snap && snap.exists()) {
        const data = snap.data() as UserProfile;
        result[data.uid] = data;
      }
    });
  } catch (err) {
    console.warn('Could not fetch author profiles:', err);
  }
  return result;
}

export async function searchUsers(searchTerm: string, maxResults = 25): Promise<UserProfile[]> {
  try {
    const q = query(
      collection(db, 'users'),
      where('status', '==', 'active'),
      limit(Math.max(maxResults, 30))
    );
    const snap = await getDocs(q);
    const all = snap.docs.map((d) => d.data() as UserProfile);
    const term = searchTerm.trim().toLowerCase();
    if (!term) return all.slice(0, maxResults);
    return all
      .filter(
        (u) =>
          u.fullNameLower.includes(term) ||
          u.username.includes(term) ||
          u.institute.toLowerCase().includes(term)
      )
      .slice(0, maxResults);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function fetchAllUsersAdmin(maxResults = 100): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(maxResults));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

// ---------------------------------------------------------------------------
// Posts (Paginated Feed, Filtering, Reactions, Bookmarks, Accepted Solution)
// ---------------------------------------------------------------------------
export interface FeedPage {
  posts: PostItem[];
  lastDoc: DocumentSnapshot | null;
  hasMore: boolean;
}

export async function fetchPostsPage(options: {
  pageSize?: number;
  lastDoc?: DocumentSnapshot | null;
  subject?: string;
  status?: 'All' | 'Open' | 'Solved';
  authorId?: string;
}): Promise<FeedPage> {
  const pageSize = options.pageSize || 12;
  const constraints: QueryConstraint[] = [where('isDeleted', '==', false)];

  if (options.authorId) {
    constraints.push(where('authorId', '==', options.authorId));
  }
  if (options.status && options.status !== 'All') {
    constraints.push(where('status', '==', options.status));
  }
  if (options.subject && options.subject !== 'All') {
    constraints.push(where('subject', '==', options.subject));
  }
  constraints.push(orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'));
  if (options.lastDoc) {
    constraints.push(startAfter(options.lastDoc));
  }
  constraints.push(limit(pageSize));

  try {
    const snap = await getDocs(query(collection(db, 'posts'), ...constraints));
    const posts = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PostItem, 'id'>) }));
    return {
      posts,
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (err) {
    // Fallback without composite index if a brand new project hasn't built the index yet
    try {
      const simpleQ = query(
        collection(db, 'posts'),
        where('isDeleted', '==', false),
        limit(50)
      );
      const snap = await getDocs(simpleQ);
      let posts = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PostItem, 'id'>) }));
      if (options.authorId) posts = posts.filter((p) => p.authorId === options.authorId);
      if (options.status && options.status !== 'All') posts = posts.filter((p) => p.status === options.status);
      if (options.subject && options.subject !== 'All') posts = posts.filter((p) => p.subject === options.subject);
      posts.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
      return { posts: posts.slice(0, pageSize), lastDoc: null, hasMore: false };
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, 'posts');
    }
  }
}

export async function createPost(params: {
  author: UserProfile;
  title: string;
  content: string;
  subject: string;
  level: StudyLevel;
  images: string[];
  imagePublicIds: string[];
}): Promise<string> {
  const rank = getRankInfo(params.author).label;
  const titleClean = params.title.trim().slice(0, 160);
  const contentClean = params.content.trim().slice(0, 4000);
  const keywords = extractKeywords(titleClean, contentClean, params.subject);

  const verified = await ensureFreshVerifiedToken();
  if (!verified) {
    throw new Error('Your email verification token is not active yet. Click "I verified" or sign out and back in.');
  }

  const postRef = doc(collection(db, 'posts'));
  const userRef = doc(db, 'users', params.author.uid);

  try {
    // Write post independently of user counter so cross-doc batch checks never block posting
    await setDoc(postRef, {
      authorId: params.author.uid,
      authorName: (params.author.fullName || 'Student').slice(0, 80),
      authorUsername: (params.author.username || 'student').slice(0, 30),
      authorPhotoUrl: (params.author.photoUrl || '').slice(0, 500),
      authorVerified: Boolean(params.author.isVerified),
      authorRank: (rank || 'Learner').slice(0, 40),
      title: titleClean,
      content: contentClean,
      images: (params.images || []).slice(0, 4),
      imagePublicIds: (params.imagePublicIds || []).slice(0, 4),
      subject: params.subject.slice(0, 40),
      level: params.level,
      status: 'Open',
      acceptedCommentId: '',
      reactionsCount: 0,
      commentsCount: 0,
      bookmarksCount: 0,
      keywords: keywords.slice(0, 20),
      isDeleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'posts');
  }

  // Non-blocking counter update on own user profile
  try {
    await updateDoc(userRef, {
      postsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Could not increment user postsCount:', err);
  }

  return postRef.id;
}

export async function softDeletePost(postId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      isDeleted: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function togglePostReaction(
  postId: string,
  postAuthorId: string,
  userId: string,
  type: ReactionType = 'helpful'
): Promise<boolean> {
  const reactionRef = doc(db, 'posts', postId, 'reactions', userId);
  const postRef = doc(db, 'posts', postId);
  const authorRef = doc(db, 'users', postAuthorId);

  try {
    let added = false;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(reactionRef);
      if (snap.exists()) {
        tx.delete(reactionRef);
        tx.update(postRef, {
          reactionsCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        if (postAuthorId !== userId) {
          tx.update(authorRef, {
            helpfulReactionsCount: increment(-1),
            updatedAt: serverTimestamp(),
          });
        }
        added = false;
      } else {
        tx.set(reactionRef, {
          userId,
          type,
          createdAt: serverTimestamp(),
        });
        tx.update(postRef, {
          reactionsCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        if (postAuthorId !== userId) {
          tx.update(authorRef, {
            helpfulReactionsCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        }
        added = true;
      }
    });
    return added;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `posts/${postId}/reactions/${userId}`);
  }
}

export async function fetchUserReaction(postId: string, userId: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'posts', postId, 'reactions', userId));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function toggleBookmark(postId: string, userId: string): Promise<boolean> {
  const bookmarkRef = doc(db, 'users', userId, 'bookmarks', postId);
  const postRef = doc(db, 'posts', postId);

  try {
    let saved = false;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bookmarkRef);
      if (snap.exists()) {
        tx.delete(bookmarkRef);
        tx.update(postRef, {
          bookmarksCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        saved = false;
      } else {
        tx.set(bookmarkRef, {
          postId,
          createdAt: serverTimestamp(),
        });
        tx.update(postRef, {
          bookmarksCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        saved = true;
      }
    });
    return saved;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${userId}/bookmarks/${postId}`);
  }
}

export async function fetchBookmarkedPostIds(userId: string): Promise<Set<string>> {
  try {
    const snap = await getDocs(query(collection(db, 'users', userId, 'bookmarks'), limit(100)));
    return new Set(snap.docs.map((d) => d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${userId}/bookmarks`);
  }
}

// ---------------------------------------------------------------------------
// Threaded Comments & Accepted Solutions
// ---------------------------------------------------------------------------
export async function fetchCommentsForPost(postId: string): Promise<CommentItem[]> {
  try {
    const q = query(
      collection(db, 'comments'),
      where('postId', '==', postId),
      where('isDeleted', '==', false),
      limit(100)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) }));
    list.sort((a, b) => {
      if (a.isAccepted !== b.isAccepted) return a.isAccepted ? -1 : 1;
      return (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0);
    });
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'comments');
  }
}

export async function createComment(params: {
  postId: string;
  parentId?: string;
  author: UserProfile;
  content: string;
}): Promise<CommentItem> {
  const verified = await ensureFreshVerifiedToken();
  if (!verified) {
    throw new Error('Your email verification token is not active yet. Click "I verified" or sign out and back in.');
  }

  const commentRef = doc(collection(db, 'comments'));
  const postRef = doc(db, 'posts', params.postId);
  const contentClean = params.content.trim().slice(0, 2000);

  try {
    await setDoc(commentRef, {
      postId: params.postId,
      parentId: params.parentId || '',
      authorId: params.author.uid,
      authorName: (params.author.fullName || 'Student').slice(0, 80),
      authorUsername: (params.author.username || 'student').slice(0, 30),
      authorPhotoUrl: (params.author.photoUrl || '').slice(0, 500),
      authorVerified: Boolean(params.author.isVerified),
      content: contentClean,
      isAccepted: false,
      isDeleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    try {
      await updateDoc(postRef, {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // non-fatal counter update
    }

    const snap = await getDoc(commentRef);
    return { id: snap.id, ...(snap.data() as Omit<CommentItem, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'comments');
  }
}

export async function markAcceptedSolution(params: {
  postId: string;
  commentId: string;
  commentAuthorId: string;
  previousAcceptedCommentId?: string;
  previousAcceptedAuthorId?: string;
}): Promise<void> {
  try {
    const batch = writeBatch(db);
    const isUnaccepting = params.previousAcceptedCommentId === params.commentId;

    if (isUnaccepting) {
      batch.update(doc(db, 'posts', params.postId), {
        status: 'Open',
        acceptedCommentId: '',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'comments', params.commentId), {
        isAccepted: false,
        updatedAt: serverTimestamp(),
      });
      if (params.commentAuthorId) {
        batch.update(doc(db, 'users', params.commentAuthorId), {
          acceptedAnswersCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      if (params.previousAcceptedCommentId) {
        batch.update(doc(db, 'comments', params.previousAcceptedCommentId), {
          isAccepted: false,
          updatedAt: serverTimestamp(),
        });
        if (params.previousAcceptedAuthorId) {
          batch.update(doc(db, 'users', params.previousAcceptedAuthorId), {
            acceptedAnswersCount: increment(-1),
            updatedAt: serverTimestamp(),
          });
        }
      }
      batch.update(doc(db, 'posts', params.postId), {
        status: 'Solved',
        acceptedCommentId: params.commentId,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'comments', params.commentId), {
        isAccepted: true,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', params.commentAuthorId), {
        acceptedAnswersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${params.postId}`);
  }
}

export async function softDeleteComment(commentId: string, postId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'comments', commentId), {
      isDeleted: true,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'posts', postId), {
      commentsCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `comments/${commentId}`);
  }
}

// ---------------------------------------------------------------------------
// Connections (Follow / Request / Accept / Decline)
// ---------------------------------------------------------------------------
export async function fetchUserConnections(uid: string): Promise<ConnectionItem[]> {
  try {
    const q = query(
      collection(db, 'connections'),
      where('users', 'array-contains', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ConnectionItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'connections');
  }
}

export async function sendConnectionRequest(requesterId: string, recipientId: string): Promise<void> {
  const verified = await ensureFreshVerifiedToken();
  if (!verified) {
    throw new Error('Your email verification token is not active yet. Click "I verified" or sign out and back in.');
  }

  const id = deterministicPairId(requesterId, recipientId);
  const ref = doc(db, 'connections', id);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      if (snap.data().status === 'declined') {
        await updateDoc(ref, {
          requesterId,
          recipientId,
          status: 'pending',
          updatedAt: serverTimestamp(),
        });
      }
      return;
    }
    await setDoc(ref, {
      users: [requesterId, recipientId].sort(),
      requesterId,
      recipientId,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `connections/${id}`);
  }
}

export async function respondToConnectionRequest(
  connectionId: string,
  requesterId: string,
  recipientId: string,
  decision: 'accepted' | 'declined'
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'connections', connectionId), {
      status: decision,
      updatedAt: serverTimestamp(),
    });
    if (decision === 'accepted') {
      batch.update(doc(db, 'users', requesterId), {
        connectionsCount: increment(1),
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', recipientId), {
        connectionsCount: increment(1),
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `connections/${connectionId}`);
  }
}

export async function removeConnection(connectionId: string, wasAccepted: boolean, uidA: string, uidB: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'connections', connectionId));
    if (wasAccepted) {
      batch.update(doc(db, 'users', uidA), {
        connectionsCount: increment(-1),
        followersCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', uidB), {
        connectionsCount: increment(-1),
        followersCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `connections/${connectionId}`);
  }
}

// ---------------------------------------------------------------------------
// Safety: Blocking & Reporting
// ---------------------------------------------------------------------------
export async function fetchUserBlocks(uid: string): Promise<{ blockedByMe: Set<string>; blockedMe: Set<string>; raw: BlockItem[] }> {
  try {
    const [outSnap, inSnap] = await Promise.all([
      getDocs(query(collection(db, 'blocks'), where('blockerId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'blocks'), where('blockedId', '==', uid), limit(100))),
    ]);
    const blockedByMe = new Set<string>();
    const blockedMe = new Set<string>();
    const raw: BlockItem[] = [];

    outSnap.docs.forEach((d) => {
      const data = d.data() as Omit<BlockItem, 'id'>;
      blockedByMe.add(data.blockedId);
      raw.push({ id: d.id, ...data });
    });
    inSnap.docs.forEach((d) => {
      const data = d.data() as Omit<BlockItem, 'id'>;
      blockedMe.add(data.blockerId);
      raw.push({ id: d.id, ...data });
    });
    return { blockedByMe, blockedMe, raw };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'blocks');
  }
}

export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  const blockId = `${blockerId}_${blockedId}`;
  try {
    await setDoc(doc(db, 'blocks', blockId), {
      blockerId,
      blockedId,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `blocks/${blockId}`);
  }
}

export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  const blockId = `${blockerId}_${blockedId}`;
  try {
    await deleteDoc(doc(db, 'blocks', blockId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `blocks/${blockId}`);
  }
}

export async function submitReport(params: {
  reporter: UserProfile;
  targetType: ReportTargetType;
  targetId: string;
  targetOwnerId: string;
  targetPreview: string;
  reason: ReportReason;
  details: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'reports'), {
      reporterId: params.reporter.uid,
      reporterName: params.reporter.fullName.slice(0, 80),
      targetType: params.targetType,
      targetId: params.targetId.slice(0, 160),
      targetOwnerId: params.targetOwnerId.slice(0, 128),
      targetPreview: params.targetPreview.slice(0, 300),
      reason: params.reason,
      details: params.details.trim().slice(0, 1000),
      status: 'open',
      adminNote: '',
      resolvedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'reports');
  }
}

// ---------------------------------------------------------------------------
// Blue Verification Requests
// ---------------------------------------------------------------------------
export async function submitVerificationRequest(params: {
  user: UserProfile;
  institute: string;
  batch: string;
  note: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'verificationRequests'), {
      userId: params.user.uid,
      fullName: params.user.fullName.slice(0, 80),
      username: params.user.username.slice(0, 30),
      institute: params.institute.trim().slice(0, 100),
      batch: params.batch.trim().slice(0, 40),
      note: params.note.trim().slice(0, 600),
      status: 'pending',
      adminNote: '',
      reviewedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'verificationRequests');
  }
}

export async function fetchMyVerificationRequests(uid: string): Promise<VerificationRequestItem[]> {
  try {
    const q = query(collection(db, 'verificationRequests'), where('userId', '==', uid), limit(10));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VerificationRequestItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'verificationRequests');
  }
}

// ---------------------------------------------------------------------------
// Conversations (1-to-1 DMs & Group Chats) & Messages
// ---------------------------------------------------------------------------
export async function getOrCreateDirectConversation(currentUid: string, peerUid: string): Promise<ConversationItem> {
  const verified = await ensureFreshVerifiedToken();
  if (!verified) {
    throw new Error('Your email verification token is not active yet. Click "I verified" or sign out and back in.');
  }

  const convId = `dm_${deterministicPairId(currentUid, peerUid)}`;
  const ref = doc(db, 'conversations', convId);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { id: snap.id, ...(snap.data() as Omit<ConversationItem, 'id'>) };
    }
    const members = [currentUid, peerUid].sort();
    await setDoc(ref, {
      type: 'direct',
      name: '',
      iconUrl: '',
      iconPublicId: '',
      memberIds: members,
      adminIds: members,
      createdBy: currentUid,
      mutedBy: [],
      unreadBy: [],
      lastMessageText: '',
      lastMessageSenderId: '',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const created = await getDoc(ref);
    return { id: created.id, ...(created.data() as Omit<ConversationItem, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
  }
}

export async function createGroupConversation(params: {
  creatorId: string;
  name: string;
  memberIds: string[];
  iconUrl?: string;
  iconPublicId?: string;
}): Promise<ConversationItem> {
  const uniqueMembers = Array.from(new Set([params.creatorId, ...params.memberIds])).slice(0, 25);
  try {
    const ref = await addDoc(collection(db, 'conversations'), {
      type: 'group',
      name: params.name.trim().slice(0, 80),
      iconUrl: (params.iconUrl || '').slice(0, 500),
      iconPublicId: (params.iconPublicId || '').slice(0, 200),
      memberIds: uniqueMembers,
      adminIds: [params.creatorId],
      createdBy: params.creatorId,
      mutedBy: [],
      unreadBy: [],
      lastMessageText: 'Group created',
      lastMessageSenderId: params.creatorId,
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const created = await getDoc(ref);
    return { id: created.id, ...(created.data() as Omit<ConversationItem, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'conversations');
  }
}

export async function sendMessage(params: {
  conversation: ConversationItem;
  sender: UserProfile;
  text: string;
  imageUrl?: string;
  imagePublicId?: string;
}): Promise<void> {
  const textClean = params.text.trim().slice(0, 2000);
  const imageUrl = (params.imageUrl || '').slice(0, 500);
  const imagePublicId = (params.imagePublicId || '').slice(0, 200);
  if (!textClean && !imageUrl) return;

  const preview = textClean ? textClean.slice(0, 120) : 'Sent an image';
  const otherMembers = params.conversation.memberIds.filter((id) => id !== params.sender.uid);

  try {
    const msgRef = doc(collection(db, 'conversations', params.conversation.id, 'messages'));
    const convRef = doc(db, 'conversations', params.conversation.id);
    const batch = writeBatch(db);

    batch.set(msgRef, {
      conversationId: params.conversation.id,
      senderId: params.sender.uid,
      senderName: params.sender.fullName.slice(0, 80),
      senderPhotoUrl: params.sender.photoUrl.slice(0, 500),
      text: textClean,
      imageUrl,
      imagePublicId,
      isDeleted: false,
      createdAt: serverTimestamp(),
    });

    batch.update(convRef, {
      lastMessageText: preview,
      lastMessageSenderId: params.sender.uid,
      lastMessageAt: serverTimestamp(),
      unreadBy: otherMembers.slice(0, 25),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${params.conversation.id}/messages`);
  }
}

export async function markConversationRead(conversationId: string, uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      unreadBy: arrayRemove(uid),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal background indicator update
  }
}

export async function toggleMuteConversation(conversationId: string, uid: string, currentlyMuted: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      mutedBy: currentlyMuted ? arrayRemove(uid) : arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

export async function leaveGroupConversation(conversationId: string, uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      memberIds: arrayRemove(uid),
      adminIds: arrayRemove(uid),
      mutedBy: arrayRemove(uid),
      unreadBy: arrayRemove(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

export async function updateGroupMembers(
  conversationId: string,
  memberIds: string[],
  name?: string
): Promise<void> {
  const payload: Record<string, unknown> = {
    memberIds: memberIds.slice(0, 25),
    updatedAt: serverTimestamp(),
  };
  if (name !== undefined) payload.name = name.trim().slice(0, 80);
  try {
    await updateDoc(doc(db, 'conversations', conversationId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

export async function fetchOlderMessages(
  conversationId: string,
  beforeDoc: DocumentSnapshot,
  pageSize = 30
): Promise<{ messages: MessageItem[]; oldestDoc: DocumentSnapshot | null; hasMore: boolean }> {
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      orderBy('createdAt', 'desc'),
      startAfter(beforeDoc),
      limit(pageSize)
    );
    const snap = await getDocs(q);
    const messages = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MessageItem, 'id'>) }))
      .reverse();
    return {
      messages,
      oldestDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `conversations/${conversationId}/messages`);
  }
}

// ---------------------------------------------------------------------------
// Admin Panel Actions (Enforced server-side by Firestore Security Rules)
// ---------------------------------------------------------------------------
export async function fetchAdminStats(): Promise<{
  totalUsers: number;
  totalPosts: number;
  openReports: number;
  pendingVerifications: number;
}> {
  try {
    const [usersAgg, postsAgg, reportsAgg, verifAgg] = await Promise.all([
      getCountFromServer(collection(db, 'users')),
      getCountFromServer(query(collection(db, 'posts'), where('isDeleted', '==', false))),
      getCountFromServer(query(collection(db, 'reports'), where('status', '==', 'open'))),
      getCountFromServer(query(collection(db, 'verificationRequests'), where('status', '==', 'pending'))),
    ]);
    return {
      totalUsers: usersAgg.data().count,
      totalPosts: postsAgg.data().count,
      openReports: reportsAgg.data().count,
      pendingVerifications: verifAgg.data().count,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'admin_stats');
  }
}

export async function fetchReportsAdmin(maxResults = 60): Promise<ReportItem[]> {
  try {
    const snap = await getDocs(query(collection(db, 'reports'), limit(maxResults)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ReportItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'reports');
  }
}

export async function resolveReportAdmin(params: {
  reportId: string;
  adminUid: string;
  status: ReportStatus;
  adminNote: string;
  warnOwnerUid?: string;
  suspendOwnerUid?: string;
  deleteTarget?: { type: ReportTargetType; id: string };
}): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'reports', params.reportId), {
      status: params.status,
      adminNote: params.adminNote.trim().slice(0, 500),
      resolvedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    });
    if (params.warnOwnerUid) {
      batch.update(doc(db, 'users', params.warnOwnerUid), {
        warningCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    if (params.suspendOwnerUid) {
      batch.update(doc(db, 'users', params.suspendOwnerUid), {
        status: 'suspended',
        updatedAt: serverTimestamp(),
      });
    }
    if (params.deleteTarget?.type === 'post') {
      batch.update(doc(db, 'posts', params.deleteTarget.id), {
        isDeleted: true,
        updatedAt: serverTimestamp(),
      });
    } else if (params.deleteTarget?.type === 'comment') {
      batch.update(doc(db, 'comments', params.deleteTarget.id), {
        isDeleted: true,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reports/${params.reportId}`);
  }
}

export async function fetchVerificationRequestsAdmin(maxResults = 60): Promise<VerificationRequestItem[]> {
  try {
    const snap = await getDocs(query(collection(db, 'verificationRequests'), limit(maxResults)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<VerificationRequestItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'verificationRequests');
  }
}

export async function reviewVerificationRequestAdmin(params: {
  requestId: string;
  userId: string;
  adminUid: string;
  decision: 'approved' | 'rejected';
  adminNote: string;
}): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'verificationRequests', params.requestId), {
      status: params.decision,
      adminNote: params.adminNote.trim().slice(0, 500),
      reviewedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    });
    if (params.decision === 'approved') {
      batch.update(doc(db, 'users', params.userId), {
        isVerified: true,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    if (params.decision === 'approved') {
      void syncAuthorIdentityAcrossContent(params.userId, { authorVerified: true }, true);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `verificationRequests/${params.requestId}`);
  }
}

export async function updateUserAdmin(
  uid: string,
  updates: { status?: UserStatus; isVerified?: boolean; role?: 'student' | 'admin' }
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.isVerified !== undefined) payload.isVerified = updates.isVerified;
  if (updates.role !== undefined) payload.role = updates.role;
  try {
    await updateDoc(doc(db, 'users', uid), payload);
    if (updates.isVerified !== undefined) {
      void syncAuthorIdentityAcrossContent(uid, { authorVerified: updates.isVerified }, true);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

// ---------------------------------------------------------------------------
// Notifications (Connection Requests, Likes, Comments, Accepted Solutions)
// ---------------------------------------------------------------------------
export async function createNotification(params: {
  recipientId: string;
  actor: Pick<UserProfile, 'uid' | 'fullName' | 'username' | 'photoUrl' | 'isVerified'>;
  type: NotificationType;
  postId?: string;
  postTitle?: string;
  preview?: string;
}): Promise<void> {
  if (!params.recipientId || params.recipientId === params.actor.uid) return;
  try {
    await addDoc(collection(db, 'notifications'), {
      recipientId: params.recipientId,
      actorId: params.actor.uid,
      actorName: (params.actor.fullName || 'Student').slice(0, 80),
      actorUsername: (params.actor.username || 'student').slice(0, 30),
      actorPhotoUrl: (params.actor.photoUrl || '').slice(0, 500),
      actorVerified: Boolean(params.actor.isVerified),
      type: params.type,
      postId: (params.postId || '').slice(0, 128),
      postTitle: (params.postTitle || '').slice(0, 160),
      preview: (params.preview || '').slice(0, 240),
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-fatal so primary action (like/comment/connect) is never blocked
    console.warn('Notification creation skipped:', err);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
  } catch {
    // ignore non-fatal read flag errors
  }
}

export async function markAllNotificationsRead(notifications: NotificationItem[]): Promise<void> {
  const unread = notifications.filter((n) => !n.isRead);
  if (!unread.length) return;
  try {
    const batch = writeBatch(db);
    unread.slice(0, 50).forEach((n) => {
      batch.update(doc(db, 'notifications', n.id), { isRead: true });
    });
    await batch.commit();
  } catch {
    // ignore non-fatal batch errors
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'notifications', notificationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `notifications/${notificationId}`);
  }
}

// ---------------------------------------------------------------------------
// Stories (24-Hour Student Photo & Text Study Updates)
// ---------------------------------------------------------------------------
export async function createStory(params: {
  author: UserProfile;
  type: 'image' | 'text';
  imageUrl?: string;
  imagePublicId?: string;
  caption?: string;
  bgTheme?: StoryBgTheme;
}): Promise<string> {
  const verified = await ensureFreshVerifiedToken();
  if (!verified) {
    throw new Error('Your email verification token is not active yet. Click "I verified" or sign out and back in.');
  }

  const storyRef = doc(collection(db, 'stories'));
  const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);

  try {
    await setDoc(storyRef, {
      authorId: params.author.uid,
      authorName: (params.author.fullName || 'Student').slice(0, 80),
      authorUsername: (params.author.username || 'student').slice(0, 30),
      authorPhotoUrl: (params.author.photoUrl || '').slice(0, 500),
      authorVerified: Boolean(params.author.isVerified),
      type: params.type,
      imageUrl: (params.imageUrl || '').slice(0, 500),
      imagePublicId: (params.imagePublicId || '').slice(0, 200),
      caption: (params.caption || '').trim().slice(0, 240),
      bgTheme: params.bgTheme || 'obsidian',
      isDeleted: false,
      createdAt: serverTimestamp(),
      expiresAt,
      updatedAt: serverTimestamp(),
    });
    return storyRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'stories');
  }
}

export async function softDeleteStory(storyId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'stories', storyId), {
      isDeleted: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stories/${storyId}`);
  }
}

