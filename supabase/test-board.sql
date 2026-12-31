-- REPORTS OF ALL TESTS. Run after chapter-tests.sql. test-board-undo.sql takes it back.
-- One new function that only reads. No table, row, policy or older function is changed.

-- The finished tests of the signed-in student with saved answers, newest first, and how each chapter is going.
create function public.get_my_test_board() returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select a.session_id, a.position, a.is_correct, a.created_at, lower(a.subject) s, a.chapter_name_en c
    from public.test_answers a where a.user_id = (select auth.uid())
  ), whole as (
    select session_id, count(distinct (s, c)) n, min(s) s, min(c) c from mine group by 1
  ), tests as (
    select t.id, t.test_type, t.subject, t.correct_count, t.wrong_count, t.skipped_count, t.time_taken_seconds, t.created_at, w.n, w.s, w.c
    from whole w join public.user_test_sessions t on t.id = w.session_id and t.user_id = (select auth.uid())
    order by t.created_at desc limit 200
  ), topics as (
    -- the last 30 answers of a chapter, so getting better is seen
    select s, c, count(*) done, count(*) filter (where is_correct) good from (
      select s, c, is_correct, row_number() over (partition by s, c order by created_at desc, position desc) k
      from mine where is_correct is not null and s is not null and c is not null) x
    where k <= 30 group by 1, 2 having count(*) >= 5
  )
  select jsonb_build_object(
    'tests', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'kind', case when t.subject = 'Mixed Shorts' then 'shorts' when t.test_type = 'Mock' then 'suggested' else lower(t.test_type) end,
        'chapterId', ch.id, 'subject', coalesce(t.subject, 'Test'), 'chapters', t.n,
        'chapter', case when t.n = 1 then case when t.c = upper(t.c) then initcap(t.c) else t.c end end,
        'correct', t.correct_count, 'wrong', t.wrong_count, 'skipped', t.skipped_count,
        'seconds', coalesce(t.time_taken_seconds, 0), 'at', t.created_at) order by t.created_at desc)
      from tests t left join public.chapters ch on t.n = 1 and ch.class_level = '12' and ch.subject = t.s and ch.chapter_name_en = t.c), '[]'::jsonb),
    'topics', coalesce((select jsonb_agg(jsonb_build_object(
        'chapterId', ch.id, 'subject', initcap(p.s), 'chapter', case when p.c = upper(p.c) then initcap(p.c) else p.c end,
        'done', p.done, 'correct', p.good) order by p.good::real / p.done, p.done desc, p.c)
      from topics p left join public.chapters ch on ch.class_level = '12' and ch.subject = p.s and ch.chapter_name_en = p.c), '[]'::jsonb))
$$;
revoke all on function public.get_my_test_board() from public, anon;
grant execute on function public.get_my_test_board() to authenticated;
