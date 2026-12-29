-- TESTS FROM WHAT WAS STUDIED, SAVED VIDEOS, UP NEXT. Run after home-feed.sql.
-- Adds only; no old row, column, policy or trigger is changed. read_search gets a new body (questions as they are spoken).
-- tests-and-library-undo.sql takes everything back.

-- 1. SAVED AND WATCH LATER ---------------------------------------------------------------
create table public.saved_videos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  list text not null check (list in ('saved', 'later')),
  video_id text not null check (char_length(video_id) between 1 and 20),
  created_at timestamptz not null default now(),
  primary key (user_id, list, video_id)
);
alter table public.saved_videos enable row level security;
create policy "own saved: read"   on public.saved_videos for select to authenticated using ((select auth.uid()) = user_id);
create policy "own saved: add"    on public.saved_videos for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own saved: delete" on public.saved_videos for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.saved_videos from anon, authenticated;
grant select, delete on public.saved_videos to authenticated;
grant insert (list, video_id) on public.saved_videos to authenticated;

-- 2. "YOUR TEST" -----------------------------------------------------------------------------
create table public.hidden_tests (
  user_id uuid not null references auth.users(id) on delete cascade,
  chapter_id smallint not null references public.chapters(id) on delete cascade,
  hidden_until timestamptz not null,
  primary key (user_id, chapter_id)
);
alter table public.hidden_tests enable row level security;
revoke all on public.hidden_tests from anon, authenticated; -- only through the functions below

-- Ready when 10 minutes of a chapter were watched since its last test, or 5 of the last 20 answers were wrong. Class 12: only it has questions.
create function public.get_my_tests() returns jsonb
language sql stable security definer set search_path = '' as $$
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
$$;

-- "Close" hides a test for 3 days, "Remove" for 30.
create function public.hide_test(p_chapter_id integer, p_remove boolean default false) returns void
language sql security definer set search_path = '' as $$
  insert into public.hidden_tests (user_id, chapter_id, hidden_until)
    select (select auth.uid()), c.id, now() + case when p_remove then interval '30 days' else interval '3 days' end
    from public.chapters c where c.id = p_chapter_id and (select auth.uid()) is not null
  on conflict (user_id, chapter_id) do update set hidden_until = excluded.hidden_until
$$;

-- 60% of the chapter, 25% old mistakes, 15% other chapters studied lately, the rest of the same subject.
-- Nothing twice and nothing that was answered right in the last 7 days.
create function public.get_test_questions(p_chapter_id integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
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
end $$;

-- An old test: every question, the own answer, the right one and the solution.
create function public.get_test_review(p_session_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(coalesce(to_jsonb(q), to_jsonb(p)) || jsonb_build_object('chosen_option', a.chosen_option, 'is_correct', a.is_correct) order by a.position), '[]'::jsonb)
  from public.test_answers a
    left join public.class_12_questions q on a.question_source = 'class_12' and q.id = a.question_id
    left join public.class_12_pyq_questions p on a.question_source = 'class_12_pyq' and p.id = a.question_id
  where a.session_id = p_session_id and a.user_id = (select auth.uid()) and coalesce(q.id, p.id) is not null
$$;

-- 3. UP NEXT: the playlist, the same chapter from other teachers, the next chapter, then the same class and subject ------
create function public.get_up_next(p_video_id text, p_skip text[] default '{}', p_limit integer default 20) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); n integer := least(greatest(coalesce(p_limit, 20), 1), 40); now_on record; ch public.chapters; next_id smallint;
  away text[] := (coalesce(p_skip, '{}'))[1:800] || p_video_id; ids text[]; lang text; likes text; every_channel text[];
begin
  if me is null then return '[]'::jsonb; end if;
  select v.*, s.subjects into now_on from public.youtube_videos v join public.video_search s on s.video_id = v.video_id where v.video_id = p_video_id;
  if not found then return '[]'::jsonb; end if;
  lang := coalesce((select medium from public.video_search where video_id = p_video_id), public.student_medium(me));
  select f.label into likes from public.favourite_teacher(me) f;
  away := away || array(select w.video_id from public.watch_history w where w.user_id = me and w.last_watched_at > now() - interval '30 days'
    and w.duration_seconds > 0 and greatest(w.seconds_watched, w.position_seconds) >= 0.9 * w.duration_seconds);

  ids := array(select v.video_id from public.youtube_videos v join public.video_search s on s.video_id = v.video_id
    where v.playlist_id = now_on.playlist_id and v.playlist_position > now_on.playlist_position and s.playable and not s.is_short and v.video_id <> all (away)
    order by v.playlist_position limit 2);
  select * into ch from public.chapters where id = now_on.chapter_id;
  if ch.id is not null then
    -- One of each teacher in turn, first those that are not watched now
    ids := ids || array(select video_id from (
        select s.video_id, s.channel_id, c.channel_title, row_number() over (partition by s.channel_id order by s.medium is not distinct from lang desc, s.published_at desc nulls last) k
        from public.video_search s join public.youtube_channels c on c.channel_id = s.channel_id
        where s.chapter_id = ch.id and s.playable and not s.is_short and s.video_id <> all (away || ids)) x
      order by k, channel_id = now_on.channel_id, public.coaching(channel_title) = likes desc nulls last, random() limit 8);
    select id into next_id from public.chapters where class_level = ch.class_level and subject = ch.subject
      and (coalesce(book, ''), coalesce(chapter_number, id), id) > (coalesce(ch.book, ''), coalesce(ch.chapter_number, ch.id), ch.id)
      order by coalesce(book, ''), coalesce(chapter_number, id), id limit 1;
    ids := ids || array(select s.video_id from public.video_search s where s.chapter_id = next_id and s.playable and not s.is_short and s.video_id <> all (away || ids)
      order by s.channel_id = now_on.channel_id desc, s.medium is not distinct from lang desc, random() limit 4);
  end if;
  if cardinality(ids) < n then
    select array_agg(channel_id) into every_channel from public.youtube_channels;
    ids := ids || array(select z.video_id from (
        select s.video_id, row_number() over (partition by s.channel_id order by random()) k, s.medium from public.video_search s
        where s.video_id = any (array(select public.feed_draw(every_channel, array[coalesce(now_on.class_level, '-')],
          case when cardinality(now_on.subjects) > 0 then now_on.subjects[1:1] end, null, 5, away || ids)))) z
      order by z.k, z.medium is not distinct from lang desc, random() limit n - cardinality(ids));
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(y) - 'tags' - 'hashtags' || jsonb_build_object(
        'youtube_channels', (select to_jsonb(c) from (select channel_title, channel_handle, channel_avatar, subscriber_count, channel_banner_url, description
                             from public.youtube_channels where channel_id = y.channel_id) c),
        'youtube_playlists', (select jsonb_build_object('title', title) from public.youtube_playlists where playlist_id = y.playlist_id)) order by o.k)
    from unnest(ids[1:n]) with ordinality o(id, k) join public.youtube_videos y on y.video_id = o.id), '[]'::jsonb);
end $$;

-- 4. SEARCH ON YOUTUBE when the library has nothing: one search costs 100 of the 10,000 free units of a day --------
create table public.youtube_search_use (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  uses integer not null default 1,
  primary key (user_id, day)
);
create index idx_youtube_search_use_day on public.youtube_search_use (day);
alter table public.youtube_search_use enable row level security;
revoke all on public.youtube_search_use from anon, authenticated;

-- 5 a day for each student, 60 for all together: the rest of the units stays for the hourly sync. The day of YouTube ends in California.
create function public.use_youtube_search() returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); today date := (now() at time zone 'America/Los_Angeles')::date;
begin
  if me is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('youtube_search', 0));
  if coalesce((select sum(uses) from public.youtube_search_use where day = today), 0) >= 60
    or coalesce((select uses from public.youtube_search_use where user_id = me and day = today), 0) >= 5 then return false; end if;
  insert into public.youtube_search_use as u (user_id, day) values (me, today) on conflict (user_id, day) do update set uses = u.uses + 1;
  return true;
end $$;

-- 5. SEARCH: questions as they are spoken, "bijli kaise banti hai" -------------------------------
create or replace function public.read_search(p_query text) returns public.search_meaning
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.search_meaning; q text; w text; fixed text; out text[] := '{}'; changed boolean := false; r record; books text[]; said text; short text; typed text; heard text; heard_loose text;
begin
  -- "light class 10 english medium", "current electricity in hindi": the language asked for, not the subject.
  p_query := left(p_query, 120);
  said := public.said_medium(p_query);
  short := case when said is not null then regexp_replace(p_query, '(\min\s+)?((hind|eng)[a-z]*\s*med[iu]+m|(हिंदी|हिन्दी|इंग्लिश|अंग्रेजी|अंग्रेज़ी)\s*(मीडियम|मिडियम|माध्यम))(\s+(me|mein|में)\M)?', ' ', 'gi')
    else substring(p_query from '(?i)^(.+\S)\s+(?:in\s+(?:hindi|english)|(?:hindi|english)\s+(?:me|mein|mai)|(?:हिंदी|हिन्दी|इंग्लिश|अंग्रेजी)\s+में)\s*$') end;
  if short is not null and regexp_replace(public.learn_norm(short), '\m(class|कक्सा|th|[0-9]+)\M|\s', '', 'g') <> '' then
    said := coalesce(said, case when p_query ~* '(hindi|हिंदी|हिन्दी)\s*(\S+\s*)?$' then 'hindi' else 'english' end);
    p_query := short;
  end if;
  q := ' ' || left(public.learn_norm(left(p_query, 120)), 200) || ' ';
  q := regexp_replace(q, '([^ ]{30})[^ ]+', '\1', 'g');   -- no real word is longer
  typed := btrim(q);
  -- Words that only ask. A chapter called "Usne Kaha Tha" or "How Free is the Press" keeps its name.
  if not exists (select 1 from public.chapter_names where position(' ' || norm || ' ' in q) > 0 and norm like '% %') then
    short := regexp_replace(replace(q, ' ', '  '), ' (kaise|kese|kya|kyo|kyon|kyu|kyun|kise|kisko|kahte|kehte|hota|hoti|hote|banta|banti|bante|batao|bataiye|samjhao|samjhaye|sikho|sikhe|padhna|padho|explain|define|कैसे|क्या|क्यों|किसे|कहते|होता|होति|होते|बनता|बनति|बनते|बताओ|बताइए|समझाओ|समझाइए|समझें) ', ' ', 'g');
    short := ' ' || btrim(regexp_replace(regexp_replace(btrim(short), '^(what|how) +(is|are|do|does)? *', ''), ' +', ' ', 'g')) || ' ';
    if btrim(short) <> '' then q := short; end if;
  end if;
  q := regexp_replace(q, ' (bijli|bijalee|bijlee|बिजलि) ', ' vidyut ');
  q := regexp_replace(q, ' (roshni|rosni|रोसनि) ', ' prakash ');
  q := regexp_replace(q, ' (pw|physicswallah|physic walla|physic wala|physicwallah) ', ' physic wallah ');
  q := regexp_replace(q, ' (targ[a-z]*|टारगेट|टार्गेट) (board|bord|बोर्ड) ', ' target board ');
  q := regexp_replace(q, ' (vid[a-z]*k[ou]*l|विद्याकुल) ', ' vidyakul ');
  q := regexp_replace(q, ' (disa|deesha|दिसा) ', ' disha ');

  -- Subject names in any spelling: chemestry, fizics.
  select ' ' || string_agg(coalesce((select x from unnest('{physic,chemistry,biology,history,geography,economic,sociology,psychology,sanskrit,english,accountancy}'::text[]) x
      where length(o) >= 5 and public.learn_loose(public.learn_sound(x)) = public.learn_loose(public.learn_sound(o)) limit 1), o), ' ' order by k) || ' '
    into q from unnest(string_to_array(btrim(q), ' ')) with ordinality t(o, k);

  q := coalesce(q, ' ');

  -- Spelling: only words that no title and no chapter uses, in any script.
  foreach w in array string_to_array(btrim(q), ' ') loop
    fixed := w;
    heard := public.learn_sound(w); heard_loose := public.learn_loose(heard);   -- once, not for each known word
    if w !~ '^[0-9]+$' and length(w) >= 3 and not exists (select 1 from public.search_words where word = w and uses >= 2)
       and not exists (select 1 from public.search_words where sound = heard and length(sound) >= 4 and uses >= 2) then
      select word into fixed from (
        select word, uses, 3 as how, 1.0 as near from public.search_words
          where loose = heard_loose and length(loose) >= 3 and word !~ ':' and uses >= 5 and extensions.similarity(word, w) >= 0.2
        union all
        select word, uses, 2, 1.0 from public.search_words where length(w) >= 4 and word like w || '%' and word !~ ':' and uses >= 3
        union all
        select word, uses, 1, extensions.similarity(word, w) from public.search_words
          where word operator(extensions.%) w and word !~ ':' and uses >= 3 and extensions.similarity(word, w) >= 0.4
      ) s order by how = 3 and extensions.similarity(word, w) >= 0.15 desc, near + extensions.similarity(word, w) desc, uses desc limit 1;
      if fixed is null then fixed := w; else changed := changed or fixed <> w; end if;
    end if;
    out := out || fixed;
  end loop;
  q := ' ' || array_to_string(out, ' ') || ' ';
  if changed then m.corrected := btrim(q); end if;

  -- Channel or coaching, before "board" and "12th" are taken out: "target board", "vidyakul", "disha arts".
  select array_agg(distinct channel_id), max(k) into m.channels, w from (
    select c.channel_id, k, rank() over (order by length(k) desc) o from public.youtube_channels c
    cross join lateral (select public.learn_norm(c.channel_title) n) a
    cross join lateral (values (n), (replace(n, 'bihar board ', '')), (nullif(split_part(n, ' ', 1) || ' ' || split_part(n, ' ', 2), 'bihar board')), (public.learn_norm(public.coaching(c.channel_title)))) b(k)
    where length(k) >= 5 and position(' ' || k || ' ' in q) > 0) x where o = 1;
  if m.channels is not null then q := replace(q, ' ' || w || ' ', ' '); end if;

  -- Class: "10th", "class 10", "कक्षा 10", or just 10. Not "chapter 10".
  m.number := public.learn_number(btrim(q));
  q := regexp_replace(q, ' (chapter|chap|ch|अध्याय|पाठ) [0-9]{1,2} ', ' ');
  m.class_level := coalesce(substring(q from ' (?:class|कक्सा|क्लास|kaksha) (9|10|11|12) '), substring(q from ' (9|10|11|12) (?:th|वि|विं|class|क्लास) '),
    substring(q from ' (9|10|11|12) (?!mark|number|day|अंक)'), case when q ~ ' (matric|metric|मैट्रिक|दसवि|दसविं) ' then '10'
    when q ~ ' (inter|intermediate|इंटर|बारहवि|बारहविं) ' then '12' when q ~ ' (नौवि|नवि|नौविं) ' then '9' when q ~ ' (ग्यारहवि|ग्यारहविं) ' then '11' end);
  q := regexp_replace(q, ' (9|10|11|12) (th |वि |विं )?', ' ', 'g');
  q := regexp_replace(replace(q, ' ', '  '), ' (class|कक्सा|क्लास|kaksha|matric|metric|मैट्रिक|inter|intermediate|इंटर|video|videos|विडियो|chapter|अध्याय|by|please|plz|chahiye|चाहिए|lecture|दसवि|दसविं|बारहवि|बारहविं|नौवि|नौविं|ग्यारहवि|ग्यारहविं|bihar|board|bseb) ', ' ', 'g');
  q := ' ' || btrim(regexp_replace(q, ' +', ' ', 'g')) || ' ';

  -- Teacher: "... sir" in the titles.
  if m.channels is null then
    select s.word, x.w as said into r from regexp_split_to_table(btrim(q), ' ') x(w) join public.search_words s
      on s.word like 'sir:%' and s.uses >= 3 and (s.word = 'sir:' || x.w or (q ~ (' ' || x.w || ' (sir|maam|mam|madam|सर|मैम) ') and s.sound = public.learn_sound(x.w)))
      where x.w ~ '^[a-zऀ-ॿ]{3,}$' order by s.uses desc limit 1;
    if r.word is not null then
      m.teacher := r.word;
      q := regexp_replace(replace(q, ' ' || r.said || ' ', ' '), ' (sir|maam|mam|madam|सर|मैम) ', ' ');
    end if;
  end if;

  if q ~ ' (sst|social science|social|samajik vigyan|सामाजिक विज्ञान) ' then
    m.subjects := '{social science}'; q := regexp_replace(q, ' (sst|social science|social|samajik vigyan|सामाजिक विज्ञान) ', ' ');
  elsif q ~ ' (science|vigyan|विज्ञान) ' and cardinality(public.learn_subjects(btrim(q))) = 0 then
    m.subjects := '{science}'; q := regexp_replace(q, ' (science|vigyan|विज्ञान) ', ' ');
  end if;

  fixed := null;
  -- Chapter: the longest chapter name inside the question, else every chapter whose name has all the words.
  m.subjects := coalesce(m.subjects, public.learn_subjects(btrim(q)));
  books := m.subjects || case when m.subjects @> '{science}' then '{physics,chemistry,biology}'::text[] when m.subjects @> '{social science}' then '{history,political science,geography,economics}'::text[] else '{}' end;
  if btrim(q) <> '' then
    w := ' ' || public.learn_sound(btrim(q)) || ' ';
    select array_agg(distinct chapter_id), max(k) into m.chapters, fixed from (
      select n.chapter_id, z.k, rank() over (order by length(z.s) desc) o from public.chapter_names n
      cross join lateral (select n.norm k, public.learn_sound(n.norm) s) z
      where (m.class_level is null or n.class_level = m.class_level)
        and (cardinality(m.subjects) = 0 or n.subject = any (books) or m.subjects <@ '{hindi,english}')
        and (position(' ' || n.norm || ' ' in q) > 0 or position(' ' || n.sound || ' ' in w) > 0)) x where o = 1;
    if m.chapters is not null then
      -- Every word of the question is either the chapter's name or a subject: then nothing else needs to match.
      select w ~ ('^ ' || s || ' $') or bool_and(position(' ' || t || ' ' in ' ' || s || ' ') > 0 or cardinality(public.learn_subjects(o)) > 0) into m.whole
        from (select public.learn_sound(fixed) s) a, unnest(string_to_array(btrim(q), ' ')) o cross join lateral (select public.learn_sound(o) t) b group by s;
    end if;
  end if;

  -- What is left has to be in the title.
  out := '{}';
  foreach w in array string_to_array(btrim(q), ' ') loop
    if w <> '' and (m.chapters is null or position(' ' || public.learn_sound(w) || ' ' in ' ' || public.learn_sound(fixed) || ' ') = 0)
       and (cardinality(m.subjects) = 0 or cardinality(public.learn_subjects(w)) = 0) then out := out || w; end if;
  end loop;
  m.words := out[1:8];
  if m.chapters is null and cardinality(m.words) > 0 then
    with asked as materialized (select o, public.learn_sound(o) as heard_as from unnest(m.words) x(o))
    select array_agg(distinct chapter_id) into m.chapters from public.chapter_names n
      where (m.class_level is null or n.class_level = m.class_level) and (cardinality(m.subjects) = 0 or n.subject = any (books))
        and n.main and not exists (select 1 from asked where length(o) < 4
          or not (position(' ' || o || ' ' in ' ' || n.norm || ' ') > 0 or (length(heard_as) >= 4 and position(' ' || heard_as || ' ' in ' ' || n.sound || ' ') > 0)));
    if cardinality(m.chapters) > 6 then m.chapters := null; end if;
    m.whole := m.chapters is not null;
    if m.whole then m.words := '{}'; end if;
  end if;

  -- "bihar board", "class": nothing but words that are left out above. Then look for just those words.
  if typed <> '' and m.chapters is null and m.channels is null and m.teacher is null and m.class_level is null and m.number is null
     and cardinality(m.subjects) = 0 and cardinality(m.words) = 0 then m.words := (string_to_array(typed, ' '))[1:8]; end if;

  if cardinality(m.chapters) > 1 and fixed is not null then
    select array_agg(distinct chapter_id) into m.named from public.chapter_names
      where chapter_id = any (m.chapters) and main and (norm = fixed or sound = public.learn_sound(fixed));
  end if;

  -- Class, subject, teacher and words like "objective" are the same in both languages, so they prove nothing.
  m.medium := case when said is not null then said
    when public.is_hindi(p_query) or (m.corrected is not null and public.is_hindi(m.corrected))
      or (m.chapters is not null and not exists (select 1 from public.chapters where id = any (m.chapters) and subject not in ('hindi', 'sanskrit'))) then 'hindi'
    when m.chapters is not null or exists (select 1 from unnest(m.words) x(o) where o ~ '^[a-z]{3,}$' and o !~ '^(objective|subjective|question|answer|qna|important|vvi|imp|most|model|paper|sample|solution|note|ncert|revision|shot|one|full|complete|test|mock|previou|previous|year|pyq|exam|crash|course|numerical|formula|practice|part|live|batch|topper|sent|half|yearly|syllabu|syllabus|new|latest|best|all|book|bank|set|day|cbse|audio|short|long|trick|tip|marathon|series|sir|maam|mam|madam|medium|hindi|english)$') then 'english' end;
  return m;
end $$;

revoke execute on function public.get_my_tests(), public.hide_test(integer, boolean), public.get_test_questions(integer), public.get_test_review(uuid),
  public.get_up_next(text, text[], integer), public.use_youtube_search() from public, anon, authenticated;
grant execute on function public.get_my_tests(), public.hide_test(integer, boolean), public.get_test_questions(integer), public.get_test_review(uuid),
  public.get_up_next(text, text[], integer), public.use_youtube_search() to authenticated;
