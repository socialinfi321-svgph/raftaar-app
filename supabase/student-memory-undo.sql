-- Takes away everything student-memory.sql added and puts the old functions back. No search, video or test row is touched.
drop trigger if exists search_history_learn_new on public.search_history;
drop trigger if exists search_history_learn_click on public.search_history;

create or replace function public.record_watch(p_video_id text, p_seconds integer, p_position integer, p_duration integer)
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

create or replace function public.save_test_answers(p_session_id uuid, p_source text, p_answers jsonb)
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

create or replace function public.clear_my_history()
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then return; end if;
  delete from public.search_history where user_id = v_user;
  delete from public.watch_history where user_id = v_user;
  delete from public.user_learning where user_id = v_user and last_test_at is null;
  update public.user_learning set interest = 0, interest_at = now() where user_id = v_user;
end $$;

create or replace function public.student_medium(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when hi >= 3 and hi >= 2 * en then 'hindi' when en >= 3 and en >= 2 * hi then 'english' end from (
    select count(*) filter (where medium = 'hindi') hi, count(*) filter (where medium = 'english') en from (
      (select (public.read_search(query)).medium from (select distinct on (lower(btrim(query))) query, created_at from
          (select query, created_at from public.search_history where user_id = p_user order by created_at desc limit 8) a order by lower(btrim(query))) q)
      union all
      (select s.medium from public.watch_history w join public.video_search s on s.video_id = w.video_id
        where w.user_id = p_user and w.seconds_watched >= 60 order by w.last_watched_at desc limit 30)) x) y
$$;

drop function if exists public.learn_from_search(), public.learn_signal(uuid, text, text, text, real, boolean), public.learn_medium(uuid, text),
  public.student_classes(uuid), public.weak_chapters(uuid);
drop table if exists public.student_memory;
alter table public.user_learning drop column if exists signals;
