-- Takes student-profile.sql back. Run the earlier app version together with it.
-- What students typed is NOT deleted: the new columns stay, unused. XP earned meanwhile stays too.
-- WARNING: this also opens again what was open before (leaderboard and daily numbers without a login).
-- FIRST switch Google off in Supabase: without the locks on new accounts, anyone can sign up with somebody else's Gmail.
-- All or nothing: one error anywhere and the database stays exactly as it was.

begin;
set local lock_timeout = '10s'; -- rather stop than keep students waiting

-- The rights as they were
grant all on public.profiles, public.user_interactions, public.daily_user_stats_table, public.daily_user_stats, public.leaderboard_view to anon, authenticated;
drop policy "own profile: read" on public.profiles;
create or replace view public.leaderboard_view as
  select id, full_name, avatar_url, total_xp, weekly_xp, current_level, current_badge,
    rank() over (order by total_xp desc) as global_rank
  from public.profiles;

-- The triggers and their functions as they were
alter table public.user_interactions enable trigger on_interaction_xp;
alter table public.user_interactions enable trigger on_interaction_daily_stats;
create or replace function public.handle_interaction() returns trigger language plpgsql security definer as $$
DECLARE
  points int := 4; 
BEGIN
  -- A. XP UPDATE (COALESCE use kiya taaki NULL issue na aaye)
  IF NEW.is_correct = TRUE THEN
    UPDATE public.profiles
    SET total_xp = COALESCE(total_xp, 0) + points,
        weekly_xp = COALESCE(weekly_xp, 0) + points,
        last_active_at = now()
    WHERE id = NEW.user_id;
  END IF;

  -- B. DASHBOARD UPDATE
  IF NEW.is_correct IS NOT NULL THEN
      INSERT INTO public.daily_user_stats (user_id, date, questions_attempted, questions_correct, questions_wrong, total_time_spent_sec)
      VALUES (
        NEW.user_id, CURRENT_DATE, 
        1, 
        CASE WHEN NEW.is_correct THEN 1 ELSE 0 END, 
        CASE WHEN NEW.is_correct THEN 0 ELSE 1 END, 
        COALESCE(NEW.time_spent_seconds, 0)
      )
      ON CONFLICT (user_id, date) DO UPDATE SET
        questions_attempted = daily_user_stats.questions_attempted + 1,
        questions_correct = daily_user_stats.questions_correct + EXCLUDED.questions_correct,
        questions_wrong = daily_user_stats.questions_wrong + EXCLUDED.questions_wrong,
        total_time_spent_sec = daily_user_stats.total_time_spent_sec + EXCLUDED.total_time_spent_sec;
  END IF;

  RETURN NEW;
END;
$$;
alter function public.handle_interaction() reset all;
create or replace function public.handle_new_user() returns trigger language plpgsql security definer as $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url, total_xp, weekly_xp, current_level, current_badge)
  VALUES (
    new.id, 
    new.raw_user_meta_data->>'full_name', 
    new.raw_user_meta_data->>'avatar_url',
    0, 0, 1, 'Rookie'
  );
  RETURN new;
END;
$$;
alter function public.handle_new_user() reset all;

drop function public.guard_account() cascade;  -- with its trigger on auth.users
drop function public.guard_identity() cascade; -- with its trigger on auth.identities
drop function public.submit_answers(jsonb);
drop function public.save_my_profile(jsonb);
drop function public.is_person_name(text);
drop function public.ensure_profile(uuid);
drop table public.question_xp; -- made again from user_interactions when the file is run again

commit;
