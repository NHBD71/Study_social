import { useState, useMemo, useRef } from 'react';
import { X, ImagePlus, Loader2, AlertCircle, Trash2, Lightbulb } from 'lucide-react';
import { uploadImageToCloudinary, validateImageFile, getCloudinaryUrl } from '../lib/cloudinary';
import { createPost } from '../lib/firestoreService';
import { getFriendlyErrorMessage } from '../lib/firebase';
import { STUDY_LEVELS, SUBJECTS, type PostItem, type StudyLevel, type UserProfile } from '../types';

export function PostComposer({
  author,
  existingPosts,
  onClose,
  onCreated,
}: {
  author: UserProfile;
  existingPosts: PostItem[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [subject, setSubject] = useState<string>('Physics');
  const [level, setLevel] = useState<StudyLevel>('HSC');
  const [images, setImages] = useState<{ secureUrl: string; publicId: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // Duplicate / similar problem hint
  const similarPosts = useMemo(() => {
    const words = title
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    if (words.length === 0) return [];
    return existingPosts
      .filter((p) => {
        const hay = `${p.title} ${p.subject}`.toLowerCase();
        return words.some((w) => hay.includes(w));
      })
      .slice(0, 3);
  }, [title, existingPosts]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setError('');

    const remaining = 4 - images.length;
    if (remaining <= 0) {
      setError('You can attach up to 4 images per post.');
      return;
    }

    const toUpload = files.slice(0, remaining);
    for (const file of toUpload) {
      const err = validateImageFile(file);
      if (err) {
        setError(err);
        return;
      }
    }

    setUploading(true);
    try {
      const uploaded: { secureUrl: string; publicId: string }[] = [];
      for (const file of toUpload) {
        setUploadProgress(0);
        const res = await uploadImageToCloudinary(file, 'posts', setUploadProgress);
        uploaded.push({ secureUrl: res.secureUrl, publicId: res.publicId });
      }
      setImages((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setUploading(false);
      setUploadProgress(0);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (title.trim().length < 4) {
      setError('Please enter a short descriptive title (at least 4 characters).');
      return;
    }
    if (content.trim().length < 8) {
      setError('Please explain what you tried or where you are stuck (at least 8 characters).');
      return;
    }

    setSubmitting(true);
    try {
      await createPost({
        author,
        title,
        content,
        subject,
        level,
        images: images.map((i) => i.secureUrl),
        imagePublicIds: images.map((i) => i.publicId),
      });
      await onCreated();
      onClose();
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#090C12]/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-white dark:bg-[#111620] border border-[#E5E7EC] dark:border-[#1F2633] rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#ECEEF2] dark:border-[#1C2330] pb-4">
          <h2 className="font-display text-lg font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">Ask a Study Problem</h2>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] transition-colors"
            aria-label="Close composer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Subject</label>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] focus:outline-none focus:ring-2 focus:ring-[#2554E8]/15 focus:border-[#2554E8] dark:focus:border-[#608BFF]"
              >
                {SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Academic Level</label>
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value as StudyLevel)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] focus:outline-none focus:ring-2 focus:ring-[#2554E8]/15 focus:border-[#2554E8] dark:focus:border-[#608BFF]"
              >
                {STUDY_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Problem Title</label>
            <input
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Finding maximum height of a projectile launched at 40°"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:ring-2 focus:ring-[#2554E8]/15 focus:border-[#2554E8] dark:focus:border-[#608BFF]"
            />
          </div>

          {/* Duplicate / similar post hint */}
          {similarPosts.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#EEF2FE]/70 dark:bg-[#18223A]/50 border border-[#C7D7FE] dark:border-[#273A66] space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2554E8] dark:text-[#608BFF]">
                <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                Similar questions already posted:
              </div>
              <ul className="space-y-1 text-xs text-[#3E4654] dark:text-[#C5CDDB]">
                {similarPosts.map((p) => (
                  <li key={p.id} className="truncate">
                    <span className="font-semibold">{p.title}</span>{' '}
                    <span className="text-[#8B95A7]">
                      · {p.subject} · {p.status}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">Problem Details & Your Attempt</label>
            <textarea
              required
              rows={5}
              maxLength={4000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write the full question, equations, code snippet, or steps you already tried..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F6F7F9] dark:bg-[#0D121B] border border-[#E5E7EC] dark:border-[#242D3D] rounded-xl text-[#0D1117] dark:text-[#F0F3F8] placeholder:text-[#8B95A7] focus:outline-none focus:ring-2 focus:ring-[#2554E8]/15 focus:border-[#2554E8] dark:focus:border-[#608BFF] resize-y"
            />
          </div>

          {/* Cloudinary Image Attachments */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0]">
                Attachments ({images.length}/4) · JPG, PNG, WebP up to 5 MB
              </span>
            </div>

            {images.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {images.map((img, idx) => (
                  <div key={img.publicId} className="relative group aspect-[4/3] rounded-xl overflow-hidden border border-[#E5E7EC] dark:border-[#242D3D] bg-[#F4F5F8] dark:bg-[#19202D]">
                    <img
                      src={getCloudinaryUrl(img.secureUrl, 'thumb')}
                      alt={`Attachment ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-lg bg-[#0D1117]/80 text-white flex items-center justify-center opacity-90 hover:bg-red-600 transition-colors"
                      aria-label="Remove image"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />

            <button
              type="button"
              disabled={uploading || images.length >= 4}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0D1117] dark:text-[#E2E8F0] border border-[#E5E7EC] dark:border-[#242D3D] hover:bg-[#F6F7F9] dark:hover:bg-[#19202D] disabled:opacity-50 rounded-xl transition-colors"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Uploading ({uploadProgress}%)
                </>
              ) : (
                <>
                  <ImagePlus className="w-4 h-4" />
                  Add Problem Photos
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#ECEEF2] dark:border-[#1C2330]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-[#5B6472] dark:text-[#9AA3B5] hover:bg-[#F4F5F8] dark:hover:bg-[#19202D] rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploading}
              className="px-5 py-2 text-sm font-semibold bg-[#0D1117] hover:bg-[#1E2634] text-white dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] disabled:opacity-50 rounded-xl transition-colors flex items-center gap-2"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Publish Problem
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
