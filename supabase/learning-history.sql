-- Learning history: what a student searched, watched and answered, and what that says about each chapter.
-- Adds only. No existing table, row, policy or trigger is changed.

-- 1. SEARCH HISTORY ---------------------------------------------------------
create table public.search_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  query text not null check (char_length(query) between 1 and 200),
  results_count integer,
  clicked_video_id text,
  created_at timestamptz not null default now()
);
create index idx_search_history_user on public.search_history (user_id, created_at desc);
alter table public.search_history enable row level security;
create policy "own searches: read"   on public.search_history for select to authenticated using ((select auth.uid()) = user_id);
create policy "own searches: add"    on public.search_history for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own searches: click"  on public.search_history for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own searches: delete" on public.search_history for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.search_history from anon, authenticated;
grant select, delete on public.search_history to authenticated;
grant insert (id, query, results_count) on public.search_history to authenticated;
grant update (clicked_video_id) on public.search_history to authenticated;

-- 2. WATCH HISTORY (one row per student and video) ----------------------------
-- No foreign key on video_id: a video removed from YouTube must not erase the student's history.
create table public.watch_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  channel_id text,
  subject text,
  class_level text,
  seconds_watched integer not null default 0,
  position_seconds integer not null default 0,
  duration_seconds integer not null default 0,
  first_watched_at timestamptz not null default now(),
  last_watched_at timestamptz not null default now(),
  primary key (user_id, video_id)
);
create index idx_watch_history_recent on public.watch_history (user_id, last_watched_at desc);
alter table public.watch_history enable row level security;
create policy "own videos: read"   on public.watch_history for select to authenticated using ((select auth.uid()) = user_id);
create policy "own videos: delete" on public.watch_history for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.watch_history from anon, authenticated;
grant select, delete on public.watch_history to authenticated; -- written only through record_watch()

-- 3. TEST ANSWERS (which question was in which test) ---------------------------
create table public.test_answers (
  session_id uuid not null references public.user_test_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_source text not null check (question_source in ('class_12', 'class_12_pyq')),
  question_id bigint not null,
  position integer not null default 0,
  chosen_option text check (chosen_option in ('A', 'B', 'C', 'D')), -- null = skipped
  is_correct boolean,                                                -- null = skipped
  subject text,
  chapter_name_en text,
  created_at timestamptz not null default now(),
  primary key (session_id, question_source, question_id)
);
create index idx_test_answers_user on public.test_answers (user_id, created_at desc);
alter table public.test_answers enable row level security;
create policy "own answers: read" on public.test_answers for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.test_answers from anon, authenticated;
grant select on public.test_answers to authenticated; -- written only through save_test_answers()

-- 4. USER LEARNING (summary per subject and chapter; chapter '' = the whole subject) --
create table public.user_learning (
  user_id uuid not null references auth.users(id) on delete cascade,
  class_level text not null default '',
  subject text not null,
  chapter_name_en text not null default '',
  interest real not null default 0,          -- halves every 14 days, see add_interest()
  interest_at timestamptz not null default now(),
  questions_done integer not null default 0,
  questions_wrong integer not null default 0,
  last_test_at timestamptz,
  primary key (user_id, class_level, subject, chapter_name_en)
);
alter table public.user_learning enable row level security;
create policy "own learning: read" on public.user_learning for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.user_learning from anon, authenticated;
grant select on public.user_learning to authenticated;

-- 5. FUNCTIONS ----------------------------------------------------------------
-- Internal: raise the interest score. Old interest fades, so this week's chapter wins over last month's.
create function public.add_interest(p_user uuid, p_class text, p_subject text, p_chapter text, p_points real)
returns void language sql security definer set search_path = '' as $$
  insert into public.user_learning as u (user_id, class_level, subject, chapter_name_en, interest, interest_at)
  values (p_user, coalesce(p_class, ''), lower(p_subject), coalesce(p_chapter, ''), p_points, now())
  on conflict (user_id, class_level, subject, chapter_name_en) do update
    set interest = u.interest * power(0.5, extract(epoch from now() - u.interest_at) / (14 * 86400)) + excluded.interest,
        interest_at = now();
$$;
revoke all on function public.add_interest(uuid, text, text, text, real) from public, anon, authenticated;

-- The app calls this about every 24 seconds of real playing time.
create function public.record_watch(p_video_id text, p_seconds integer, p_position integer, p_duration integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_seconds integer := least(greatest(coalesce(p_seconds, 0), 0), 60);
  v record;
begin
  if v_user is null or v_seconds = 0 then return; end if;
  select y.channel_id, y.subject, y.class_level into v from public.youtube_videos y where y.video_id = p_video_id;
  if not found then return; end if;

  insert into public.watch_history as w (user_id, video_id, channel_id, subject, class_level, seconds_watched, position_seconds, duration_seconds)
  values (v_user, p_video_id, v.channel_id, v.subject, v.class_level, v_seconds, greatest(coalesce(p_position, 0), 0), greatest(coalesce(p_duration, 0), 0))
  on conflict (user_id, video_id) do update
    set seconds_watched = w.seconds_watched + excluded.seconds_watched,
        position_seconds = excluded.position_seconds,
        duration_seconds = greatest(w.duration_seconds, excluded.duration_seconds),
        channel_id = excluded.channel_id, subject = excluded.subject, class_level = excluded.class_level,
        last_watched_at = now();

  if v.subject is not null then
    perform public.add_interest(v_user, v.class_level, v.subject, '', v_seconds / 60.0); -- 1 point per minute
  end if;
end $$;
revoke all on function public.record_watch(text, integer, integer, integer) from public, anon;
grant execute on function public.record_watch(text, integer, integer, integer) to authenticated;

-- Saves every question of one finished test. Right or wrong is decided here, not by the phone.
-- p_answers: [{"id": 12, "option": "B"}, {"id": 13, "option": null}, ...]
create function public.save_test_answers(p_session_id uuid, p_source text, p_answers jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null or not exists (select 1 from public.user_test_sessions s where s.id = p_session_id and s.user_id = v_user) then
    raise exception 'test not found';
  end if;
  if p_source not in ('class_12', 'class_12_pyq') or jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) > 500 then
    raise exception 'bad answers';
  end if;

  with given as (
    select distinct on (id) id, pos, opt from (
      select (a.v ->> 'id')::bigint as id, a.n::integer as pos,
             case when upper(a.v ->> 'option') in ('A','B','C','D') then upper(a.v ->> 'option') end as opt
      from jsonb_array_elements(p_answers) with ordinality a(v, n)
    ) x order by id, pos
  ), bank as (
    select q.id, q.subject, q.chapter_name_en, q.correct_option from public.class_12_questions q
      where p_source = 'class_12' and q.id in (select id from given)
    union all
    select q.id, q.subject, q.chapter_name_en, q.correct_option from public.class_12_pyq_questions q
      where p_source = 'class_12_pyq' and q.id in (select id from given)
  ), saved as (
    insert into public.test_answers (session_id, user_id, question_source, question_id, position, chosen_option, is_correct, subject, chapter_name_en)
    select p_session_id, v_user, p_source, g.id, g.pos, g.opt, case when g.opt is not null then g.opt = b.correct_option end, b.subject, b.chapter_name_en
    from given g join bank b on b.id = g.id
    on conflict do nothing
    returning subject, chapter_name_en, is_correct
  ), summed as (
    insert into public.user_learning as u (user_id, class_level, subject, chapter_name_en, questions_done, questions_wrong, last_test_at)
    select v_user, '12', lower(subject), coalesce(chapter_name_en, ''), count(is_correct), count(*) filter (where not is_correct), now()
    from saved where subject is not null group by 3, 4 having count(is_correct) > 0
    on conflict (user_id, class_level, subject, chapter_name_en) do update
      set questions_done = u.questions_done + excluded.questions_done,
          questions_wrong = u.questions_wrong + excluded.questions_wrong,
          last_test_at = now()
  )
  select count(*) into v_count from saved;
  return v_count;
end $$;
revoke all on function public.save_test_answers(uuid, text, jsonb) from public, anon;
grant execute on function public.save_test_answers(uuid, text, jsonb) to authenticated;

-- "History saaf karo": removes the student's own searches, watched videos and the interest built from them.
-- Test results stay, because they are the student's marks.
create function public.clear_my_history()
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then return; end if;
  delete from public.search_history where user_id = v_user;
  delete from public.watch_history where user_id = v_user;
  delete from public.user_learning where user_id = v_user and last_test_at is null;
  update public.user_learning set interest = 0, interest_at = now() where user_id = v_user;
end $$;
revoke all on function public.clear_my_history() from public, anon;
grant execute on function public.clear_my_history() to authenticated;
