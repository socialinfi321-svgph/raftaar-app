-- ALL STUDENTS. Only reads. Paste it into the SQL editor of the Supabase dashboard; the app cannot reach it.
-- It shows private data of students: do not share the result.
select p.full_name as name, p.mobile_number as mobile, p.district as city, p.board, p.class_level as class, p.exam_language as exam_medium,
  coalesce(p.email, case when u.email !~* '@raftaar\.(local|app)$' then u.email end) as email,
  (u.created_at at time zone 'Asia/Kolkata')::date as joined,
  coalesce(p.onboarding_done, false) as form_complete, p.marketing_consent as study_updates_ok
from auth.users u left join public.profiles p on p.id = u.id
order by u.created_at desc;
