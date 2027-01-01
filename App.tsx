
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { LxMark } from './components/LxMark';
import { flushSync } from 'react-dom';
import { Navigate, Routes, Route, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { supabase, storedSession } from './services/supabase';
import { api } from './services/api';
import { Profile, Question, TestSubmission } from './types';
import { ExamPaper, newExam, openExam, Report } from './services/examService';
import { fetchLessonsFor, MyTest, ReviewedQuestion } from './services/libraryService';
import { VideoItem } from './services/videoService';
import { WelcomeScreen } from './components/WelcomeScreen';
import { isFormDone, saveLeftOldForm, saveProfile, setFormDone } from './services/profileService';
import { flushWatch, forgetOnPhone } from './services/historyService';
import { HomeScreen } from './components/HomeScreen';
import { NoInternetScreen } from './components/NoInternetScreen'; // Import
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Loader2, Moon, Sun, UserRound } from 'lucide-react';
import { useStatusBar } from './hooks/useStatusBar';
import { useOnlineStatus } from './hooks/useOnlineStatus'; // Import Hook
import { afterSlide, slidePage, SlideDirection } from './utils/pageSlide';
import { setAppBack } from './utils/backStack';
import { appReady } from './utils/nativeApp';
import { bootDone, bringLetters } from './utils/boot';
import { later, loadTheRest } from './components/Later';
import { FeedCurtain } from './components/FeedCurtain';
import { setScene } from './utils/scene';
import { setStudent, useHasNoTests } from './utils/student';
import { NoTestsYet, TestsOfClass } from './components/NoTestsYet';

// The most used ones first: this is also the order in which they come in the background
const YouTubeHome = later(() => import('./components/YouTubeHome').then(m => m.YouTubeHome));
const PracticeScreen = later(() => import('./components/PracticeScreen').then(m => m.PracticeScreen));
const TestInterface = later(() => import('./components/TestInterface').then(m => m.TestInterface));
const ProfilePage = later(() => import('./components/ProfileForm').then(m => m.ProfilePage));
const FirstForm = later(() => import('./components/FirstForm').then(m => m.FirstForm));
const ListCard = later(() => import('./components/HomeFeed').then(m => m.ListCard));
const AllTests = later(() => import('./components/AllTests').then(m => m.AllTests));
const ExamTest = later(() => import('./components/ExamTest').then(m => m.ExamTest));
const TestReport = later(() => import('./components/TestReport').then(m => m.TestReport));
const TestReview = later(() => import('./components/TestReview').then(m => m.TestReview));
const StudyDashboard = later(() => import('./components/StudyDashboard').then(m => m.StudyDashboard));
const InfinityPracticeModal = later(() => import('./components/InfinityPracticeModal').then(m => m.InfinityPracticeModal), 'sheet');
const InfinityTestScreen = later(() => import('./components/InfinityTestScreen').then(m => m.InfinityTestScreen));
const PYQDashboard = later(() => import('./components/PYQDashboard').then(m => m.PYQDashboard), 'sheet');
const PYQSubjectiveScreen = later(() => import('./components/PYQSubjectiveScreen').then(m => m.PYQSubjectiveScreen));
const ShortsScreen = later(() => import('./components/ShortsScreen').then(m => m.ShortsScreen));
const RewardsScreen = later(() => import('./components/RewardsScreen').then(m => m.RewardsScreen));
const KhazanaScreen = later(() => import('./components/KhazanaScreen').then(m => m.KhazanaScreen));
const AchievementsModal = later(() => import('./components/AchievementsModal').then(m => m.AchievementsModal), 'sheet');

const LearnixLogo = () => (
  <div className="flex items-center gap-2 select-none shrink-0">
      {/* Icon: Black box (light) / White box (dark) - Tilted Left */}
      <div className="transform -rotate-6 transition-transform">
        <div className="w-9 h-9 bg-black dark:bg-white rounded-xl flex items-center justify-center shadow-lg shadow-black/10 dark:shadow-white/5 shrink-0">
            <LxMark className="w-6 text-white dark:text-black" />
        </div>
      </div>
      
      {/* Text: Smooth Gradient Fade */}
      <div className="font-black text-xl tracking-tighter shrink-0">
          <span className="bg-clip-text text-transparent bg-gradient-to-r from-black via-blue-800 to-blue-500 dark:from-white dark:via-blue-200 dark:to-blue-400">
            LEARNIX
          </span>
      </div>
  </div>
);

// Full Page Coming Soon
const FullPageComingSoon = ({ onClose, title, profile }: { onClose: () => void, title: string, profile: Profile | null }) => {
  return (
  <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 font-sans animate-fade-in transition-colors duration-300">
    <div className="sticky top-0 z-50 px-5 pb-2 pt-safe-header bg-white dark:bg-slate-950 flex justify-between items-center border-b border-slate-200 dark:border-slate-800 shadow-sm transition-all">
        <div className="flex items-center gap-3">
            <button onClick={onClose} className="p-2 -ml-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-900 text-slate-500 dark:text-slate-400 transition-colors active:scale-95">
                <ArrowLeft size={20} />
            </button>
            <h2 className="text-xl font-black text-slate-900 dark:text-white tracking-tight truncate max-w-[200px]">{title}</h2>
        </div>
        <div className="flex items-center gap-1 text-brand-500 dark:text-brand-400 font-black">
             <i className="fa-solid fa-bolt text-xs"></i>
             <span>{profile?.weekly_xp || 0}</span>
        </div>
    </div>
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center overflow-y-auto">
        <div className="w-32 h-32 bg-white dark:bg-slate-900 rounded-full flex items-center justify-center mb-6 animate-bounce shadow-xl border border-slate-200 dark:border-slate-800">
            <i className="fa-solid fa-rocket text-6xl text-brand-500"></i>
        </div>
        <h3 className="text-2xl font-black text-slate-900 dark:text-white mb-2">Coming Soon</h3>
        <p className="text-slate-500 dark:text-slate-400 max-w-xs mx-auto mb-10 leading-relaxed font-medium">
            We are crafting the <strong>{title}</strong> module for the Class of 2026. Excellence takes time.
        </p>
        <button onClick={onClose} className="bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 px-8 py-4 rounded-xl font-bold shadow-lg hover:scale-105 transition-transform w-full max-w-xs">
            Go Back
        </button>
    </div>
  </div>
)};

// Subject Icon Helper
const SubjectIcon = ({ subject }: { subject: string }) => {
  const map: any = {
    'Physics': { icon: 'fa-atom', color: 'text-blue-500 dark:text-blue-400', bg: 'bg-blue-50 dark:bg-blue-950/30' },
    'Chemistry': { icon: 'fa-flask', color: 'text-teal-500 dark:text-teal-400', bg: 'bg-teal-50 dark:bg-teal-950/30' },
    'Maths': { icon: 'fa-calculator', color: 'text-indigo-500 dark:text-indigo-400', bg: 'bg-indigo-50 dark:bg-indigo-950/30' },
    'Biology': { icon: 'fa-dna', color: 'text-rose-500 dark:text-rose-400', bg: 'bg-rose-50 dark:bg-rose-950/30' },
    'Hindi': { icon: 'fa-om', color: 'text-orange-500 dark:text-orange-400', bg: 'bg-orange-50 dark:bg-orange-950/30' },
    'English': { icon: 'fa-font', color: 'text-violet-500 dark:text-violet-400', bg: 'bg-violet-50 dark:bg-violet-950/30' },
  };
  const style = map[subject] || { icon: 'fa-book', color: 'text-slate-500 dark:text-slate-400', bg: 'bg-slate-100 dark:bg-slate-900' };
  return (
    <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${style.bg} mb-2 shadow-sm border border-slate-200 dark:border-slate-800`}>
        <i className={`fa-solid ${style.icon} text-2xl ${style.color}`}></i>
    </div>
  );
};

// Exam Screen
const ExamScreen = ({ showCS, profile, navigate }: { showCS: () => void, profile: Profile | null, navigate: any }) => {
    return (
        <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 transition-colors duration-300">
            <div className="sticky top-0 z-50 px-5 pb-2 pt-safe-header bg-white dark:bg-slate-950 flex justify-between items-center border-b border-slate-200 dark:border-slate-800 shadow-sm transition-all">
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors p-1 -ml-1 rounded-full active:bg-slate-100 dark:active:bg-slate-900">
                        <i className="fa-solid fa-chevron-left text-lg"></i>
                    </button>
                    <h2 className="text-xl font-black text-slate-900 dark:text-white">Live Exam</h2>
                </div>
                <div className="flex items-center gap-3 ml-auto">
                    <div className="flex items-center gap-1 text-brand-500 dark:text-brand-400 font-black">
                        <i className="fa-solid fa-bolt text-xs"></i>
                        <span>{profile?.weekly_xp || 0}</span>
                    </div>
                </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5 pb-[calc(5rem+env(safe-area-inset-bottom))] animate-slide-up">
                <div onClick={showCS} className="bg-white dark:bg-slate-900 p-6 rounded-3xl border-l-4 border-l-purple-500 cursor-pointer shadow-sm hover:shadow-md dark:shadow-none hover:bg-slate-50 dark:hover:bg-slate-800 transition relative overflow-hidden mb-4 border border-slate-200 dark:border-slate-800 group">
                    <div className="absolute right-0 top-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
                        <i className="fa-solid fa-clock text-6xl text-purple-400"></i>
                    </div>
                    <div className="relative z-10">
                        <div className="flex justify-between items-start mb-2">
                            <span className="bg-purple-100 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border border-purple-200 dark:border-purple-500/20">Scheduled</span>
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">BSEB Physics Mega Mock</h3>
                        <p className="text-slate-500 dark:text-slate-400 text-xs mb-4">Full Syllabus • 3 Hours</p>
                        <button className="bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 px-4 py-2 rounded-xl text-xs font-bold shadow-md">Register Now</button>
                    </div>
                </div>
            </div>
        </div>
    );
};

// Result Screen
const ResultScreen = ({ stats, homeLabel, onHome, onVideo }: { stats: any, homeLabel: string, onHome: () => void, onVideo: (id: string) => void }) => {
    const review: ReviewedQuestion[] = stats?.review || [];
    const [isReviewOpen, setIsReviewOpen] = useState(false);
    const [lessons, setLessons] = useState<VideoItem[]>([]);
    useEffect(() => {
        const wrong = new Map<string, number>();
        review.forEach(q => { if (q.is_correct === false && q.chapter_name_en) wrong.set(q.chapter_name_en, (wrong.get(q.chapter_name_en) || 0) + 1); });
        if (!wrong.size) return;
        let isMounted = true;
        fetchLessonsFor([...wrong].sort((a, b) => b[1] - a[1]).map(([chapter]) => chapter)).then(found => { if (isMounted) setLessons(found); }, () => {});
        return () => { isMounted = false; };
    }, [stats]);

    if(!stats) return <div className="h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-400">Loading Result...</div>;
    const score = stats.correct * 1; 
    return (
        <div className="h-[100dvh] overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6 animate-slide-up pb-[calc(5rem+env(safe-area-inset-bottom))] flex flex-col items-center text-center transition-colors duration-300">
            <div className="mt-auto w-20 h-20 shrink-0 bg-brand-50 dark:bg-brand-500/10 rounded-full flex items-center justify-center mb-6 border border-brand-100 dark:border-brand-500/20">
                <i className="fa-solid fa-trophy text-4xl text-brand-600 dark:text-brand-500"></i>
            </div>
            <h2 className="text-3xl font-black text-slate-900 dark:text-white mb-2">Test Completed</h2>
            <p className="text-slate-500 dark:text-slate-400 font-medium mb-8">Great job! Here is your performance.</p>
            
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 w-full mb-8 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="text-6xl font-black mb-2 text-brand-500 dark:text-brand-400">{score}</div>
                <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-6">Total Score</div>
                
                <div className="grid grid-cols-2 gap-4 w-full">
                    <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-100 dark:border-slate-800"><p className="text-2xl font-black text-emerald-500 dark:text-emerald-400">{stats.correct}</p><p className="text-[10px] uppercase font-bold text-slate-500">Correct</p></div>
                    <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-100 dark:border-slate-800"><p className="text-2xl font-black text-rose-500 dark:text-rose-400">{stats.wrong}</p><p className="text-[10px] uppercase font-bold text-slate-500">Wrong</p></div>
                </div>
            </div>
            
            <button onClick={onHome} className="w-full py-4 bg-brand-600 text-white font-bold rounded-xl shadow-lg hover:scale-[1.02] transition-transform shadow-brand-900/20">{homeLabel}</button>
            {review.length > 0 && (
                <button onClick={() => setIsReviewOpen(!isReviewOpen)} aria-expanded={isReviewOpen} className="w-full mt-3 py-4 shrink-0 font-bold rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                    {isReviewOpen ? 'Hide answers' : 'Check your answers'}
                </button>
            )}
            {lessons.length > 0 && (
                <section className="w-full mt-8 text-left text-slate-900 dark:text-white">
                    <h3 className="mb-3 text-lg font-bold">Learn what went wrong</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {lessons.map(video => <ListCard key={video.id} video={video} onSelect={() => onVideo(video.id)} />)}
                    </div>
                </section>
            )}
            {isReviewOpen && <div className="w-full mt-8"><TestReview questions={review} /></div>}
            <div className="mb-auto" />
        </div>
    );
};

// NavIcon Component
const NavIcon = ({ icon, label, target, isActive, navigate, svgIcon, onCustomClick }: { icon: string, label: string, target: string, isActive: boolean, navigate: any, svgIcon?: React.ReactNode, onCustomClick?: () => void }) => (
    <button onClick={onCustomClick || (() => navigate(target))} className={`flex flex-col items-center justify-center w-16 transition-all select-none ${isActive ? 'text-brand-600 dark:text-brand-400' : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'}`}>
        <div className="h-[18px] flex items-center justify-center">
            {svgIcon ? svgIcon : <i className={`fa-solid ${icon} text-[17px]`}></i>}
        </div>
        <span className="text-cap text-[10px] font-bold tracking-tight leading-none mt-0.5">{label}</span>
        <div className={`w-1 h-1 rounded-full mt-[2px] transition-opacity ${isActive ? 'bg-brand-600 dark:bg-brand-400 opacity-100' : 'opacity-0'}`}></div>
    </button>
);

// --- Main App Component ---
export default function App() {
  const [session, setSession] = useState<any>(storedSession);
  const [isAppInitializing, setIsAppInitializing] = useState(() => !storedSession());
  const isOnline = useOnlineStatus(); // Track online status
  
  // Theme State - System Default
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const savedTheme = localStorage.getItem('raftaar-theme');
    if (savedTheme === 'light' || savedTheme === 'dark') return savedTheme;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      const savedTheme = localStorage.getItem('raftaar-theme');
      if (!savedTheme) {
        setTheme(e.matches ? 'dark' : 'light');
      }
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  const [userProfile, setUserProfile] = useState<Profile | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  const [curtain, setCurtain] = useState<{ classLevel: string; medium: string } | null>(null); // over Home, once after the first form
  const [activeTestQuestions, setActiveTestQuestions] = useState<Question[]>([]);
  const [activeSubject, setActiveSubject] = useState<string>('');
  const [testStats, setTestStats] = useState<any>(null);
  const [paper, setPaper] = useState<ExamPaper | null>(null);
  const [report, setReport] = useState<{ report: Report; questions?: ReviewedQuestion[]; from: string } | null>(null);
  const testsFrom = useRef('/all-tests'); // where the test was started: All Tests or the Dashboard
  const [comingSoonTitle, setComingSoonTitle] = useState('');
  const hasNoTests = useHasNoTests();
  
  // Infinity Practice State
  const [isInfinityOpen, setInfinityOpen] = useState(false);
  const [infinityConfig, setInfinityConfig] = useState<{subject: string, chapters: string[]} | null>(null);
  const [infinityInstantOpen, setInfinityInstantOpen] = useState(false);
  
  // PYQ Modal State
  const [isPYQOpen, setPYQOpen] = useState(false);
  const [pyqInitialTab, setPyqInitialTab] = useState<'objective' | 'subjective'>('objective');
  const [instantOpen, setInstantOpen] = useState(false); 
  
  // Achievements Modal State
  const [isAchievementsOpen, setAchievementsOpen] = useState(false);
  
  // Double Back to Exit State
  const [exitAttempted, setExitAttempted] = useState(false);

  const routerNavigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  // --- SCREEN HISTORY ---
  // Screens the user came through. Browser history is not used for this, see utils/backStack.ts.
  const trailRef = useRef<string[]>([]);

  const navigate = (to: string | -1, options?: { replace?: boolean; state?: any }) => {
    if (to === -1) return goBack();
    const nextPath = to.split('?')[0];
    const trail = trailRef.current;
    if (!options?.replace && nextPath !== location.pathname) trail.push(location.pathname + location.search);
    // Study is the first screen, and returning to an earlier screen drops the ones after it
    const earlier = nextPath === '/' ? 0 : trail.findIndex(path => path.split('?')[0] === nextPath);
    if (earlier >= 0) trail.length = Math.min(trail.length, earlier);
    routerNavigate(to, { ...options, replace: true });
  };

  const goBack = () => {
    const previous = trailRef.current[trailRef.current.length - 1] || '/';
    if (['/practice', '/dashboard', '/profile'].includes(location.pathname)) slideTo(previous, 'back', { replace: true });
    else navigate(previous, { replace: true });
  };

  // --- PAGE SLIDE NAVIGATION ---
  const contentRef = useRef<HTMLDivElement>(null);
  const homeScrollRef = useRef(0);

  const slideTo = (path: string, direction: SlideDirection, options?: { replace?: boolean }) => {
    if (direction === 'forward' && location.pathname === '/') {
      homeScrollRef.current = contentRef.current?.scrollTop || 0;
    }
    slidePage(direction, () => {
      flushSync(() => navigate(path, options));
      // Going back to Study returns to where the user left it
      if (contentRef.current) contentRef.current.scrollTop = path.split('?')[0] === '/' ? homeScrollRef.current : 0;
    });
  };

  const openDashboard = () => {
    if (location.pathname !== '/dashboard') slideTo('/dashboard', 'forward');
  };

  // --- 1. GLOBAL STATUS BAR MANAGEMENT ---
  useStatusBar(theme);

  // Once the first screen is there: the other screens, and YouTube's player for instant video loading
  const userId = session?.user?.id;
  useEffect(() => {
    if (!userId) return;
    const timer = window.setTimeout(async () => {
      await loadTheRest();
      import('./components/CustomVideoPlayer').then(m => m.loadYouTubeIframeApi(), () => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [userId]);

  // --- THEME MANAGEMENT ---
  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    root.style.colorScheme = theme;
    localStorage.setItem('raftaar-theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  };

  // --- PHONE BACK BUTTON ---
  // Used when no open screen or sheet handles the press itself
  useEffect(() => {
    setAppBack({
      goBack: () => {
        if (!session || !isOnline || location.pathname === '/') return false;
        goBack();
        return true;
      },
      onLeaving: setExitAttempted
    });
  });

  // The Android app shows its logo until the first screen is drawn
  useEffect(() => {
    if (isAppInitializing) return;
    appReady();
    bootDone();
    bringLetters();
  }, [isAppInitializing]);

  const [isBottomNavVisible, setIsBottomNavVisible] = useState(true);

  useEffect(() => {
    const handleNavVisible = (e: any) => {
      if (e.detail && typeof e.detail.visible === 'boolean') {
        setIsBottomNavVisible(e.detail.visible);
      }
    };
    window.addEventListener('app:nav-visible', handleNavVisible);
    return () => window.removeEventListener('app:nav-visible', handleNavVisible);
  }, []);

  useEffect(() => {
    setIsBottomNavVisible(true);
  }, [location.pathname]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session }, error }) => {
      // On a network error keep the saved login; a real logout arrives through onAuthStateChange
      if (!error) setSession(session);
      if (session?.user) {
         fetchProfile(session.user.id);
      }
      setIsAppInitializing(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session?.user) {
         fetchProfile(session.user.id);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const mode = searchParams.get('mode');
    setInfinityOpen(mode === 'infinity');
  }, [searchParams]);

  useEffect(() => {
    if (location.state && (location.state as any).returnTo === 'infinity') {
      setInfinityInstantOpen(true);
      if (!searchParams.get('mode')) setSearchParams({ mode: 'infinity' }, { replace: true });
      window.history.replaceState({}, document.title);
    } else {
      setInfinityInstantOpen(false);
    }
  }, [location, searchParams, setSearchParams]);

  useEffect(() => {
    if (location.state && (location.state as any).openPYQ) {
        const state = location.state as any;
        setPyqInitialTab(state.tab || 'objective');
        setInstantOpen(true); 
        setPYQOpen(true);
        window.history.replaceState({}, document.title);
    } else {
        setInstantOpen(false); 
    }
  }, [location]);

  const fetchProfile = async (userId: string) => {
    await saveLeftOldForm(userId);
    // Saving nothing makes the profile where it is missing
    const data = await api.getProfile(userId) || (await saveProfile({})).profile || null;
    await afterSlide();
    setProfileFailed(!data);
    if (!data) return;
    if (data.onboarding_done) setFormDone(userId);
    showProfile(data);
  };
  const showProfile = (profile: Profile | null) => {
    setStudent(profile);
    setUserProfile(profile);
  };

  const logout = async () => {
    flushWatch();
    await supabase.auth.signOut({ scope: 'local' }); // only this phone
    forgetOnPhone();
    showProfile(null);
    trailRef.current = [];
    routerNavigate('/', { replace: true });
  };

  const handleStartTest = async (subject: string, chapterEn: string) => {
    const qs = await api.getQuestionsByChapter(subject, chapterEn);
    if (qs.length > 0) {
      setActiveSubject(subject);
      setActiveTestQuestions(qs);
      slideTo('/test', 'forward');
    } else {
      setComingSoonTitle(`${subject} - ${chapterEn}`);
      navigate('/coming-soon');
    }
  };

  /** A test made from what the student watched or got wrong. Afterwards back to where it was started. */
  const startMyTest = async (test: MyTest) => {
    const open = openExam(session?.user?.id);
    if (open?.startedAt) { // one test at a time, its clock is running
      if (open.chapterId !== test.chapter_id) window.alert(`Finish your ${open.chapter} test first. Its clock is still running.`);
      showExam(open);
      return;
    }
    const made = await newExam(session.user.id, test).catch(() => null);
    if (!made) {
      window.alert('This test could not be opened. Please check your internet and try again.');
      return;
    }
    showExam(made);
  };
  const showExam = (exam: ExamPaper) => {
    if (location.pathname !== '/report') testsFrom.current = location.pathname;
    setPaper(exam);
    slideTo('/exam-test', 'forward');
  };
  const showReport = (done: Report, questions?: ReviewedQuestion[]) => {
    setReport({ report: done, questions, from: questions ? testsFrom.current : location.pathname });
    slideTo('/report', 'forward', questions && { replace: true });
  };

  const handleTestComplete = async (stats: any) => {
    const options = new Map<number, string | null>((stats.answers || []).map((a: any) => [a.id, a.option]));
    const review = activeTestQuestions.map(q => {
      const option = options.get(q.id) ?? null;
      return { ...q, chosen_option: option, is_correct: option ? option.toUpperCase() === (q.correct_option || '').toUpperCase() : null };
    });
    setTestStats({ ...stats, review: options.size ? review : [] });
    if (session?.user?.id) {
        const submission: TestSubmission = {
            userId: session.user.id,
            subject: activeSubject || 'Practice',
            testType: 'Practice',
            totalQuestions: stats.correct + stats.wrong + stats.skipped,
            correct: stats.correct,
            wrong: stats.wrong,
            skipped: stats.skipped,
            timeTaken: stats.totalTime,
            date: new Date().toISOString(),
            answers: stats.answers
        };
        await api.submitTestResult(submission);
        await fetchProfile(session.user.id); 
    }
    navigate('/results', { replace: true });
  };

  const handleInfinitySubjectUpdate = (sub: string | null) => {
      const newParams: any = { mode: 'infinity' };
      if (sub) newParams.subject = sub;
      setSearchParams(newParams, { replace: true });
  };

  // Google accounts answer the form first; the app opens when the database says it is complete
  const myProfile = userProfile && userProfile.id === session?.user?.id ? userProfile : null;
  const isGoogle = [session?.user?.app_metadata?.provider, ...(session?.user?.app_metadata?.providers || [])].includes('google');
  const isAsking = Boolean(session) && isGoogle && !myProfile?.onboarding_done && !isFormDone(session.user.id);
  // The posters go on from the login to the last question; WelcomeScreen switches them on itself
  useLayoutEffect(() => { if (session) setScene(!isAsking ? null : myProfile ? 'ask' : 'login'); }, [session, isAsking, Boolean(myProfile)]);

  if (isAppInitializing) return null;

  // OFFLINE CHECK OVERLAY
  if (!isOnline) {
      return <NoInternetScreen />;
  }

  if (!session) return <WelcomeScreen onLoginSuccess={(s) => { setSession(s); fetchProfile(s.user.id); navigate('/', { replace: true }); }} />;

  if (isAsking) {
    if (!myProfile) return (
      <div className="h-[100dvh] px-6 pb-16 flex flex-col items-center justify-end gap-4 text-center text-[#101614]">
        {profileFailed ? (
          <>
            <p role="alert">Could not open your profile. Check your internet and try again.</p>
            <button type="button" onClick={() => { setProfileFailed(false); fetchProfile(session.user.id); }} className="h-12 px-7 rounded-full font-medium bg-[#04734f] text-white">Try again</button>
          </>
        ) : <Loader2 size={24} className="mb-10 animate-spin text-[#66716d]" aria-label="Loading" />}
      </div>
    );
    return (
      <FirstForm
        key={session.user.id}
        userId={session.user.id}
        name={session.user.user_metadata?.full_name || ''}
        profile={myProfile}
        onDone={done => { setFormDone(session.user.id); setCurtain({ classLevel: done.class_level || '', medium: done.exam_language || '' }); showProfile(done); routerNavigate('/home', { replace: true }); fetchProfile(session.user.id); }}
        onLogout={logout}
      />
    );
  }

  const showNav = ['/', '/home', '/classes', '/rewards', '/exam', '/shorts'].includes(location.pathname);
  const showTopHeader = false; // Always false, Home screen will handle its own header

  return (
    <div className="w-full md:max-w-3xl lg:max-w-7xl mx-auto h-[100dvh] flex bg-slate-50 dark:bg-slate-950 font-sans relative shadow-2xl overflow-hidden text-slate-900 dark:text-white transition-colors duration-300">
        {curtain && <FeedCurtain {...curtain} onGone={() => setCurtain(null)} />}
        
        {/* Fixed Desktop Sidebar (Hidden on Mobile/Tablet) */}
        {session && (
            <div className="hidden lg:flex flex-col w-64 h-full bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 z-50 shrink-0 py-6 px-4 shrink-0 transition-colors">
                <div className="mb-10 pl-2 cursor-pointer" onClick={() => navigate('/')}>
                    <LearnixLogo />
                </div>
                <div className="flex-1 flex flex-col gap-2">
                    <button onClick={() => {
                        if (location.pathname === '/home' || location.pathname === '/classes') {
                            window.dispatchEvent(new CustomEvent('raftaar:home-refresh'));
                        } else {
                            navigate('/home');
                        }
                    }} className={`flex items-center gap-4 px-4 py-3 rounded-xl font-bold transition-all ${location.pathname === '/home' || location.pathname === '/classes' ? 'bg-brand-50 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-white'}`}>
                        <i className="fa-solid fa-house w-6 text-center text-lg"></i>
                        <span>Home</span>
                    </button>
                    <button onClick={() => navigate('/')} className={`flex items-center gap-4 px-4 py-3 rounded-xl font-bold transition-all ${location.pathname === '/' ? 'bg-brand-50 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-white'}`}>
                        <i className="fa-solid fa-book-open w-6 text-center text-lg"></i>
                        <span>Study</span>
                    </button>
                    <button onClick={() => navigate('/practice')} className={`flex items-center gap-4 px-4 py-3 rounded-xl font-bold transition-all ${location.pathname.startsWith('/practice') ? 'bg-brand-50 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-white'}`}>
                        <i className="fa-solid fa-brain w-6 text-center text-lg"></i>
                        <span>Practice</span>
                    </button>
                    <button onClick={() => navigate('/exam')} className={`flex items-center gap-4 px-4 py-3 rounded-xl font-bold transition-all ${location.pathname.startsWith('/exam') ? 'bg-brand-50 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-white'}`}>
                        <i className="fa-solid fa-file-signature w-6 text-center text-lg"></i>
                        <span>Exam</span>
                    </button>
                    <button onClick={() => navigate('/rewards')} className={`flex items-center gap-4 px-4 py-3 rounded-xl font-bold transition-all ${location.pathname.startsWith('/rewards') ? 'bg-brand-50 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-white'}`}>
                        <i className="fa-solid fa-trophy w-6 text-center text-lg"></i>
                        <span>Rewards</span>
                    </button>
                    
                    <div className="mt-8 mb-4 border-t border-slate-100 dark:border-slate-800 pt-6 px-4">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-4">Quick Links</p>
                        <button onClick={() => { setPyqInitialTab('objective'); setPYQOpen(true); }} className="flex items-center gap-4 py-2 w-full text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors font-medium">
                            <i className="fa-solid fa-clock-rotate-left w-6 text-center"></i>
                            <span>PYQs</span>
                        </button>
                        <button onClick={() => setSearchParams({ mode: 'infinity' }, { replace: true })} className="flex items-center gap-4 py-2 w-full text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors font-medium">
                            <i className="fa-solid fa-infinity w-6 text-center"></i>
                            <span>Infinity</span>
                        </button>
                        <button onClick={() => navigate('/shorts')} className="flex items-center gap-4 py-2 w-full text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors font-medium">
                            <span className="w-6 flex items-center justify-center">
                                 <svg viewBox="0 0 24 24" className="w-[21.5px] h-[21.5px] text-inherit" xmlns="http://www.w3.org/2000/svg">
                                     <defs>
                                         <mask id="reels-solid-cutout-sidebar">
                                             <rect x="0" y="0" width="24" height="24" fill="white" />
                                             <rect x="1" y="7" width="22" height="1.8" fill="black" />
                                             <line x1="7" y1="1" x2="10.5" y2="8" stroke="black" strokeWidth="1.8" strokeLinecap="round" />
                                             <line x1="13.5" y1="1" x2="17" y2="8" stroke="black" strokeWidth="1.8" strokeLinecap="round" />
                                             <polygon points="10 11.2 15.8 15 10 18.8" fill="black" />
                                         </mask>
                                     </defs>
                                     <rect x="2" y="2" width="20" height="20" rx="5.5" ry="5.5" fill="currentColor" mask="url(#reels-solid-cutout-sidebar)" />
                                 </svg>
                            </span>
                            <span>Shorts</span>
                        </button>
                        <button onClick={() => openDashboard()} className="flex items-center gap-4 py-2 w-full text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors font-medium">
                            <i className="fa-solid fa-chart-pie w-6 text-center"></i>
                            <span>Dashboard</span>
                        </button>
                        <button onClick={() => setAchievementsOpen(true)} className="flex items-center gap-4 py-2 w-full text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors font-medium">
                            <i className="fa-solid fa-medal w-6 text-center"></i>
                            <span>Achievements</span>
                        </button>
                    </div>
                </div>

                <div className="mt-auto border-t border-slate-100 dark:border-slate-800 pt-4 flex flex-col gap-2">
                    <button onClick={toggleTheme} className="flex items-center gap-4 px-4 py-3 w-full text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-white rounded-xl transition-colors font-medium">
                        {theme === 'light' ? <Sun size={20} className="w-6 text-center" /> : <Moon size={20} className="w-6 text-center" />}
                        <span>Toggle Theme</span>
                    </button>
                    <button onClick={() => location.pathname !== '/profile' && slideTo('/profile', 'forward')} className="flex items-center gap-4 px-4 py-3 w-full text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-white rounded-xl transition-colors font-medium">
                        <UserRound size={20} className="w-6 text-center" />
                        <span>Profile</span>
                    </button>
                    <div onClick={() => openDashboard()} className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-900 rounded-xl cursor-pointer hover:shadow-md transition-shadow border border-slate-100 dark:border-slate-800">
                        <img src={userProfile?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${session.user.id}`} className="w-10 h-10 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700" alt="User" />
                        <div className="flex-1 min-w-0">
                            <p className="font-bold text-slate-900 dark:text-white text-sm truncate">{userProfile?.full_name}</p>
                            <div className="flex items-center gap-1 text-brand-500 dark:text-brand-400 text-xs">
                                <i className="fa-solid fa-bolt"></i>
                                <span className="font-bold">{userProfile?.weekly_xp || 0} XP</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        )}

        <div className="page-column flex-1 min-w-0 flex flex-col relative w-full h-[100dvh]">
        {showTopHeader && (
            <div className="px-4 pb-2 pt-safe-header bg-white dark:bg-slate-950 flex justify-between items-center sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 shadow-sm transition-all">
                <div className="flex items-center gap-2"><LearnixLogo /></div>
                <div className="flex items-center gap-3 shrink-0">
                    {/* Theme Toggle Button */}
                    <button 
                        onClick={toggleTheme}
                        className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors shrink-0"
                    >
                        {theme === 'light' ? <Sun size={15} /> : <Moon size={15} />}
                    </button>

                    <div className="flex flex-col items-end w-14 shrink-0">
                        <span className="text-[9px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider leading-none mb-0.5">Weekly XP</span>
                        <div className="flex items-center gap-1 text-brand-500 dark:text-brand-400 font-black leading-none">
                             <i className="fa-solid fa-bolt text-[10px]"></i>
                             <span className="text-sm">{userProfile?.weekly_xp || 0}</span>
                        </div>
                    </div>
                    <div className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-700 cursor-pointer shadow-sm shrink-0" onClick={() => openDashboard()}>
                        <img src={userProfile?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${session.user.id}`} className="w-full h-full rounded-full" alt="User" />
                    </div>
                </div>
            </div>
        )}

        <div ref={contentRef} className="flex-1 overflow-y-auto hide-scrollbar relative z-10 bg-slate-50 dark:bg-slate-950 transition-colors duration-300">
            <AnimatePresence mode="wait">
                <Routes location={location}>
                    <Route 
                        path="/" 
                        element={
                            <HomeScreen 
                                profile={userProfile} 
                                theme={theme}
                                setTheme={setTheme}
                                setComingSoonTitle={(t) => { setComingSoonTitle(t); navigate('/coming-soon'); }} 
                                onOpenInfinity={() => setSearchParams({ mode: 'infinity' }, { replace: true })} 
                                onOpenPYQ={() => { setInstantOpen(false); setPyqInitialTab('objective'); setPYQOpen(true); }}
                                onOpenDashboard={openDashboard}
                                onOpenAchievements={() => setAchievementsOpen(true)}
                                navigate={(path) => ['/practice', '/all-tests', '/profile'].includes(path) ? slideTo(path, 'forward') : navigate(path)} 
                            />
                        } 
                    />
                    <Route path="/profile" element={<ProfilePage key={userProfile?.id} profile={userProfile} email={userProfile?.email || undefined} onSaved={() => fetchProfile(session.user.id)} onBack={goBack} onLogout={logout} />} />
                    <Route path="/home" element={<YouTubeHome navigate={navigate} profile={userProfile} />} />
                    <Route path="/classes" element={<YouTubeHome navigate={navigate} profile={userProfile} />} />
                    <Route path="/practice" element={<TestsOfClass title="Practice" onBack={goBack}><PracticeScreen onSelectChapter={handleStartTest} onExit={goBack} profile={userProfile} /></TestsOfClass>} />
                    <Route path="/khazana" element={<KhazanaScreen profile={userProfile} navigate={navigate} />} />
                    <Route path="/exam" element={<TestsOfClass title="Exam" onBack={goBack}><ExamScreen showCS={() => { setComingSoonTitle('BSEB Physics Mega Mock'); navigate('/coming-soon'); }} profile={userProfile} navigate={navigate} /></TestsOfClass>} />
                    <Route path="/rewards" element={<RewardsScreen profile={userProfile} session={session} navigate={navigate} />} />
                    
                    <Route 
                        path="/pyq-test" 
                        element={
                            <InfinityTestScreen 
                                userId={session?.user?.id} 
                                subject={new URLSearchParams(location.search).get('subject') || ''} 
                                isPYQ={true} 
                                pyqYear={parseInt(new URLSearchParams(location.search).get('year') || '0')} 
                                onExit={() => { 
                                    if(session?.user?.id) fetchProfile(session.user.id); 
                                    // Navigate back to Home but with state to re-open PYQ modal at Objective tab
                                    navigate('/', { replace: true, state: { openPYQ: true, tab: 'objective' } });
                                }} 
                            />
                        } 
                    />
                    <Route 
                        path="/pyq-learn" 
                        element={
                            <PYQSubjectiveScreen 
                                subject={new URLSearchParams(location.search).get('subject') || ''} 
                                year={parseInt(new URLSearchParams(location.search).get('year') || '0')} 
                                onExit={() => navigate('/', { replace: true, state: { openPYQ: true, tab: 'subjective' } })}
                            />
                        } 
                    />
                    
                    <Route path="/shorts" element={<ShortsScreen profile={userProfile} session={session} navigate={navigate} onInteractionSubmit={async (qId, option, liked, seconds) => { if (session?.user?.id) { await api.submitAnswers(session.user.id, [{ id: qId, option, liked, seconds }]); fetchProfile(session.user.id); } }} />} />
                    
                    <Route 
                        path="/results" 
                        element={
                            <ResultScreen 
                                stats={testStats} 
                                homeLabel="Return to Chapters"
                                onVideo={id => navigate(`/home?video=${id}`, { replace: true })}
                                onHome={() => {
                                    if (activeSubject) {
                                        navigate(`/practice?subject=${activeSubject}`, { replace: true });
                                    } else {
                                        // For Modal based tests, go home, state will handle re-opening if needed (logic specific to modal types)
                                        navigate('/', { replace: true, state: { openPYQ: true, tab: 'objective' } });
                                    }
                                }} 
                            />
                        } 
                    />
                    
                    <Route 
                        path="/test" 
                        element={
                            <TestInterface 
                                questions={activeTestQuestions} 
                                subjectName={activeSubject} 
                                userId={session?.user?.id} 
                                onExit={() => {
                                    // Fetch Profile on exit to ensure XP updates
                                    if(session?.user?.id) fetchProfile(session.user.id); 
                                    
                                    if (activeSubject) {
                                        slideTo(`/practice?subject=${encodeURIComponent(activeSubject)}`, 'back', { replace: true });
                                    } else {
                                        navigate('/', { replace: true });
                                    }
                                }} 
                                onComplete={handleTestComplete} 
                                onAnswerSubmit={async (qId, option, _correct, seconds) => { await api.submitAnswers(session.user.id, [{ id: qId, option, seconds }]); }} 
                            />
                        } 
                    />
                    <Route
                        path="/all-tests"
                        element={
                            <TestsOfClass title="All Tests" onBack={() => slideTo('/', 'back', { replace: true })}>
                                <AllTests
                                    userId={session?.user?.id}
                                    onStart={startMyTest}
                                    onResume={showExam}
                                    onClose={() => slideTo('/', 'back', { replace: true })}
                                />
                            </TestsOfClass>
                        }
                    />
                    <Route
                        path="/dashboard"
                        element={
                            <StudyDashboard
                                userId={session?.user?.id}
                                onReport={showReport}
                                onTest={topic => startMyTest({ chapter_id: topic.chapterId!, subject: topic.subject, chapter: topic.chapter } as MyTest)}
                                onClose={goBack}
                            />
                        }
                    />
                    <Route
                        path="/exam-test"
                        element={(() => {
                            const exam = openExam(session?.user?.id) || paper; // the one on the phone has the last answers
                            return exam ? (
                                <ExamTest
                                    key={exam.sessionId}
                                    paper={exam}
                                    onLeave={() => { slideTo(openExam(session?.user?.id)?.startedAt ? '/all-tests' : testsFrom.current, 'back', { replace: true }); setPaper(null); }}
                                    onDone={(done, questions) => {
                                        showReport(done, questions); // the paper stays set until then: without one this page would go back
                                        fetchProfile(session.user.id);
                                    }}
                                />
                            ) : <Navigate to="/all-tests" replace />;
                        })()}
                    />
                    <Route
                        path="/report"
                        element={report ? (
                            <TestReport
                                key={report.report.id}
                                report={report.report}
                                questions={report.questions}
                                onClose={() => slideTo(report.from, 'back', { replace: true })}
                                onVideo={id => navigate(`/home?video=${id}`, { replace: true })}
                                onDashboard={report.questions && openDashboard}
                                onAgain={report.report.chapterId ? () => startMyTest({ chapter_id: report.report.chapterId!, subject: report.report.subject, chapter: report.report.chapter! } as MyTest) : undefined}
                            />
                        ) : <Navigate to="/all-tests" replace />}
                    />
                    <Route 
                        path="/infinity-test" 
                        element={
                            infinityConfig ? 
                            <InfinityTestScreen 
                                userId={session.user.id} 
                                subject={infinityConfig.subject} 
                                selectedChapters={infinityConfig.chapters} 
                                onExit={async () => { 
                                    if(session?.user?.id) await fetchProfile(session.user.id); 
                                    // Return to Home with Infinity Modal open logic
                                    const subjectParam = infinityConfig?.subject ? `&subject=${encodeURIComponent(infinityConfig.subject)}` : '';
                                    navigate(`/?mode=infinity${subjectParam}`, { replace: true, state: { returnTo: 'infinity' } });
                                }} 
                            /> : 
                            <div className="p-10 text-center">Loading...</div>
                        } 
                    />
                    <Route 
                        path="/coming-soon" 
                        element={
                            <FullPageComingSoon 
                                title={comingSoonTitle} 
                                onClose={() => navigate(-1)} 
                                profile={userProfile}
                            />
                        } 
                    />
                </Routes>
            </AnimatePresence>
        </div>

        {hasNoTests && isInfinityOpen && <NoTestsYet title="Infinity" isSheet onBack={() => setSearchParams({}, { replace: true })} />}
        {hasNoTests && isPYQOpen && <NoTestsYet title="PYQs" isSheet onBack={() => setPYQOpen(false)} />}
        <InfinityPracticeModal 
            isOpen={isInfinityOpen && !hasNoTests} 
            onClose={() => setSearchParams({}, { replace: true })} 
            userId={session?.user?.id}
            initialSubject={searchParams.get('subject')}
            onUpdateSubject={handleInfinitySubjectUpdate}
            instantOpen={infinityInstantOpen}
            onStartSession={(subject, chapters) => { 
                setInfinityConfig({ subject, chapters }); 
                navigate('/infinity-test'); 
            }} 
        />
        
        <PYQDashboard 
            isOpen={isPYQOpen && !hasNoTests}
            initialTab={pyqInitialTab}
            instantOpen={instantOpen}
            onClose={() => setPYQOpen(false)}
            onSelectYear={async (subject, year, type) => { 
                setPYQOpen(false); 
                if (type === 'objective') { 
                    navigate(`/pyq-test?subject=${subject}&year=${year}`); 
                } else { 
                    navigate(`/pyq-learn?subject=${subject}&year=${year}`); 
                } 
            }} 
        />

        <AchievementsModal 
            isOpen={isAchievementsOpen} 
            onBack={() => setAchievementsOpen(false)}
            profile={userProfile}
        />

        <AnimatePresence>
            {exitAttempted && (
                <motion.div 
                    initial={{ y: 50, opacity: 0, scale: 0.9 }}
                    animate={{ y: 0, opacity: 1, scale: 1 }}
                    exit={{ y: 50, opacity: 0, scale: 0.95 }}
                    className="fixed bottom-24 left-1/2 -translate-x-1/2 big:w-[88vw] big:rounded-3xl bg-slate-800 text-white px-6 py-3 rounded-full text-sm font-bold shadow-lg z-[60] border border-slate-700 flex items-center gap-2 pb-safe"
                >
                    <div className="w-2 h-2 bg-brand-400 rounded-full animate-pulse"></div>
                    Press back again to exit
                </motion.div>
            )}
        </AnimatePresence>

        {showNav && (
            <div className={`bottom-nav lg:hidden fixed bottom-0 left-0 right-0 w-full bg-white dark:bg-slate-950 border-t border-slate-200/80 dark:border-slate-800/80 flex justify-around pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom,0px))] z-40 shadow-[0_-3px_16px_rgba(0,0,0,0.04)] transition-transform duration-300 ease-in-out ${
                isBottomNavVisible ? 'translate-y-0' : 'translate-y-full'
            }`}>
                <div className="flex w-full justify-around items-center">
                    <NavIcon
                        icon="fa-house"
                        label="Home"
                        target="/home"
                        isActive={location.pathname === '/home' || location.pathname === '/classes'}
                        navigate={navigate}
                        onCustomClick={() => {
                            if (location.pathname === '/home' || location.pathname === '/classes') {
                                window.dispatchEvent(new CustomEvent('raftaar:home-refresh'));
                            } else {
                                navigate('/home');
                            }
                        }}
                    />
                    <NavIcon icon="fa-film" label="Shorts" target="/shorts" isActive={location.pathname.startsWith('/shorts')} navigate={navigate} svgIcon={
                         <svg viewBox="0 0 24 24" className="w-[21.5px] h-[21.5px] transition-all text-inherit" xmlns="http://www.w3.org/2000/svg">
                             <defs>
                                 <mask id="reels-solid-cutout-nav">
                                     <rect x="0" y="0" width="24" height="24" fill="white" />
                                     <rect x="1" y="7" width="22" height="1.8" fill="black" />
                                     <line x1="7" y1="1" x2="10.5" y2="8" stroke="black" strokeWidth="1.8" strokeLinecap="round" />
                                     <line x1="13.5" y1="1" x2="17" y2="8" stroke="black" strokeWidth="1.8" strokeLinecap="round" />
                                     <polygon points="10 11.2 15.8 15 10 18.8" fill="black" />
                                 </mask>
                             </defs>
                             <rect x="2" y="2" width="20" height="20" rx="5.5" ry="5.5" fill="currentColor" mask="url(#reels-solid-cutout-nav)" />
                         </svg>
                    } />
                    <NavIcon icon="fa-book-open" label="Study" target="/" isActive={location.pathname === '/'} navigate={navigate} />
                    <NavIcon icon="fa-file-signature" label="Exam" target="/exam" isActive={location.pathname.startsWith('/exam')} navigate={navigate} />
                    <NavIcon icon="fa-trophy" label="Rewards" target="/rewards" isActive={location.pathname.startsWith('/rewards')} navigate={navigate} />
                </div>
            </div>
        )}
        </div>
    </div>
  );
}
