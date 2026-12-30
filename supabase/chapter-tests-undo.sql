-- Takes chapter-tests.sql back. No row was changed by it.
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
    where c.class_level = '12' and (s.seconds >= 600 or k.wrong is not null)
      and not exists (select 1 from public.hidden_tests h where h.user_id = (select id from me) and h.chapter_id = c.id and h.hidden_until > now())
    order by o limit 10) x
$function$;

CREATE OR REPLACE FUNCTION public.get_test_questions(p_chapter_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); ch public.chapters; total integer; size integer; ids bigint[]; done bigint[];
begin
  select * into ch from public.chapters where id = p_chapter_id and class_level = '12';
  if me is null or ch.id is null then return '[]'::jsonb; end if;
  select count(*) into total from public.class_12_questions where lower(subject) = ch.subject and chapter_name_en = ch.chapter_name_en and correct_option is not null;
  if total = 0 then return '[]'::jsonb; end if;
  size := case when total >= 60 then 40 else least(total, 30) end;
  done := array(select distinct question_id from public.test_answers where user_id = me and question_source = 'class_12' and is_correct and created_at > now() - interval '7 days');

  ids := array(select id from public.class_12_questions where lower(subject) = ch.subject and chapter_name_en = ch.chapter_name_en and correct_option is not null
    and id <> all (done) order by random() limit round(size * 0.6));
  -- The last answer to it was wrong
  ids := ids || array(select question_id from (
      select distinct on (a.question_id) a.question_id, a.is_correct from public.test_answers a
      where a.user_id = me and a.question_source = 'class_12' and a.is_correct is not null order by a.question_id, a.created_at desc) x
    join public.class_12_questions q on q.id = x.question_id
    where not x.is_correct and q.correct_option is not null and x.question_id <> all (ids || done) order by lower(q.subject) = ch.subject desc, random() limit round(size * 0.25));
  ids := ids || array(select q.id from public.class_12_questions q join public.user_learning u on u.user_id = me and u.class_level = '12' and u.subject = lower(q.subject)
      and u.chapter_name_en = q.chapter_name_en and u.chapter_name_en <> ch.chapter_name_en and greatest(u.interest_at, u.last_test_at) > now() - interval '30 days' and (u.interest > 0 or u.questions_done > 0)
    where q.correct_option is not null and q.id <> all (ids || done) order by lower(q.subject) = ch.subject desc, random() limit round(size * 0.15));
  ids := ids || array(select id from public.class_12_questions where lower(subject) = ch.subject and correct_option is not null and id <> all (ids || done)
    order by chapter_name_en = ch.chapter_name_en desc, random() limit greatest(size - cardinality(ids), 0));
  return coalesce((select jsonb_agg(to_jsonb(q) order by random()) from public.class_12_questions q where q.id = any (ids)), '[]'::jsonb);
end $function$;

drop function public.get_my_reports();
