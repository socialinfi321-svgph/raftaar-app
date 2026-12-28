-- THE STUDENT'S MEMORY: which class, chapters, language and weak chapters. Run after video-search.sql and video-search-old-videos.sql.
-- No old row, policy or trigger is changed. Three functions of learning-history.sql get a new body
-- (record_watch, save_test_answers, clear_my_history); the app calls them exactly as before.
-- student-memory-undo.sql takes everything back.

-- 1. WHAT IS REMEMBERED ---------------------------------------------------------
alter table public.user_learning add column signals integer not null default 0;   -- how many searches, videos and tests said so

create table public.student_memory (
  user_id uuid primary key references auth.users(id) on delete cascade,
  hindi real not null default 0,        -- searches and videos in Hindi
  english real not null default 0,      -- profiles.exam_language is not used: it is "English" for everyone
  cleared_at timestamptz                -- "History saaf karo": older test answers no longer make a chapter weak
);
alter table public.student_memory enable row level security;
revoke all on public.student_memory from anon, authenticated;

-- 2. LEARNING --------------------------------------------------------------------
-- One sign, on the subject (chapter '') and on the chapter. Subject '' = only the class is known.
create function public.learn_signal(p_user uuid, p_class text, p_subject text, p_chapter text, p_points real, p_signal boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or (p_class is null and p_subject is null) then return; end if;
  perform public.add_interest(p_user, p_class, coalesce(p_subject, ''), '', p_points);
  if coalesce(p_chapter, '') <> '' then perform public.add_interest(p_user, p_class, coalesce(p_subject, ''), p_chapter, p_points); end if;
  if p_signal then
    update public.user_learning set signals = signals + 1 where user_id = p_user and class_level = coalesce(p_class, '')
      and subject = lower(coalesce(p_subject, '')) and chapter_name_en in ('', coalesce(p_chapter, ''));
  end if;
end $$;

-- Newer signs weigh more: at 30 both sides are halved, so a student who changes language is noticed.
create function public.learn_medium(p_user uuid, p_medium text) returns void
language sql security definer set search_path = '' as $$
  insert into public.student_memory as m (user_id, hindi, english)
    select p_user, (p_medium = 'hindi')::integer, (p_medium = 'english')::integer where p_user is not null and p_medium is not null
  on conflict (user_id) do update set
    hindi = case when m.hindi + m.english >= 30 then m.hindi / 2 else m.hindi end + excluded.hindi,
    english = case when m.hindi + m.english >= 30 then m.english / 2 else m.english end + excluded.english
$$;

-- The class with the most interest. sure = 3 signs or more; before that it is only a guess. Never locked.
create function public.student_classes(p_user uuid) returns table (class_level text, interest real, signals integer, sure boolean)
language sql stable security definer set search_path = '' as $$
  select u.class_level, sum(u.interest * power(0.5, extract(epoch from now() - u.interest_at) / (14 * 86400)))::real as i, sum(u.signals)::integer, sum(u.signals) >= 3
  from public.user_learning u where u.user_id = p_user and u.class_level <> '' and u.chapter_name_en = ''
  group by 1 having sum(u.interest) > 0 order by i desc, 1
$$;

-- 5 questions done and 40% wrong, counted on the last 20 answers of the chapter: it goes away once the student improves.
create function public.weak_chapters(p_user uuid) returns table (class_level text, subject text, chapter_name_en text, done integer, wrong integer)
language sql stable security definer set search_path = '' as $$
  select '12', s, c, count(*)::integer, (count(*) filter (where not ok))::integer from (
    select lower(a.subject) s, a.chapter_name_en c, a.is_correct ok, row_number() over (partition by lower(a.subject), a.chapter_name_en order by a.created_at desc, a.position desc) k
    from public.test_answers a where a.user_id = p_user and a.is_correct is not null and a.subject is not null and a.chapter_name_en is not null
      and a.created_at > coalesce((select cleared_at from public.student_memory where user_id = p_user), '-infinity')) x
  where k <= 20 group by 2, 3 having count(*) >= 5 and count(*) filter (where not ok) >= 0.4 * count(*)
  order by (count(*) filter (where not ok))::real / count(*) desc, 2, 3
$$;

-- Same answer as before, now read from the memory instead of worked out again for each search.
create or replace function public.student_medium(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when hindi >= 3 and hindi >= 2 * english then 'hindi' when english >= 3 and english >= 2 * hindi then 'english' end
  from public.student_memory where user_id = p_user
$$;

-- 3. SEARCHES ----------------------------------------------------------------------
-- A new search: +2. The first video opened from it: +2 on that video's class, subject and chapter.
create function public.learn_from_search() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m public.search_meaning; mine text; one_class boolean; t record; v record;
begin
  if tg_op = 'UPDATE' then
    select y.class_level, coalesce(c.subject, y.subject) as subject, c.chapter_name_en into v
      from public.youtube_videos y left join public.chapters c on c.id = y.chapter_id where y.video_id = new.clicked_video_id;
    if found then perform public.learn_signal(new.user_id, v.class_level, v.subject, v.chapter_name_en, 2, false); end if;
    return null;
  end if;
  if exists (select 1 from public.search_history where user_id = new.user_id and id <> new.id and lower(btrim(query)) = lower(btrim(new.query))
             and created_at > new.created_at - interval '1 hour') then return null; end if;

  m := public.read_search(new.query);
  perform public.learn_medium(new.user_id, m.medium);
  if m.chapters is null then
    perform public.learn_signal(new.user_id, m.class_level, m.subjects[1], '', 2, m.class_level is not null);
    return null;
  end if;
  -- "vidyut dhara" is a chapter of class 10 and of class 12: the student's own class if known, else half each. Either way no sign of the class.
  m.chapters := coalesce(m.named, m.chapters);
  select count(distinct c.class_level) = 1 into one_class from public.chapters c where c.id = any (m.chapters);
  select s.class_level into mine from public.student_classes(new.user_id) s
    where s.class_level in (select class_level from public.chapters where id = any (m.chapters)) limit 1;
  for t in select c.*, 2.0 / count(*) over () as points, one_class and row_number() over (order by c.id) = 1 as sign
           from public.chapters c where c.id = any (m.chapters) and (mine is null or c.class_level = mine) order by c.id loop
    perform public.learn_signal(new.user_id, t.class_level, t.subject, t.chapter_name_en, t.points::real, t.sign);
  end loop;
  return null;
exception when others then
  return null; -- must never stop a search from being saved
end $$;
create trigger search_history_learn_new after insert on public.search_history for each row execute function public.learn_from_search();
create trigger search_history_learn_click after update on public.search_history for each row
  when (old.clicked_video_id is null and new.clicked_video_id is not null) execute function public.learn_from_search();

-- 4. VIDEOS (new body: adds the chapter, the language and the limit of 20) ----------------
create or replace function public.record_watch(p_video_id text, p_seconds integer, p_position integer, p_duration integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_seconds integer := least(greatest(coalesce(p_seconds, 0), 0), 60);
  v record;
  before integer; points real; first_minute boolean;
begin
  if v_user is null or v_seconds = 0 then return; end if;
  select y.channel_id, y.subject, y.class_level, c.subject as chapter_subject, c.chapter_name_en, s.medium into v
    from public.youtube_videos y left join public.chapters c on c.id = y.chapter_id
    left join public.video_search s on s.video_id = y.video_id where y.video_id = p_video_id;
  if not found then return; end if;
  -- The lock keeps two calls at the same moment from counting the same minute twice.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text || p_video_id, 0));
  before := coalesce((select seconds_watched from public.watch_history where user_id = v_user and video_id = p_video_id), 0);

  insert into public.watch_history as w (user_id, video_id, channel_id, subject, class_level, seconds_watched, position_seconds, duration_seconds)
  values (v_user, p_video_id, v.channel_id, v.subject, v.class_level, v_seconds, greatest(coalesce(p_position, 0), 0), greatest(coalesce(p_duration, 0), 0))
  on conflict (user_id, video_id) do update
    set seconds_watched = w.seconds_watched + excluded.seconds_watched,
        position_seconds = excluded.position_seconds,
        duration_seconds = greatest(w.duration_seconds, excluded.duration_seconds),
        channel_id = excluded.channel_id, subject = excluded.subject, class_level = excluded.class_level,
        last_watched_at = now();

  -- 1 point per minute, never more than 20 for one video. A video is a sign of the class only after its first minute.
  points := least(20, (before + v_seconds) / 60.0) - least(20, before / 60.0);
  first_minute := before < 60 and before + v_seconds >= 60;
  perform public.learn_signal(v_user, v.class_level, coalesce(v.chapter_subject, v.subject), v.chapter_name_en, points, first_minute);
  if first_minute then perform public.learn_medium(v_user, v.medium); end if;
end $$;

-- 5. TESTS (new body: adds +3) --------------------------------------------------------------
create or replace function public.save_test_answers(p_session_id uuid, p_source text, p_answers jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
  t record;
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

  -- +3 for the test, shared between the chapters of the questions that were answered. Saving the same test again adds nothing.
  if v_count > 0 then
    for t in select lower(subject) as subject, coalesce(chapter_name_en, '') as chapter,
               3.0 * count(*) / sum(count(*)) over () as points, row_number() over (order by count(*) desc) as k
             from public.test_answers where session_id = p_session_id and subject is not null and is_correct is not null group by 1, 2 order by 1, 2 loop
      perform public.learn_signal(v_user, '12', t.subject, t.chapter, t.points::real, t.k = 1);
    end loop;
  end if;
  return v_count;
end $$;

-- 6. "HISTORY SAAF KARO" (new body: also forgets language and weak chapters; marks stay) ------
create or replace function public.clear_my_history()
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then return; end if;
  delete from public.search_history where user_id = v_user;
  delete from public.watch_history where user_id = v_user;
  delete from public.user_learning where user_id = v_user and last_test_at is null;
  update public.user_learning set interest = 0, signals = 0, interest_at = now() where user_id = v_user;
  -- Marks stay in test_answers, but only newer answers count as weak chapters from now on.
  insert into public.student_memory (user_id, cleared_at) values (v_user, now())
    on conflict (user_id) do update set hindi = 0, english = 0, cleared_at = now();
end $$;

revoke execute on function public.learn_signal(uuid, text, text, text, real, boolean), public.learn_medium(uuid, text), public.student_classes(uuid),
  public.weak_chapters(uuid), public.learn_from_search() from public, anon, authenticated;
