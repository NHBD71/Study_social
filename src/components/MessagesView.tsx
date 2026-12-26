import { useState, useEffect, useRef } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type DocumentSnapshot,
} from 'firebase/firestore';
import {
  Send,
  Users,
  Plus,
  ImagePlus,
  Bell,
  BellOff,
  LogOut,
  Flag,
  ChevronLeft,
  Loader2,
  X,
  UserPlus,
  UserMinus,
  Settings,
} from 'lucide-react';
import { Avatar } from './SharedUI';
import { db } from '../lib/firebase';
import {
  createGroupConversation,
  fetchOlderMessages,
  fetchUserProfile,
  leaveGroupConversation,
  markConversationRead,
  sendMessage,
  toggleMuteConversation,
  updateGroupMembers,
} from '../lib/firestoreService';
import { getCloudinaryUrl, uploadImageToCloudinary } from '../lib/cloudinary';
import {
  formatRelativeTime,
  type ConnectionItem,
  type ConversationItem,
  type MessageItem,
  type UserProfile,
} from '../types';

export function MessagesView({
  currentUser,
  isEmailVerified,
  connections,
  blockedByMe,
  blockedMe,
  initialConvId,
  onOpenLightbox,
  onReport,
  onNotify,
}: {
  currentUser: UserProfile;
  isEmailVerified: boolean;
  connections: ConnectionItem[];
  blockedByMe: Set<string>;
  blockedMe: Set<string>;
  initialConvId?: string | null;
  onOpenLightbox: (images: string[], idx: number) => void;
  onReport: (type: 'message', id: string, ownerId: string, preview: string) => void;
  onNotify: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(initialConvId || null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [oldestDoc, setOldestDoc] = useState<DocumentSnapshot | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [peerProfiles, setPeerProfiles] = useState<Record<string, UserProfile>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showGroupSettings, setShowGroupSettings] = useState(false);

  // New group fields
  const [groupName, setGroupName] = useState('');
  const [groupSelectedMembers, setGroupSelectedMembers] = useState<string[]>([]);
  const [groupIconFile, setGroupIconFile] = useState<File | null>(null);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Accepted peer UIDs (eligible for DMs and group invites)
  const acceptedPeerIds = connections
    .filter((c) => c.status === 'accepted')
    .map((c) => c.users.find((u) => u !== currentUser.uid)!)
    .filter((uid) => uid && !blockedByMe.has(uid) && !blockedMe.has(uid));

  // Real-time bounded listener on current user's conversations
  useEffect(() => {
    const q = query(
      collection(db, 'conversations'),
      where('memberIds', 'array-contains', currentUser.uid),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ConversationItem, 'id'>) }))
          .sort((a, b) => (b.lastMessageAt?.toMillis() || 0) - (a.lastMessageAt?.toMillis() || 0));
        setConversations(list);
      },
      (err) => {
        console.error('Conversation listener error:', err);
      }
    );
    return unsub;
  }, [currentUser.uid]);

  useEffect(() => {
    if (initialConvId) setSelectedConvId(initialConvId);
  }, [initialConvId]);

  // Cache peer profiles lazily
  useEffect(() => {
    const needed = new Set<string>(acceptedPeerIds);
    conversations.forEach((c) => c.memberIds.forEach((id) => needed.add(id)));
    needed.delete(currentUser.uid);

    needed.forEach((uid) => {
      if (!peerProfiles[uid]) {
        void fetchUserProfile(uid).then((p) => {
          if (p) setPeerProfiles((prev) => ({ ...prev, [uid]: p }));
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, connections]);

  const activeConv = conversations.find((c) => c.id === selectedConvId) || null;

  // Paginated real-time listener on latest 30 messages of selected conversation
  useEffect(() => {
    if (!selectedConvId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'conversations', selectedConvId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const ordered = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MessageItem, 'id'>) }))
          .reverse();
        setMessages(ordered);
        setOldestDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
        setHasMoreOlder(snap.docs.length === 30);
        if (activeConv?.unreadBy?.includes(currentUser.uid)) {
          void markConversationRead(selectedConvId, currentUser.uid);
        }
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      },
      (err) => {
        console.error('Messages listener error:', err);
      }
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConvId, currentUser.uid]);

  const handleLoadOlder = async () => {
    if (!selectedConvId || !oldestDoc) return;
    setLoadingOlder(true);
    try {
      const res = await fetchOlderMessages(selectedConvId, oldestDoc, 30);
      setMessages((prev) => [...res.messages, ...prev]);
      setOldestDoc(res.oldestDoc);
      setHasMoreOlder(res.hasMore);
    } catch {
      onNotify('Could not load older messages.', 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim()) return;
    if (!isEmailVerified) {
      onNotify('Verify your email to send messages.', 'error');
      return;
    }
    setSending(true);
    try {
      await sendMessage({ conversation: activeConv, sender: currentUser, text: draft });
      setDraft('');
    } catch {
      onNotify('Could not send message. Check connection or block status.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleSendImage = async (file: File) => {
    if (!activeConv) return;
    setUploadingImg(true);
    try {
      const res = await uploadImageToCloudinary(file, 'chat');
      await sendMessage({
        conversation: activeConv,
        sender: currentUser,
        text: '',
        imageUrl: res.secureUrl,
        imagePublicId: res.publicId,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Image upload failed.', 'error');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim() || groupSelectedMembers.length === 0) {
      onNotify('Enter a group name and select at least 1 connected student.', 'error');
      return;
    }
    setCreatingGroup(true);
    try {
      let iconUrl = '';
      let iconPublicId = '';
      if (groupIconFile) {
        const res = await uploadImageToCloudinary(groupIconFile, 'chat');
        iconUrl = res.secureUrl;
        iconPublicId = res.publicId;
      }
      const created = await createGroupConversation({
        creatorId: currentUser.uid,
        name: groupName,
        memberIds: groupSelectedMembers,
        iconUrl,
        iconPublicId,
      });
      setShowNewGroup(false);
      setGroupName('');
      setGroupSelectedMembers([]);
      setGroupIconFile(null);
      setSelectedConvId(created.id);
      onNotify('Study group created!', 'success');
    } catch {
      onNotify('Could not create group chat.', 'error');
    } finally {
      setCreatingGroup(false);
    }
  };

  const getConvTitle = (c: ConversationItem): string => {
    if (c.type === 'group') return c.name || 'Study Group';
    const otherId = c.memberIds.find((id) => id !== currentUser.uid) || '';
    return peerProfiles[otherId]?.fullName || 'Student';
  };

  const getConvAvatar = (c: ConversationItem): string => {
    if (c.type === 'group') return c.iconUrl;
    const otherId = c.memberIds.find((id) => id !== currentUser.uid) || '';
    return peerProfiles[otherId]?.photoUrl || '';
  };

  const isDirectBlocked =
    activeConv?.type === 'direct' &&
    activeConv.memberIds.some((id) => id !== currentUser.uid && (blockedByMe.has(id) || blockedMe.has(id)));

  const isMuted = Boolean(activeConv?.mutedBy?.includes(currentUser.uid));
  const isGroupAdmin = Boolean(activeConv?.type === 'group' && activeConv.adminIds?.includes(currentUser.uid));

  return (
    <div className="bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-9.5rem)] min-h-[520px]">
      {/* Left Conversation List */}
      <div
        className={`md:col-span-4 border-r border-[#ECEEF2] dark:border-[#1C2330] flex flex-col min-h-0 ${
          selectedConvId ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-[#ECEEF2] dark:border-[#1C2330] flex items-center justify-between">
          <h2 className="font-display text-lg font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">Messages</h2>
          <button
            onClick={() => setShowNewGroup(true)}
            className="px-3 py-1.5 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] rounded-xl inline-flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Group
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#ECEEF2] dark:divide-[#1C2330]">
          {conversations.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="font-display text-sm font-bold text-[#0D1117] dark:text-[#F0F3F8]">No conversations yet.</p>
              <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] leading-relaxed">
                Accept a friend request in Notifications to unlock 1-to-1 DMs or start a study group.
              </p>
            </div>
          ) : (
            conversations.map((conv) => {
              const unread = conv.unreadBy?.includes(currentUser.uid) && conv.id !== selectedConvId;
              const muted = conv.mutedBy?.includes(currentUser.uid);
              return (
                <button
                  key={conv.id}
                  onClick={() => setSelectedConvId(conv.id)}
                  className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors ${
                    conv.id === selectedConvId
                      ? 'bg-[#F4F5F8] dark:bg-[#19202D]'
                      : 'hover:bg-[#F6F7F9] dark:hover:bg-[#161D2A]'
                  }`}
                >
                  <Avatar src={getConvAvatar(conv)} name={getConvTitle(conv)} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-sm truncate ${unread ? 'font-bold text-[#0D1117] dark:text-white' : 'font-semibold text-[#0D1117] dark:text-[#E2E8F0]'}`}>
                        {getConvTitle(conv)}
                      </span>
                      <span className="text-[11px] font-mono text-[#8B95A7] shrink-0">
                        {formatRelativeTime(conv.lastMessageAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <span className="text-xs text-[#5B6472] dark:text-[#8B95A7] truncate">
                        {conv.lastMessageText || 'Start chatting...'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {muted && <BellOff className="w-3 h-3 text-[#8B95A7]" />}
                        {unread && (
                          <span className="w-2 h-2 rounded-full bg-[#2554E8] dark:bg-[#608BFF]" aria-label="Unread messages" />
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Active Thread */}
      <div
        className={`md:col-span-8 flex flex-col min-h-0 ${
          !selectedConvId ? 'hidden md:flex' : 'flex'
        }`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2.5 bg-[#F6F7F9]/50 dark:bg-[#0D121B]/40">
            <div className="w-12 h-12 rounded-2xl bg-[#F4F5F8] dark:bg-[#19202D] text-[#8B95A7] flex items-center justify-center border border-[#E5E7EC] dark:border-[#1F2633]">
              <Users className="w-5 h-5" />
            </div>
            <h3 className="font-display text-base font-bold text-[#0D1117] dark:text-[#F0F3F8]">Select a conversation</h3>
            <p className="text-xs text-[#5B6472] dark:text-[#8B95A7] max-w-xs leading-relaxed">
              Direct messages are unlocked for accepted connections. Groups support up to 25 study partners.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="p-3.5 sm:p-4 border-b border-[#ECEEF2] dark:border-[#1C2330] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  onClick={() => setSelectedConvId(null)}
                  className="md:hidden p-1.5 -ml-1 rounded-xl text-[#5B6472] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D]"
                  aria-label="Back to conversations"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <Avatar src={getConvAvatar(activeConv)} name={getConvTitle(activeConv)} size="sm" />
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold text-[#0D1117] dark:text-[#F0F3F8] truncate">
                    {getConvTitle(activeConv)}
                  </h3>
                  <p className="text-xs text-[#8B95A7]">
                    {activeConv.type === 'group' ? `${activeConv.memberIds.length} members` : 'Direct message'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => void toggleMuteConversation(activeConv.id, currentUser.uid, isMuted)}
                  className="p-2 rounded-xl text-[#5B6472] dark:text-[#8B95A7] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] transition-colors"
                  title={isMuted ? 'Unmute conversation' : 'Mute conversation'}
                >
                  {isMuted ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                </button>
                {activeConv.type === 'group' && (
                  <>
                    {isGroupAdmin && (
                      <button
                        onClick={() => setShowGroupSettings(true)}
                        className="p-2 rounded-xl text-[#5B6472] dark:text-[#8B95A7] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] transition-colors"
                        title="Manage group members"
                      >
                        <Settings className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        await leaveGroupConversation(activeConv.id, currentUser.uid);
                        setSelectedConvId(null);
                        onNotify('Left group chat.');
                      }}
                      className="p-2 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                      title="Leave group"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Message Feed */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-[#F6F7F9]/60 dark:bg-[#0D121B]/50">
              {hasMoreOlder && (
                <div className="flex justify-center pb-2">
                  <button
                    onClick={handleLoadOlder}
                    disabled={loadingOlder}
                    className="px-3.5 py-1.5 text-xs font-semibold text-[#2554E8] dark:text-[#608BFF] border border-[#E5E7EC] dark:border-[#242D3D] bg-white dark:bg-[#111620] rounded-xl hover:bg-[#F6F7F9] dark:hover:bg-[#19202D]"
                  >
                    {loadingOlder ? 'Loading...' : 'Load older messages'}
                  </button>
                </div>
              )}

              {messages.map((msg) => {
                const mine = msg.senderId === currentUser.uid;
                return (
                  <div key={msg.id} className={`flex ${mine ? 'justify-end' : 'justify-start'} group`}>
                    <div className={`max-w-[78%] sm:max-w-[68%] space-y-1 ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                      {!mine && (
                        <span className="text-[11px] font-medium text-[#5B6472] dark:text-[#8B95A7] px-1">
                          {msg.senderName}
                        </span>
                      )}
                      <div
                        className={`rounded-2xl px-4 py-2.5 text-sm space-y-2 ${
                          mine
                            ? 'bg-[#0D1117] text-white dark:bg-[#2554E8] rounded-br-md'
                            : 'bg-white dark:bg-[#19202D] border border-[#E5E7EC] dark:border-[#242D3D] text-[#0D1117] dark:text-[#F0F3F8] rounded-bl-md'
                        }`}
                      >
                        {msg.imageUrl && (
                          <button
                            type="button"
                            onClick={() => onOpenLightbox([msg.imageUrl], 0)}
                            className="block rounded-xl overflow-hidden"
                          >
                            <img
                              src={getCloudinaryUrl(msg.imageUrl, 'feed')}
                              alt="Chat attachment"
                              referrerPolicy="no-referrer"
                              className="max-h-60 object-cover rounded-xl"
                            />
                          </button>
                        )}
                        {msg.text && <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>}
                      </div>
                      <div className="flex items-center gap-2 px-1 text-[10px] text-[#8B95A7] font-mono">
                        <span>{formatRelativeTime(msg.createdAt)}</span>
                        {!mine && (
                          <button
                            onClick={() =>
                              onReport('message', msg.id, msg.senderId, msg.text || 'Image message')
                            }
                            className="opacity-0 group-hover:opacity-100 hover:text-red-500 transition-opacity inline-flex items-center gap-0.5"
                          >
                            <Flag className="w-2.5 h-2.5" /> report
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {/* Message Input */}
            {isDirectBlocked ? (
              <div className="p-4 border-t border-[#ECEEF2] dark:border-[#1C2330] text-center text-xs text-red-600 dark:text-red-400">
                Messaging is disabled because one of you has blocked the other.
              </div>
            ) : (
              <form
                onSubmit={handleSendText}
                className="p-3 sm:p-3.5 border-t border-[#ECEEF2] dark:border-[#1C2330] flex items-center gap-2 bg-white dark:bg-[#111620]"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleSendImage(f);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingImg || !isEmailVerified}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-10 h-10 rounded-xl border border-[#E5E7EC] dark:border-[#242D3D] text-[#5B6472] dark:text-[#8B95A7] hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] flex items-center justify-center shrink-0 disabled:opacity-50 transition-colors"
                  aria-label="Send image"
                >
                  {uploadingImg ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                </button>
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={2000}
                  disabled={!isEmailVerified}
                  placeholder={isEmailVerified ? 'Type a message...' : 'Verify your email to send messages'}
                  className="flex-1 px-4 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:ring-2 focus:ring-[#2554E8]/15 focus:border-[#2554E8] dark:focus:border-[#608BFF] disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim() || !isEmailVerified}
                  className="h-10 px-4 bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] disabled:opacity-45 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            )}
          </>
        )}
      </div>

      {/* Create Group Modal */}
      {showNewGroup && (
        <div
          className="fixed inset-0 z-50 bg-[#090C12]/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowNewGroup(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">Create Study Group</h3>
              <button
                onClick={() => setShowNewGroup(false)}
                className="p-1.5 rounded-xl text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGroup} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Group Name</label>
                <input
                  required
                  maxLength={80}
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. HSC Physics Mechanics Squad"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:border-[#2554E8] dark:focus:border-[#608BFF] focus:ring-2 focus:ring-[#2554E8]/15"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Group Icon (optional)</label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setGroupIconFile(e.target.files?.[0] || null)}
                  className="text-xs text-[#5B6472] dark:text-[#8B95A7]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">
                  Add Connected Students ({groupSelectedMembers.length} selected)
                </label>
                {acceptedPeerIds.length === 0 ? (
                  <p className="text-xs text-[#5B6472] dark:text-[#8B95A7]">
                    Search for students in the Feed and connect with them first to invite them.
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto divide-y divide-[#ECEEF2] dark:divide-[#1C2330] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl">
                    {acceptedPeerIds.map((uid) => {
                      const p = peerProfiles[uid];
                      const selected = groupSelectedMembers.includes(uid);
                      return (
                        <button
                          type="button"
                          key={uid}
                          onClick={() =>
                            setGroupSelectedMembers((prev) =>
                              selected ? prev.filter((id) => id !== uid) : [...prev, uid]
                            )
                          }
                          className={`w-full p-2.5 flex items-center justify-between text-left text-sm transition-colors ${
                            selected ? 'bg-[#EEF2FE] dark:bg-[#18223A]/60' : 'hover:bg-[#F6F7F9] dark:hover:bg-[#19202D]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Avatar src={p?.photoUrl} name={p?.fullName || 'Student'} size="xs" />
                            <span className="font-medium text-[#0D1117] dark:text-[#F0F3F8]">{p?.fullName || uid}</span>
                          </div>
                          <span className={`text-xs font-semibold ${selected ? 'text-[#2554E8] dark:text-[#608BFF]' : 'text-[#8B95A7]'}`}>
                            {selected ? 'Added' : 'Add'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowNewGroup(false)}
                  className="px-4 py-2 text-xs font-medium text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingGroup}
                  className="px-4 py-2 text-xs font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] disabled:opacity-50 rounded-xl transition-colors"
                >
                  {creatingGroup ? 'Creating...' : 'Create Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Group Settings Modal */}
      {showGroupSettings && activeConv && isGroupAdmin && (
        <div
          className="fixed inset-0 z-50 bg-[#090C12]/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGroupSettings(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">Manage Group</h3>
              <button
                onClick={() => setShowGroupSettings(false)}
                className="p-1.5 rounded-xl text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1 max-h-64 overflow-y-auto divide-y divide-[#ECEEF2] dark:divide-[#1C2330]">
              {activeConv.memberIds.map((uid) => {
                const p = peerProfiles[uid] || (uid === currentUser.uid ? currentUser : undefined);
                return (
                  <div key={uid} className="py-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Avatar src={p?.photoUrl} name={p?.fullName || 'Member'} size="sm" />
                      <span className="text-sm font-medium text-[#0D1117] dark:text-[#F0F3F8]">
                        {p?.fullName || uid} {uid === currentUser.uid ? '(You)' : ''}
                      </span>
                    </div>
                    {uid !== currentUser.uid && (
                      <button
                        onClick={async () => {
                          await updateGroupMembers(
                            activeConv.id,
                            activeConv.memberIds.filter((id) => id !== uid)
                          );
                          onNotify('Member removed.');
                        }}
                        className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline inline-flex items-center gap-1"
                      >
                        <UserMinus className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </div>
                );
              })}
              {acceptedPeerIds
                .filter((uid) => !activeConv.memberIds.includes(uid))
                .map((uid) => {
                  const p = peerProfiles[uid];
                  return (
                    <div key={uid} className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Avatar src={p?.photoUrl} name={p?.fullName || 'Student'} size="sm" />
                        <span className="text-sm text-[#5B6472] dark:text-[#8B95A7]">{p?.fullName || uid}</span>
                      </div>
                      <button
                        onClick={async () => {
                          await updateGroupMembers(activeConv.id, [...activeConv.memberIds, uid]);
                          onNotify('Member added.');
                        }}
                        className="text-xs font-semibold text-[#2554E8] dark:text-[#608BFF] hover:underline inline-flex items-center gap-1"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Add
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
