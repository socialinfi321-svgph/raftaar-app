-- TESTS ON THE CHAPTERS A STUDENT WATCHES. Run after search-for-you.sql. chapter-tests-undo.sql takes it back.
-- Only functions. No table, question, video or row of a student is changed.

-- 1. A test is offered after 5 minutes of a chapter (before: 10)
CREATE OR REPLACE FUNCTION public.get_my_tests()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as (select auth.uid() as id),
  bank as (select lower(subject) s, chapter_name_en c, min(subject) as subject, count(*)::integer n from public.class_12_questions where correct_option is not null group by 1, 2),
  tested as (select lower(a.subject) s, a.chapter_name_en c, max(a.created_at) at from (
      select subject, chapter_name_en, session_id, max(created_at) created_at from public.test_answers where user_id = (select id from me)
      group by 1, 2, 3 having count(*) >= 5) a group by 1, 2),
  seen as (select v.chapter_id, sum(least(w.seconds_watched, 7200))::integer seconds, max(w.last_watched_at) at
    from public.watch_history w join public.youtube_videos v on v.video_id = w.video_id
      join public.chapters c on c.id = v.chapter_id and c.class_level = '12'
      left join tested t on t.s = c.subject and t.c = c.chapter_name_en
    where w.user_id = (select id from me) and w.last_watched_at > greatest(coalesce(t.at, '-infinity'), now() - interval '30 days') group by 1),
  weak as (select c.id, w.wrong from public.weak_chapters((select id from me)) w join public.chapters c
      on c.class_level = w.class_level and c.subject = w.subject and c.chapter_name_en = w.chapter_name_en
      left join tested t on t.s = c.subject and t.c = c.chapter_name_en
    where w.wrong >= 5 and coalesce(t.at, '-infinity') < now() - interval '1 day')
  select coalesce(jsonb_agg(to_jsonb(x) - 'o' order by o), '[]'::jsonb) from (
    select c.id as chapter_id, b.subject, case when c.chapter_name_en = upper(c.chapter_name_en) then initcap(c.chapter_name_en) else c.chapter_name_en end as chapter, c.chapter_name_hi as chapter_hi,
      case when b.n >= 60 then 40 else least(b.n, 30) end as questions, k.wrong, s.seconds / 60 as minutes_watched,
      row_number() over (order by k.wrong is not null desc, k.wrong desc, s.at desc nulls last, c.id) as o
    from public.chapters c join bank b on b.s = c.subject and b.c = c.chapter_name_en
      left join seen s on s.chapter_id = c.id left join weak k on k.id = c.id
    where c.class_level = '12' and (s.seconds >= 300 or k.wrong is not null)
      and not exists (select 1 from public.hidden_tests h where h.user_id = (select id from me) and h.chapter_id = c.id and h.hidden_until > now())
    order by o limit 10) x
$function$;

-- 2. Only questions of that chapter (before: also mistakes from other chapters)
create or replace function public.get_test_questions(p_chapter_id integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); ch public.chapters; total integer; size integer; ids bigint[]; right_now bigint[]; wrong_now bigint[];
begin
  select * into ch from public.chapters where id = p_chapter_id and class_level = '12';
  if me is null or ch.id is null then return '[]'::jsonb; end if;
  select count(*) into total from public.class_12_questions where lower(subject) = ch.subject and chapter_name_en = ch.chapter_name_en and correct_option is not null;
  if total = 0 then return '[]'::jsonb; end if;
  size := case when total >= 60 then 40 else least(total, 30) end;
  -- The last answer to each question of this chapter
  select array_agg(question_id) filter (where is_correct and created_at > now() - interval '7 days'), array_agg(question_id) filter (where not is_correct) into right_now, wrong_now from (
    select distinct on (a.question_id) a.question_id, a.is_correct, a.created_at from public.test_answers a
    where a.user_id = me and a.question_source = 'class_12' and a.is_correct is not null and lower(a.subject) = ch.subject and a.chapter_name_en = ch.chapter_name_en order by a.question_id, a.created_at desc) x;
  -- A quarter of the test is what went wrong last time, then questions not answered right this week, the others only when there are too few
  ids := array(select id from public.class_12_questions where id = any (wrong_now) and lower(subject) = ch.subject and chapter_name_en = ch.chapter_name_en and correct_option is not null order by random() limit round(size * 0.25));
  ids := ids || array(select id from public.class_12_questions where lower(subject) = ch.subject and chapter_name_en = ch.chapter_name_en and correct_option is not null and id <> all (ids)
    order by id = any (coalesce(right_now, '{}')), random() limit size - cardinality(ids));
  return coalesce((select jsonb_agg(to_jsonb(q) order by random()) from public.class_12_questions q where q.id = any (ids)), '[]'::jsonb);
end $$;

-- 3. Finished tests with the name of their chapter, only the own ones
create or replace function public.get_my_reports() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'chapterId', c.id, 'subject', coalesce(s.subject, 'Test'),
      'chapter', coalesce(case when a.chapter = upper(a.chapter) then initcap(a.chapter) else a.chapter end, coalesce(s.subject, '') || ' test'),
      'correct', s.correct_count, 'wrong', s.wrong_count, 'skipped', s.skipped_count, 'seconds', coalesce(s.time_taken_seconds, 0), 'at', s.created_at) order by s.created_at desc), '[]'::jsonb)
  from (select * from public.user_test_sessions where user_id = (select auth.uid()) order by created_at desc limit 50) s
    -- the name of the chapter, when the whole test was about one
    left join lateral (select min(t.chapter_name_en) chapter, min(lower(t.subject)) subject from public.test_answers t where t.session_id = s.id having count(distinct t.chapter_name_en) = 1) a on true
    left join public.chapters c on c.class_level = '12' and c.subject = a.subject and c.chapter_name_en = a.chapter
$$;
revoke all on function public.get_my_reports() from public, anon;
grant execute on function public.get_my_reports() to authenticated;
