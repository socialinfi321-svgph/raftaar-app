-- PROFILE FORM, OWN-ROW-ONLY PROFILES, XP THAT ONLY THE SERVER GIVES, AND LOCKS ON NEW ACCOUNTS. student-profile-undo.sql takes it back.
-- No row, column, policy or trigger is deleted. XP and daily numbers that exist stay as they are.
-- All or nothing: one error anywhere and the database stays exactly as it was.

begin;
set local lock_timeout = '10s'; -- rather stop than keep students waiting

-- 1. WHAT THE FORM SAVES ------------------------------------------------------
-- full_name, mobile_number, district and exam_language are in the table already.
alter table public.profiles
  add column if not exists email text,
  add column if not exists board text check (board in ('Bihar Board', 'CBSE', 'Other')),
  add column if not exists class_level text check (class_level in ('9', '10', '11', '12')),
  add column if not exists mobile_verified boolean not null default false,
  add column if not exists marketing_consent boolean,              -- null: never asked
  add column if not exists marketing_consent_at timestamptz,
  add column if not exists guardian_confirmed_at timestamptz,      -- "I am 18, or my parent/guardian allows this"
  add column if not exists onboarding_done boolean not null default false;

-- 2. EVERY LOGIN GETS A PROFILE -------------------------------------------------
-- The exam medium stays empty until the student chooses it.
create function public.ensure_profile(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.profiles (id, full_name, avatar_url, email, exam_language, total_xp, weekly_xp, current_level, current_badge)
  select u.id, coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
         coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture'),
         case when u.email !~* '@raftaar\.(local|app)$' then u.email end, null, 0, 0, 1, 'Rookie'
  from auth.users u where u.id = p_user
  on conflict (id) do nothing
$$;
revoke all on function public.ensure_profile(uuid) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ensure_profile(new.id);
  return new;
end $$;

-- 3. SAVING THE FORM --------------------------------------------------------------
create function public.is_person_name(p text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(length(p) between 2 and 60 and p ~ '[[:alpha:]ऀ-ॿ]' and p !~ '[0-9@<>{}\\/_|]', false)
$$;

-- Takes any of the answers, so step 1 is kept when the student stops there. An answer that is not valid
-- saves nothing and names its field. onboarding_done is set here only, when all six and the age line are there.
create function public.save_my_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  wrong jsonb := '{}';
  v_name text := btrim(regexp_replace(p ->> 'full_name', '\s+', ' ', 'g'));
  v_city text := btrim(regexp_replace(p ->> 'district', '\s+', ' ', 'g'));
  v_mobile text := regexp_replace(p ->> 'mobile_number', '[\s()-]', '', 'g');
  r public.profiles;
begin
  if me is null then raise exception 'not logged in' using errcode = '42501'; end if;
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'bad profile'; end if;
  v_mobile := regexp_replace(v_mobile, '^(\+91|91(?=[0-9]{10}$)|0(?=[0-9]{10}$))', '');

  if p ? 'full_name' and not public.is_person_name(v_name) then wrong := wrong || '{"full_name": "Enter your full name, letters only"}'; end if;
  if p ? 'mobile_number' and (v_mobile is null or v_mobile !~ '^[6-9][0-9]{9}$' or v_mobile ~ '^(.)\1{9}$') then
    wrong := wrong || '{"mobile_number": "Enter a 10-digit mobile number that starts with 6, 7, 8 or 9"}'; end if;
  if p ? 'district' and not public.is_person_name(v_city) then wrong := wrong || '{"district": "Choose or type your city or district"}'; end if;
  if p ? 'board' and coalesce(p ->> 'board', '') not in ('Bihar Board', 'CBSE', 'Other') then wrong := wrong || '{"board": "Choose your board"}'; end if;
  if p ? 'class_level' and coalesce(p ->> 'class_level', '') not in ('9', '10', '11', '12') then wrong := wrong || '{"class_level": "Choose your class"}'; end if;
  if p ? 'exam_language' and coalesce(p ->> 'exam_language', '') not in ('Hindi', 'English') then
    wrong := wrong || '{"exam_language": "Choose the language you will write the exam in"}'; end if;
  if p ? 'marketing_consent' and jsonb_typeof(p -> 'marketing_consent') <> 'boolean' then wrong := wrong || '{"marketing_consent": "Yes or no"}'; end if;
  if wrong <> '{}' then return jsonb_build_object('saved', false, 'errors', wrong); end if;

  perform public.ensure_profile(me);
  update public.profiles x set
    full_name = coalesce(v_name, x.full_name),
    mobile_verified = x.mobile_verified and (v_mobile is null or v_mobile = x.mobile_number),
    mobile_number = coalesce(v_mobile, x.mobile_number),
    district = coalesce(v_city, x.district),
    board = coalesce(p ->> 'board', x.board),
    class_level = coalesce(p ->> 'class_level', x.class_level),
    exam_language = coalesce(p ->> 'exam_language', x.exam_language),
    marketing_consent_at = case when p ? 'marketing_consent' and (p ->> 'marketing_consent')::boolean is distinct from x.marketing_consent then now() else x.marketing_consent_at end,
    marketing_consent = coalesce((p ->> 'marketing_consent')::boolean, x.marketing_consent),
    guardian_confirmed_at = coalesce(x.guardian_confirmed_at, case when p -> 'guardian_confirmed' = 'true' then now() end),
    email = coalesce(x.email, (select u.email from auth.users u where u.id = me and u.email !~* '@raftaar\.(local|app)$')),
    last_active_at = now()
  where x.id = me;
  update public.profiles x set onboarding_done = true
  where x.id = me and not x.onboarding_done and public.is_person_name(x.full_name) and x.mobile_number ~ '^[6-9][0-9]{9}$'
    and public.is_person_name(x.district) and x.board is not null and x.class_level is not null
    and x.exam_language in ('Hindi', 'English') and x.guardian_confirmed_at is not null;
  select * into r from public.profiles where id = me;
  return jsonb_build_object('saved', true, 'profile', to_jsonb(r));
end $$;
revoke all on function public.is_person_name(text), public.save_my_profile(jsonb) from public, anon, authenticated;
grant execute on function public.save_my_profile(jsonb) to authenticated;

-- 4. ONLY THE OWN ROW, AND NO DIRECT WRITING ---------------------------------------
create policy "own profile: read" on public.profiles for select to authenticated using ((select auth.uid()) = id);
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

-- First name only, no picture, and only for students who are logged in. The columns keep their names.
create or replace view public.leaderboard_view as
  select id,
    case when split_part(btrim(full_name), ' ', 1) ~ '^[^0-9@]{2,}$' then split_part(btrim(full_name), ' ', 1) else 'Student' end as full_name,
    null::text as avatar_url, total_xp, weekly_xp, current_level, current_badge,
    rank() over (order by total_xp desc) as global_rank
  from public.profiles;
revoke all on public.leaderboard_view from anon, authenticated;
grant select on public.leaderboard_view to authenticated;

-- 5. XP: 4 FOR A RIGHT ANSWER, ONCE FOR EACH QUESTION, FROM ONE TRIGGER ---------------
create table public.question_xp (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id bigint not null,
  primary key (user_id, question_id)
);
alter table public.question_xp enable row level security;
revoke all on public.question_xp from anon, authenticated;
-- Questions that gave XP before give none again.
insert into public.question_xp select distinct user_id, question_id from public.user_interactions where is_correct;

create or replace function public.handle_interaction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_correct then
    insert into public.question_xp values (new.user_id, new.question_id) on conflict do nothing;
    if found then
      update public.profiles p set total_xp = n.xp, weekly_xp = coalesce(p.weekly_xp, 0) + 4, current_level = n.xp / 200 + 1,
        current_badge = case when n.xp >= 8000 then 'Platinum' when n.xp >= 5000 then 'Gold' when n.xp >= 2500 then 'Silver' when n.xp >= 1000 then 'Bronze' else 'Rookie' end
      from (select id, coalesce(total_xp, 0) + 4 as xp from public.profiles where id = new.user_id for update) n where p.id = n.id;
    end if;
  end if;
  if new.is_correct is not null then
    insert into public.daily_user_stats_table as d (user_id, date, questions_attempted, questions_correct, questions_wrong, total_time_spent_sec)
    values (new.user_id, current_date, 1, new.is_correct::integer, (not new.is_correct)::integer, coalesce(new.time_spent_seconds, 0))
    on conflict (user_id, date) do update set
      questions_attempted = d.questions_attempted + 1,
      questions_correct = d.questions_correct + excluded.questions_correct,
      questions_wrong = d.questions_wrong + excluded.questions_wrong,
      total_time_spent_sec = d.total_time_spent_sec + excluded.total_time_spent_sec;
    update public.profiles set last_active_at = now() where id = new.user_id;
  end if;
  return new;
end $$;
-- The other two did the same work a second time. Switched off, not deleted.
alter table public.user_interactions disable trigger on_interaction_xp;
alter table public.user_interactions disable trigger on_interaction_daily_stats;

-- 6. THE SERVER CHECKS THE CHOSEN OPTION ---------------------------------------------
-- [{"id": 12, "option": "B", "seconds": 9, "liked": false}]. Without an option the question was only seen: no mark, no XP.
create function public.submit_answers(p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); before integer; after integer; n_right integer;
begin
  if me is null then raise exception 'not logged in' using errcode = '42501'; end if;
  if jsonb_typeof(p_answers) is distinct from 'array' or jsonb_array_length(p_answers) > 200 then raise exception 'bad answers'; end if;
  perform public.ensure_profile(me);
  select coalesce(total_xp, 0) into before from public.profiles where id = me for update;
  with given as (
    select distinct on (id) * from (
      select case when a.v ->> 'id' ~ '^[0-9]{1,15}$' then (a.v ->> 'id')::bigint end as id, a.n,
        case when upper(a.v ->> 'option') in ('A', 'B', 'C', 'D') then upper(a.v ->> 'option') end as opt,
        case when a.v ->> 'seconds' ~ '^[0-9]{1,6}$' then least((a.v ->> 'seconds')::integer, 3600) else 0 end as seconds,
        coalesce(a.v -> 'liked' = 'true', false) as liked
      from jsonb_array_elements(p_answers) with ordinality a(v, n)) x
    where id is not null order by id, n
  ), saved as (
    insert into public.user_interactions (user_id, question_id, is_correct, is_liked, time_spent_seconds)
    select me, q.id, case when g.opt is not null then g.opt = upper(q.correct_option) end, g.liked, g.seconds
    from given g join public.class_12_questions q on q.id = g.id
    returning is_correct
  )
  select count(*) filter (where is_correct) into n_right from saved;
  select total_xp into after from public.profiles where id = me;
  return jsonb_build_object('correct', n_right, 'xp_earned', after - before, 'total_xp', after);
end $$;
revoke all on function public.submit_answers(jsonb) from public, anon, authenticated;
grant execute on function public.submit_answers(jsonb) to authenticated;

-- Marks and daily numbers can be read, never written, from the phone. The view was open for writing even without a login.
revoke all on public.user_interactions, public.daily_user_stats_table, public.daily_user_stats from anon, authenticated;
grant select on public.user_interactions, public.daily_user_stats_table to authenticated;

-- 7. WHO MAY MAKE AN ACCOUNT --------------------------------------------------------
-- Emails are not confirmed here, so anyone could sign up with the Gmail of somebody else and a password, and
-- Supabase would later join that student's Google login to it. Three locks, on the tables themselves:
--   a new account is <10 digits>@raftaar.local with a password, or comes from Google without one;
--   an email cannot be changed afterwards, except to the one Google gave;
--   a Google login never joins an account that has a password or another way in.
create function public.guard_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.raw_app_meta_data ->> 'provider' = 'google' then
      if coalesce(new.encrypted_password, '') = '' and new.email is not null and new.email !~* '@raftaar\.(local|app)$' then return new; end if;
    elsif new.email ~ '^[0-9]{10}@raftaar\.local$' and coalesce(new.phone, '') = '' then return new;
    end if;
    raise exception 'Learnix: this account cannot be made' using errcode = '42501';
  end if;
  if new.email is distinct from old.email and not exists (
    select 1 from auth.identities i where i.user_id = new.id and i.provider = 'google' and lower(i.identity_data ->> 'email') = new.email) then
    raise exception 'Learnix: the email of an account cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_account before insert or update of email on auth.users for each row execute function public.guard_account();

create function public.guard_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.provider <> 'email' and (
    exists (select 1 from auth.users u where u.id = new.user_id and coalesce(u.encrypted_password, '') <> '')
    or exists (select 1 from auth.identities i where i.user_id = new.user_id)) then
    raise exception 'Learnix: this login cannot be joined to an account that exists' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_identity before insert on auth.identities for each row execute function public.guard_identity();
revoke all on function public.guard_account(), public.guard_identity() from public, anon, authenticated;

commit;
