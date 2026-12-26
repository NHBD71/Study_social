import { useState, useEffect } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { Check, Loader2, AlertCircle, Moon, Sun, ArrowRight, BookOpen } from 'lucide-react';
import { auth, getFriendlyErrorMessage } from '../lib/firebase';
import { checkUsernameAvailable, createStudentAccountDocs } from '../lib/firestoreService';
import { APP_ASSETS } from '../config';
import { isValidUsernameFormat, normalizeUsername } from '../types';

type AuthMode = 'login' | 'signup' | 'reset';

export function AuthScreen({
  dark,
  onToggleTheme,
  onComplete,
}: {
  dark: boolean;
  onToggleTheme: () => void;
  onComplete?: () => void;
}) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Debounced username uniqueness check against Firestore /usernames/{username}
  useEffect(() => {
    if (mode !== 'signup') return;
    const clean = normalizeUsername(username);
    if (!clean) {
      setUsernameStatus('idle');
      return;
    }
    if (!isValidUsernameFormat(clean)) {
      setUsernameStatus('invalid');
      return;
    }
    setUsernameStatus('checking');
    const timer = setTimeout(async () => {
      try {
        const available = await checkUsernameAvailable(clean);
        setUsernameStatus(available ? 'available' : 'taken');
      } catch {
        setUsernameStatus('idle');
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [username, mode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);

    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, email.trim());
        setNotice('Password reset link sent. Please check your inbox and spam folder.');
        setSubmitting(false);
        return;
      }

      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
        onComplete?.();
        return;
      }

      // Sign up with transaction-safe username reservation
      const cleanName = fullName.trim();
      const cleanUsername = normalizeUsername(username);
      if (cleanName.length < 2) {
        throw new Error('Please enter your full name (at least 2 characters).');
      }
      if (!isValidUsernameFormat(cleanUsername)) {
        throw new Error('Username must be 3–30 characters using lowercase letters, numbers, dots, or underscores.');
      }
      const available = await checkUsernameAvailable(cleanUsername);
      if (!available) {
        setUsernameStatus('taken');
        throw new Error('That username is already taken. Please choose another.');
      }

      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await createStudentAccountDocs({
        uid: cred.user.uid,
        fullName: cleanName,
        username: cleanUsername,
        email: email.trim(),
      });
      await sendEmailVerification(cred.user);
      setNotice('Account created! We sent a verification link to your email.');
      onComplete?.();
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#090C12] text-[#0D1117] dark:text-[#F0F3F8] grid lg:grid-cols-12 items-stretch">
      {/* Left Editorial Hero Column */}
      <div className="hidden lg:flex lg:col-span-7 relative overflow-hidden bg-[#0D1117]">
        <img
          src={APP_ASSETS.heroStudy}
          alt="Students collaborating over notebooks and laptops in a sunlit library"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-90"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090C12]/95 via-[#090C12]/45 to-[#090C12]/25" />

        <div className="relative z-10 flex flex-col justify-between p-12 xl:p-16 w-full">
          <div className="flex items-center gap-2.5 text-white">
            <span className="w-8 h-8 rounded-lg bg-white text-[#0D1117] inline-flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </span>
            <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">StudyLoop</span>
          </div>

          <div className="max-w-xl space-y-6">
            <h1 className="font-display text-4xl xl:text-[3.35rem] font-bold tracking-[-0.025em] text-white leading-[1.08] [text-wrap:balance]">
              Ask better questions. Solve problems together.
            </h1>
            <p className="text-[15px] text-slate-200/90 leading-relaxed max-w-lg">
              A focused peer-learning network for SSC, HSC, and University students to share worked solutions, connect with study partners, and build verified academic reputations.
            </p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-300 pt-4 border-t border-white/15">
              <span>Threaded solutions</span>
              <span aria-hidden="true">·</span>
              <span>Verified student profiles</span>
              <span aria-hidden="true">·</span>
              <span>Direct & group study chat</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right Auth Form Column */}
      <div className="lg:col-span-5 flex flex-col justify-between p-6 sm:p-10 lg:p-12 bg-white dark:bg-[#0E131D] border-l border-[#E5E7EC] dark:border-[#1F2633]">
        <div className="flex items-center justify-between">
          <div className="flex lg:hidden items-center gap-2 text-[#0D1117] dark:text-white">
            <span className="w-7 h-7 rounded-lg bg-[#0D1117] dark:bg-white text-white dark:text-[#0D1117] inline-flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap">StudyLoop</span>
          </div>
          <div className="hidden lg:block" />
          <button
            onClick={onToggleTheme}
            className="w-10 h-10 rounded-xl border border-[#E5E7EC] dark:border-[#1F2633] flex items-center justify-center text-[#5B6472] dark:text-[#8B95A7] hover:bg-[#F6F7F9] dark:hover:bg-[#171E2B] transition-colors"
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="w-full max-w-sm mx-auto my-8 space-y-6">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#0D1117] dark:text-[#F0F3F8]">
              {mode === 'login' ? 'Welcome back' : mode === 'signup' ? 'Create student account' : 'Reset password'}
            </h2>
            <p className="text-sm text-[#5B6472] dark:text-[#8B95A7]">
              {mode === 'login'
                ? 'Sign in to continue solving and collaborating.'
                : mode === 'signup'
                ? 'Reserve your unique username and join study groups.'
                : 'Enter your registered email to receive a reset link.'}
            </p>
          </div>

          {/* Segmented Switch */}
          {mode !== 'reset' && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#F2F4F7] dark:bg-[#171E2B] rounded-xl border border-[#E5E7EC]/60 dark:border-[#1F2633]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setNotice('');
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-all ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#0E131D] text-[#0D1117] dark:text-white shadow-xs'
                    : 'text-[#5B6472] dark:text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                  setNotice('');
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-all ${
                  mode === 'signup'
                    ? 'bg-white dark:bg-[#0E131D] text-[#0D1117] dark:text-white shadow-xs'
                    : 'text-[#5B6472] dark:text-[#8B95A7] hover:text-[#0D1117] dark:hover:text-white'
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Full Name</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Ayesha Rahman"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Unique Username</label>
                    {usernameStatus === 'checking' && (
                      <span className="text-xs text-slate-500 flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" /> Checking
                      </span>
                    )}
                    {usernameStatus === 'available' && (
                      <span className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <Check className="w-3 h-3" /> Available
                      </span>
                    )}
                    {usernameStatus === 'taken' && (
                      <span className="text-xs text-red-600 dark:text-red-400">Already taken</span>
                    )}
                    {usernameStatus === 'invalid' && (
                      <span className="text-xs text-amber-700 dark:text-amber-400">3–30 chars: a-z, 0-9, _ .</span>
                    )}
                  </div>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm">@</span>
                    <input
                      type="text"
                      required
                      maxLength={30}
                      value={username}
                      onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                      placeholder="ayesha_phys"
                      className="w-full pl-8 pr-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@gmail.com"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600"
              />
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setError('');
                        setNotice('');
                      }}
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600"
                />
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-300">
                {notice}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || (mode === 'signup' && usernameStatus === 'taken')}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0D1117] hover:bg-[#1E2634] dark:bg-white dark:hover:bg-slate-200 dark:text-[#0D1117] disabled:opacity-50 rounded-xl transition-colors flex items-center justify-center gap-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {mode === 'login' ? 'Signing in...' : mode === 'signup' ? 'Creating account...' : 'Sending link...'}
                </>
              ) : (
                <>
                  {mode === 'login' ? 'Sign In' : mode === 'signup' ? 'Create Account' : 'Send Reset Link'}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setNotice('');
                }}
                className="w-full py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                Back to Sign In
              </button>
            )}
          </form>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-500 text-center">
          Email verification is required before posting problems or messaging peers.
        </p>
      </div>
    </div>
  );
}
