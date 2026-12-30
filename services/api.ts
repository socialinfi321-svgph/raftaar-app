
import { supabase } from './supabase';
import { Question, Profile, PYQQuestion, DashboardStats, TestHistoryItem, TestSubmission } from '../types';
import { updateUserXP } from './xpService'; 
import { newId, saveTestAnswers } from './historyService';
import { COMPREHENSIVE_QUESTIONS, COMPREHENSIVE_PYQS } from './fallbackData';

const FALLBACK_SUBJECTS = ['Physics', 'Chemistry', 'Maths', 'Biology', 'Hindi', 'English'];

const normalizeQuestionRow = <T extends Question>(row: any): T => ({
  ...row,
  question_number: row?.question_number ?? null,
  exam_year: row?.exam_year != null ? String(row.exam_year) : null,
  diagram_url: row?.diagram_url ?? null,
  option_diagram_url: row?.option_diagram_url ?? null,
  diagram_svg: row?.diagram_svg ?? null,
});

export const api = {
  // --- AUTHENTICATION ---

  registerOrLogin: async (data: { fullName: string; mobileNumber: string; location: string; examLanguage: 'Hindi' | 'English' }) => {
    try {
        const email = `${data.mobileNumber}@raftaar.local`; 
        const password = `${data.mobileNumber}raftaar2026`; 

        // Try Signing In
        const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
            email,
            password
        });

        if (signInData.user) {
            // Update existing profile
            await supabase.from('profiles').update({
                full_name: data.fullName,
                location: data.location,
                mobile_number: data.mobileNumber,
                exam_language: data.examLanguage,
                last_active_at: new Date().toISOString()
            }).eq('id', signInData.user.id);

            return { user: signInData.user, session: signInData.session, error: null };
        }

        // Create New User
        const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
            email,
            password,
            options: { data: { full_name: data.fullName } }
        });

        if (signUpError) throw signUpError;
        if (!signUpData.user) throw new Error("User creation failed");

        // Insert Profile - Default to Bronze and Level 1
        const profileData = {
            id: signUpData.user.id,
            full_name: data.fullName,
            mobile_number: data.mobileNumber,
            location: data.location,
            exam_language: data.examLanguage,
            avatar_url: `https://api.dicebear.com/7.x/avataaars/svg?seed=${data.fullName}`,
            study_minutes: 0,
            total_xp: 0,
            weekly_xp: 0,
            current_level: 1, // Start at Level 1
            current_badge: 'Bronze', // Start as Bronze
            last_active_at: new Date().toISOString(),
        };

        const { error: profileError } = await supabase.from('profiles').upsert(profileData);
        if (profileError) throw profileError;

        return { user: signUpData.user, session: signUpData.session, error: null };

    } catch (error: any) {
        return { user: null, session: null, error: error };
    }
  },

  getProfile: async (userId: string): Promise<Profile | null> => {
    try {
      const { data, error } = await supabase
        .from('leaderboard_view')
        .select('*')
        .eq('id', userId)
        .single();
      
      if (!error && data) return data;

      const { data: basicData, error: basicError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (basicError) return null;
      return { ...basicData, global_rank: 0 }; 
    } catch (e) { return null; }
  },

  updateReelsFilter: async (userId: string, filterSubjects: string[]) => {
    try {
      await supabase.from('profiles').update({ reels_subject_filter: filterSubjects }).eq('id', userId);
    } catch(e) {
      console.error(e);
    }
  },

  createProfile: async (userId: string, fullName: string, avatarUrl: string): Promise<Profile | null> => {
    try {
        const newProfile = {
            id: userId,
            full_name: fullName,
            avatar_url: avatarUrl,
            study_minutes: 0,
            total_xp: 0,
            weekly_xp: 0,
            current_level: 1,
            current_badge: 'Bronze',
            last_active_at: new Date().toISOString(),
        };

        const { data, error } = await supabase
            .from('profiles')
            .upsert(newProfile, { onConflict: 'id' })
            .select()
            .single();

        if (error) return null;
        return data;
    } catch (e) { return null; }
  },

  getSubjects: async (): Promise<string[]> => {
    try {
      const { getActiveSubjects } = await import('./reelsRecommendation');
      return await getActiveSubjects();
    } catch (e) {
      console.error("Exception in getSubjects:", e);
      return []; 
    }
  },

  getChapters: async (subject: string): Promise<{en: string, hi: string, count: number}[]> => {
    try {
      const { data, error } = await supabase
        .from('class_12_questions')
        .select('chapter_name_en, chapter_name_hi')
        .eq('subject', subject);
      if (error) {
        console.error('[Supabase] getChapters error:', error);
      } else if (data && data.length > 0) {
        const uniqueMap = new Map();
        data.forEach((item: any) => {
          if (!uniqueMap.has(item.chapter_name_en)) {
              uniqueMap.set(item.chapter_name_en, { en: item.chapter_name_en, hi: item.chapter_name_hi, count: 1 });
          } else {
              uniqueMap.get(item.chapter_name_en).count++;
          }
        });
        return Array.from(uniqueMap.values());
      } else {
        console.warn(`[Supabase] getChapters returned 0 rows from class_12_questions for subject="${subject}". Check table data or RLS SELECT policy.`);
      }
    } catch (e) {
      console.error('[Supabase] getChapters exception:', e);
    }

    // Curated local fallback
    const map = new Map<string, { en: string; hi: string; count: number }>();
    COMPREHENSIVE_QUESTIONS.filter(q => q.subject.toLowerCase() === subject.toLowerCase()).forEach(q => {
      if (!map.has(q.chapter_name_en)) {
        map.set(q.chapter_name_en, { en: q.chapter_name_en, hi: q.chapter_name_hi, count: 1 });
      } else {
        map.get(q.chapter_name_en)!.count++;
      }
    });
    return Array.from(map.values());
  },

  getQuestionsByChapter: async (subject: string, chapterEn: string): Promise<Question[]> => {
    try {
      const { data, error } = await supabase
        .from('class_12_questions')
        .select('*')
        .eq('subject', subject)
        .eq('chapter_name_en', chapterEn);
      if (error) {
        console.error('[Supabase] getQuestionsByChapter error:', error);
      } else if (data && data.length > 0) {
        return data.map(row => normalizeQuestionRow<Question>(row));
      } else {
        console.warn(`[Supabase] getQuestionsByChapter returned 0 rows from class_12_questions for subject="${subject}", chapter="${chapterEn}". Check table data or RLS SELECT policy.`);
      }
    } catch (e) {
      console.error('[Supabase] getQuestionsByChapter exception:', e);
    }

    // Match exact chapter from curated high-yield questions
    const matched = COMPREHENSIVE_QUESTIONS.filter(q => 
      q.subject.toLowerCase() === subject.toLowerCase() && 
      (q.chapter_name_en.toLowerCase() === chapterEn.toLowerCase() || !chapterEn)
    );
    if (matched.length > 0) return matched;

    // Fallback: provide questions from the same subject so test can always run
    const subjectQuestions = COMPREHENSIVE_QUESTIONS.filter(q => q.subject.toLowerCase() === subject.toLowerCase());
    return subjectQuestions.length > 0 ? subjectQuestions : COMPREHENSIVE_QUESTIONS.slice(0, 5);
  },

  getShortsQuestionPool: async (userId: string, filterSubjects: string[], limit: number = 8): Promise<Question[]> => {
    try {
      const { fetchPersonalizedReelBatch } = await import('./reelsRecommendation');
      const batch = await fetchPersonalizedReelBatch(userId, filterSubjects, limit);
      if (batch && batch.length > 0) return batch.map(row => normalizeQuestionRow<Question>(row));
    } catch(e) {
      console.error('[Supabase] getShortsQuestionPool exception:', e);
    }
    const pool = filterSubjects && filterSubjects.length > 0 
      ? COMPREHENSIVE_QUESTIONS.filter(q => filterSubjects.includes(q.subject))
      : COMPREHENSIVE_QUESTIONS;
    return (pool.length > 0 ? pool : COMPREHENSIVE_QUESTIONS).slice(0, limit);
  },

  getSeenQuestionIds: async (userId: string): Promise<number[]> => {
    if (!userId || userId === 'demo-user') return [];
    try {
      const { data, error } = await supabase
        .from('user_interactions')
        .select('question_id')
        .eq('user_id', userId);
      if (error) {
        return [];
      }
      return data ? data.map((d: any) => d.question_id) : [];
    } catch(e) {
      return [];
    }
  },

  getRandomQuestion: async (): Promise<Question | null> => {
    try {
       const { data, error } = await supabase.from('class_12_questions').select('*').limit(20); 
       if (error) {
         console.error('[Supabase] getRandomQuestion error:', error);
       } else if (data && data.length > 0) {
         return normalizeQuestionRow<Question>(data[Math.floor(Math.random() * data.length)]);
       }
    } catch(e) {
      console.error('[Supabase] getRandomQuestion exception:', e);
    }
    return COMPREHENSIVE_QUESTIONS[Math.floor(Math.random() * COMPREHENSIVE_QUESTIONS.length)];
  },

  submitAnswer: async (userId: string, questionId: number, selectedOption: string, isCorrect: boolean, timeTaken: number) => {
    if (userId === 'demo-user') return true; 
    
    // Attempt to log the interaction inside a try-catch so it doesn't block XP update
    try {
      await supabase.from('user_interactions').insert({
          user_id: userId, question_id: questionId, is_correct: isCorrect, time_spent_seconds: timeTaken
      });
    } catch (err) {
      console.log("Interaction logging skipped (duplicate or error)", err);
    }
    
    // Always update XP if correct, regardless of interaction log success
    if (isCorrect) {
        await updateUserXP(userId, 1);
    }
    return true;
  },

  /** All answers of an exam at once, after it was handed in. */
  submitExamAnswers: async (userId: string, answers: { id: number; isCorrect: boolean }[]) => {
    if (!answers.length) return;
    try {
      await supabase.from('user_interactions').upsert(answers.map(a => ({ user_id: userId, question_id: a.id, is_correct: a.isCorrect })), { ignoreDuplicates: true });
    } catch (err) {
      console.log("Interaction logging skipped (duplicate or error)", err);
    }
    const correct = answers.filter(a => a.isCorrect).length;
    if (correct) await updateUserXP(userId, correct);
  },

  submitTestResult: async (data: TestSubmission) => {
    if (data.userId === 'demo-user') return { success: true };
    try {
        const sessionId = newId();
        const { error } = await supabase.from('user_test_sessions').insert({
            id: sessionId, user_id: data.userId, test_type: data.testType, subject: data.subject, total_questions: data.totalQuestions,
            correct_count: data.correct, wrong_count: data.wrong, skipped_count: data.skipped, time_taken_seconds: data.timeTaken, created_at: data.date
        });
        if (!error && data.answers) saveTestAnswers(sessionId, data.testType === 'PYQ' ? 'class_12_pyq' : 'class_12', data.answers); // not awaited: the result opens at once
        return { success: !error, error };
    } catch (e) { return { success: false }; }
  },

  submitShortsInteraction: async (userId: string, questionId: number, isCorrect: boolean, isLiked: boolean, timeSpentSeconds: number) => {
    if (userId === 'demo-user') return true;
    
    try {
      await supabase.from('user_interactions').insert({
          user_id: userId, question_id: questionId, is_correct: isCorrect, is_liked: isLiked, time_spent_seconds: timeSpentSeconds
      });
    } catch (err) {
       // Ignore duplicate logs
    }

    if (isCorrect) {
        await updateUserXP(userId, 1);
    }
    return true;
  },

  getLeaderboard: async (): Promise<Profile[]> => {
      try {
          const { data, error } = await supabase
            .from('leaderboard_view')
            .select('*')
            .order('total_xp', { ascending: false })
            .limit(50);
          
          if (error) throw error;
          return data as Profile[];
      } catch (e) { return []; }
  },

  getDashboardData: async (userId: string): Promise<DashboardStats> => {
    if (userId === 'demo-user') return { totalQuestions: 0, totalCorrect: 0, totalWrong: 0, accuracy: 0, dailyAttempts: 0, dailyCorrect: 0, dailyWrong: 0, dailyAvgTime: 0, totalTests: 0, history: [], graphData: [] };

    try {
        const { data: sessions } = await supabase.from('user_test_sessions').select('*').eq('user_id', userId).order('created_at', { ascending: false });
        if (!sessions) return { totalQuestions: 0, totalCorrect: 0, totalWrong: 0, accuracy: 0, dailyAttempts: 0, dailyCorrect: 0, dailyWrong: 0, dailyAvgTime: 0, totalTests: 0, history: [], graphData: [] };

        let totalQuestions = 0, totalCorrect = 0, totalWrong = 0;
        sessions.forEach(s => { totalQuestions += (s.total_questions || 0); totalCorrect += (s.correct_count || 0); totalWrong += (s.wrong_count || 0); });
        const accuracy = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

        const todayStr = new Date().toISOString().split('T')[0];
        const todaySessions = sessions.filter(s => s.created_at?.startsWith(todayStr));
        let dailyAttempts = 0, dailyCorrect = 0, dailyWrong = 0, dailyTimeTotal = 0;

        todaySessions.forEach(s => { dailyAttempts += (s.total_questions || 0); dailyCorrect += (s.correct_count || 0); dailyWrong += (s.wrong_count || 0); dailyTimeTotal += (s.time_taken_seconds || 0); });
        const dailyAvgTime = dailyAttempts > 0 ? Math.round(dailyTimeTotal / dailyAttempts) : 0;

        const history: TestHistoryItem[] = sessions.slice(0, 20).map((s: any) => ({
            id: s.id, subject: s.subject || 'General', correct: s.correct_count, totalQuestions: s.total_questions, timeTaken: s.time_taken_seconds, date: s.created_at, type: s.test_type
        }));

        const graphMap = new Map<string, number>();
        [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return d.toISOString().split('T')[0]; }).reverse().forEach(d => graphMap.set(d.slice(5), 0));

        sessions.forEach(s => {
            const dateKey = s.created_at.slice(5, 10);
            if (graphMap.has(dateKey)) graphMap.set(dateKey, (graphMap.get(dateKey) || 0) + (s.correct_count || 0));
        });

        return { totalQuestions, totalCorrect, totalWrong, accuracy, dailyAttempts, dailyCorrect, dailyWrong, dailyAvgTime, totalTests: sessions.length, history, graphData: Array.from(graphMap.entries()).map(([day, score]) => ({ day, score })) };
    } catch (e) { return { totalQuestions: 0, totalCorrect: 0, totalWrong: 0, accuracy: 0, dailyAttempts: 0, dailyCorrect: 0, dailyWrong: 0, dailyAvgTime: 0, totalTests: 0, history: [], graphData: [] }; }
  },

  getChapterStats: async (subject: string): Promise<{ en: string, hi: string, count: number }[]> => {
      try {
          // STRICT SORTING: Order by ID to ensure chapters appear in book order
          const { data, error } = await supabase
            .from('class_12_questions')
            .select('chapter_name_en, chapter_name_hi, id')
            .eq('subject', subject)
            .order('id', { ascending: true });
          
          if (error) {
            console.error('[Supabase] getChapterStats error:', error);
          } else if (data && data.length > 0) {
            const map = new Map<string, { en: string, hi: string, count: number }>();
            data.forEach((q: any) => {
                const en = q.chapter_name_en;
                const hi = q.chapter_name_hi || '';
                if (!map.has(en)) map.set(en, { en, hi, count: 0 });
                map.get(en)!.count++;
            });
            return Array.from(map.values());
          } else {
            console.warn(`[Supabase] getChapterStats returned 0 rows from class_12_questions for subject="${subject}". Check table data or RLS SELECT policy.`);
          }
      } catch (e) {
        console.error('[Supabase] getChapterStats exception:', e);
      }

      // Curated fallback
      const map = new Map<string, { en: string, hi: string, count: number }>();
      COMPREHENSIVE_QUESTIONS.filter(q => q.subject.toLowerCase() === subject.toLowerCase()).forEach((q: any) => {
          const en = q.chapter_name_en;
          const hi = q.chapter_name_hi || '';
          if (!map.has(en)) map.set(en, { en, hi, count: 0 });
          map.get(en)!.count++;
      });
      return Array.from(map.values());
  },

  createPracticeSession: async (userId: string, subject: string, chapters: string[]) => 'session-' + Date.now(),

  fetchInfinityBatch: async (chapters: string[], seenIds: number[], qty: number): Promise<Question[]> => {
    if (!chapters.length) return [];
    try {
        const promises = chapters.map(async (chapterName) => {
            let query = supabase.from('class_12_questions').select('*').eq('chapter_name_en', chapterName);
            if (seenIds.length > 0) query = query.not('id', 'in', `(${seenIds.join(',')})`);
            const { data, error } = await query.limit(qty);
            if (error) {
              console.error(`[Supabase] fetchInfinityBatch error for chapter="${chapterName}":`, error);
            }
            return (data || []).map(row => normalizeQuestionRow<Question>(row));
        });
        const results = await Promise.all(promises);
        const all = results.flat();
        if (all.length > 0) {
          for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
          return all;
        }
        console.warn('[Supabase] fetchInfinityBatch returned 0 rows from class_12_questions. Check table data or RLS SELECT policy.');
    } catch (e) {
      console.error('[Supabase] fetchInfinityBatch exception:', e);
    }

    // Fallback
    const fallbackPool = COMPREHENSIVE_QUESTIONS.filter(q => chapters.includes(q.chapter_name_en));
    const pool = fallbackPool.length > 0 ? fallbackPool : COMPREHENSIVE_QUESTIONS;
    return pool.slice(0, qty);
  },

  getPYQs: async (subject: string, year: number, type: string): Promise<PYQQuestion[]> => {
    try {
      const { data, error } = await supabase
        .from('class_12_pyq_questions')
        .select('*')
        .eq('subject', subject)
        .eq('exam_year', String(year))
        .eq('question_type', type);
      if (error) {
        console.error('[Supabase] getPYQs error:', error);
      } else if (data && data.length > 0) {
        return data.map(row => normalizeQuestionRow<PYQQuestion>(row));
      } else {
        console.warn(`[Supabase] getPYQs returned 0 rows from class_12_pyq_questions for subject="${subject}", year="${year}", type="${type}". Check table data or RLS SELECT policy.`);
      }
    } catch (e) {
      console.error('[Supabase] getPYQs exception:', e);
    }

    const matched = COMPREHENSIVE_PYQS.filter(q => 
      q.subject.toLowerCase() === subject.toLowerCase() && 
      q.question_type === type
    );
    return matched.length > 0 ? matched : COMPREHENSIVE_PYQS.filter(q => q.question_type === type);
  },

  // Store only videoId or maxresdefault.jpg URL so cached videos load in full 1080p HD
  saveCachedVideo: async (video: { id: string; title: string; duration?: string; channelTitle?: string }) => {
    try {
      const hdThumbnailUrl = `https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`;
      const record = {
        video_id: video.id,
        title: video.title,
        duration: video.duration || '',
        channel_title: video.channelTitle || '',
        thumbnail_url: hdThumbnailUrl,
        updated_at: new Date().toISOString()
      };
      await supabase.from('cached_videos').upsert(record, { onConflict: 'video_id' });
      return record;
    } catch (e) {
      const hdThumbnailUrl = `https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`;
      const localData = {
        videoId: video.id,
        title: video.title,
        thumbnailUrl: hdThumbnailUrl,
        duration: video.duration
      };
      localStorage.setItem(`cached_video_${video.id}`, JSON.stringify(localData));
      return localData;
    }
  }
};
