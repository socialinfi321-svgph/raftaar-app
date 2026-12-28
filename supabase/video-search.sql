-- SEARCH. Run after video-chapters.sql and video-chapters-old-videos.sql.
-- Adds only: no old column, row, policy or trigger is changed.
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;   -- finds words with nearly the same spelling

-- 1. WHAT EACH VIDEO CAN BE FOUND BY ---------------------------------------------
create table public.video_search (
  video_id text primary key references public.youtube_videos(video_id) on delete cascade,
  words text[] not null,            -- title, teacher, playlist; '~vdyt' = sound of a word, 'sir:sanjay', 'ch:3'
  title text not null,              -- normalised title, for "all words in this order"
  subjects text[] not null,         -- empty = not known
  class_level text,
  chapter_id smallint,
  channel_id text,
  is_short boolean not null,
  published_at timestamptz,
  medium text check (medium in ('hindi', 'english')),   -- empty = not sure
  playable boolean not null         -- youtube_videos.embeddable: can it play inside the app?
);
create index idx_video_search_words on public.video_search using gin (words);
create index idx_video_search_chapter on public.video_search (chapter_id) where chapter_id is not null;
create index idx_video_search_channel on public.video_search (channel_id, published_at desc);
alter table public.video_search enable row level security;
revoke all on public.video_search from anon, authenticated;

-- Every word in use, to repair wrong spelling.
create table public.search_words (
  word text primary key,
  sound text not null,
  loose text not null,              -- sound without y, and j = s: physics and fizics are both "psk"
  uses integer not null
);
create index idx_search_words_sound on public.search_words (sound);
create index idx_search_words_loose on public.search_words (loose);
create index idx_search_words_spelling on public.search_words using gin (word extensions.gin_trgm_ops);
alter table public.search_words enable row level security;
revoke all on public.search_words from anon, authenticated;

create function public.learn_loose(p_sound text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select regexp_replace(translate(p_sound, 'jy', 's'), '(.)\1+', '\1', 'g')
$$;

-- "sanjay sir", "samridhi ma'am", "संजय सर" -> the name before it
create function public.learn_teachers(p_norm text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(array_agg(distinct m[1]), '{}')
  from regexp_matches(p_norm, '([^ 0-9]{3,}) (?:sir|maam|mam|madam|सर|मैम)(?= |$)', 'g') m
  where m[1] !~ '^(class|classe|disha|online|science|math|physic|chemistry|biology|hindi|english|sanskrit|history|geography|economic|political|polity|civic|sst|all|new|dear|hello|your|our|best|with|from|top|teacher|book|part|day|full|live)$'
$$;

-- HINDI OR ENGLISH? Sounds of Hindi chapter words ("vdyt", "trknmt") that no English chapter name has.
create table public.hindi_words (sound text primary key);
alter table public.hindi_words enable row level security;
revoke all on public.hindi_words from anon, authenticated;
insert into public.hindi_words
  select distinct s from public.chapters c, unnest(string_to_array(public.learn_norm(c.chapter_name_hi), ' ')) w cross join lateral (select public.learn_sound(w) s) x
    where w ~ '[ऀ-ॿ]' and length(s) >= 3
  except select public.learn_sound(w) from public.chapters c, unnest(string_to_array(public.learn_norm(c.chapter_name_en), ' ')) w
    where c.subject not in ('hindi', 'sanskrit')
  -- English words and people's names in our titles that only sound like one.
  except select public.learn_sound(w) from unnest(string_to_array('exam short marathon score answer aswer hindi hind success sangram mark comment scam crime update dark skin unicorn virat harsh karan begin' ||
    ' gaming major previous rocked sinha sisinty vidyapeeth weapon word agent america fashion forbe million milion varun abhijit bhaskar crack down hand israel' ||
    ' jatin obsession online sanya vision write anshul anupam average award bishnoi ethanol felt gang honest identitie imran jayant kamath kishore malik marco' ||
    ' michael mohan night patel prove quantitie rajkummar saloni square sunday vikram vishwa welcome worth account actor advani aging ahmed akhtar amazon amlani' ||
    ' anger anirudh anyone arrest ashwin axiom chairman cobra communitie companie count decision dhawan drive epithelial flat float freebie garba giant grab greene' ||
    ' injurie jason kent kiran korean koushik manager marico naincy nazir neuron norm oscar plateau plot pothole pradesh priya program radius rest saket' ||
    ' salman sanjana sanskrit scene science scott shekhar shikhar shivam slum sneha sonakshi summary swarup unlock upasana vacuole verma vijay vikash vinay visit' ||
    ' waste west zeeshan', ' ')) w;

-- "Hindi Medium" / "English Medium" written out. Both, or neither = empty.
create function public.said_medium(p text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case when hi and not en then 'hindi' when en and not hi then 'english' end from (select
    coalesce(p, '') ~* '\mhind[iy]?\s*med[iu]+m|(हिंदी|हिन्दी)\s*(मीडियम|मिडियम|माध्यम)' hi,
    coalesce(p, '') ~* '\meng[a-z]*sh\s*med[iu]+m|(इंग्लिश|अंग्रेजी|अंग्रेज़ी)\s*(मीडियम|मिडियम|माध्यम)' en) x
$$;

-- Is this text Hindi, in Hindi letters or in English letters ("vidyut dhara", "light kya hai")?
create function public.is_hindi(p text) returns boolean
language sql stable parallel safe set search_path = '' as $$
  select coalesce(p, '') ~ '[ऀ-ॿ]'
    or lower(coalesce(p, '')) ~ '\m(ka|ki|ke|ko|kya|kaise|kyu|kyun|kyon|kab|kaun|hai|hain|hota|hoti|mein|aur|nahi|wala|wale|wali|karo|kare|karen|samjhao|samjhe|padhao|padhe|padhna|batao|sawal|prashn|prashna|uttar|ganit|vigyan|bhautiki|bhautik|rasayan|itihas|bhugol|jeev|vyakaran|vyakran|nibandh|adhyay|paath|kaksha|matlab|sabhi|pura|poora|saral)\M'
    or lower(coalesce(p, '')) ~ '(?<!\m(teach|tell|help|show|give|about|for|let) )\mme\M'
    or exists (select 1 from unnest(string_to_array(public.learn_norm(p), ' ')) w join public.hindi_words h on h.sound = public.learn_sound(w) where length(w) >= 4)
$$;

create function public.video_medium(p_title text, p_playlist text, p_channel text, p_handle text) returns text
language sql stable parallel safe set search_path = '' as $$
  select coalesce(public.said_medium(p_title), public.said_medium(p_playlist),
    case when p_handle ~* 'english' and p_handle !~* 'hindi' then 'english' else public.said_medium(p_channel) end,
    case when p_title ~* '\min hindi\M' or public.is_hindi(p_title) then 'hindi'
      -- Disha teaches in Hindi under English titles too, so an English title there proves nothing.
      when coalesce(p_handle, '') !~* '^@?disha' and p_title ~ '[A-Za-z]{3}' then 'english' end)
$$;

create function public.video_words(v public.youtube_videos) returns public.video_search
language plpgsql stable security definer set search_path = '' as $$
declare r public.video_search; other text; own text[]; named text[];
begin
  r.playable := coalesce(v.embeddable, false);
  r.medium := public.video_medium(v.title, (select title from public.youtube_playlists where playlist_id = v.playlist_id), c.channel_title, c.channel_handle)
    from (select 1) one left join public.youtube_channels c on c.channel_id = v.channel_id;
  r.video_id := v.video_id; r.title := public.learn_norm(v.title); r.class_level := v.class_level; r.chapter_id := v.chapter_id;
  r.channel_id := v.channel_id; r.is_short := coalesce(v.is_short, false); r.published_at := v.published_at;
  other := public.learn_norm(concat_ws(' ', (select channel_title from public.youtube_channels where channel_id = v.channel_id),
                                            (select title from public.youtube_playlists where playlist_id = v.playlist_id)));
  r.words := array(
    select distinct w from (
      select unnest(string_to_array(r.title || ' ' || other, ' ')) w
      union all select '~' || s from unnest(string_to_array(public.learn_sound(r.title), ' ')) s where length(s) >= 3
      union all select 'sir:' || t from unnest(public.learn_teachers(r.title)) t
      union all select 'ch:' || public.learn_number(r.title)
    ) x where w <> '' and w is not null);
  named := public.learn_subjects(r.title) || case when ' ' || r.title || ' ' ~ ' (social science|socialscience|sst|सामाजिक विज्ञान) ' then '{social science}'::text[] else '{}' end;
  own := array_remove(array[v.subject], null);
  r.subjects := coalesce((select array[c.subject] || case when c.subject in ('physics', 'chemistry', 'biology') then '{science}'::text[]
      when c.subject in ('history', 'political science', 'geography', 'economics') then '{social science}'::text[] else '{}' end
    from public.chapters c where c.id = v.chapter_id),
    -- A title that says History is a History video, even when the video is only marked "social science".
    case when cardinality(named) > 0 then named else own end);
  r.subjects := r.subjects || case when r.subjects && '{physics,chemistry,biology}' and not r.subjects @> '{science}' then '{science}'::text[] else '{}' end
    || case when r.subjects && '{history,political science,geography,economics}' and not r.subjects @> '{social science}' then '{social science}'::text[] else '{}' end;
  return r;
end $$;

create function public.save_video_words() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.video_search; fresh text[];
begin
  r := public.video_words(new);
  fresh := array(select w from unnest(r.words) w where w !~ '^(~|ch:|[0-9]+$)'
                 except select unnest(words) from public.video_search where video_id = new.video_id);
  insert into public.video_search select (r).* on conflict (video_id) do update
    set words = excluded.words, title = excluded.title, subjects = excluded.subjects, class_level = excluded.class_level, chapter_id = excluded.chapter_id,
        channel_id = excluded.channel_id, is_short = excluded.is_short, published_at = excluded.published_at,
        medium = excluded.medium, playable = excluded.playable;
  insert into public.search_words
    select w, s, public.learn_loose(s), 1 from unnest(fresh) w cross join lateral (select public.learn_sound(split_part(w, ':', -1)) s) x order by w
    on conflict (word) do update set uses = public.search_words.uses + 1;
  return null;
exception when others then
  return null; -- must never stop the sync
end $$;
create trigger youtube_videos_words_new after insert on public.youtube_videos
  for each row execute function public.save_video_words();
create trigger youtube_videos_words_changed after update on public.youtube_videos
  for each row when (old.title is distinct from new.title or old.class_level is distinct from new.class_level or old.subject is distinct from new.subject
    or old.playlist_id is distinct from new.playlist_id or old.chapter_id is distinct from new.chapter_id or old.channel_id is distinct from new.channel_id
    or old.is_short is distinct from new.is_short or old.published_at is distinct from new.published_at
    or old.embeddable is distinct from new.embeddable)
  execute function public.save_video_words();

-- 2. OLD VIDEOS -------------------------------------------------------------------
create function public.fill_video_search(p_part integer, p_parts integer default 10) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.video_search
    select w.* from public.youtube_videos v cross join lateral public.video_words(v) w
    where mod(abs(hashtext(v.video_id)::bigint), p_parts) = p_part
    on conflict (video_id) do update
      set words = excluded.words, title = excluded.title, subjects = excluded.subjects, class_level = excluded.class_level, chapter_id = excluded.chapter_id,
          channel_id = excluded.channel_id, is_short = excluded.is_short, published_at = excluded.published_at,
        medium = excluded.medium, playable = excluded.playable;
  get diagnostics n = row_count;
  return n;
end $$;

create function public.fill_search_words() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.search_words where true;
  insert into public.search_words
    select w, s, public.learn_loose(s), k from (
      select w, sum(k)::integer k from (
        select w, count(*) k from public.video_search, unnest(words) w where w !~ '^(~|ch:|[0-9]+$)' group by 1
        union all select w, 1 from public.chapter_names, unnest(string_to_array(norm, ' ')) w where w !~ '^[0-9]+$' group by 1) a
      group by 1) b cross join lateral (select public.learn_sound(split_part(w, ':', -1)) s) x;
  get diagnostics n = row_count;
  return n;
end $$;

-- 3. WHAT DOES THE STUDENT MEAN? -----------------------------------------------------
create type public.search_meaning as (
  class_level text, subjects text[], channels text[], teacher text, number smallint,
  chapters smallint[], whole boolean,   -- whole: the chapter name is all that was asked
  words text[], corrected text,
  named smallint[],                     -- of these chapters, the ones whose own name (not another name) was typed
  medium text);                         -- the language the question is asked in; empty = it does not show

create function public.read_search(p_query text) returns public.search_meaning
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.search_meaning; q text; w text; fixed text; out text[] := '{}'; changed boolean := false; best integer; r record; books text[]; said text; short text;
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
  q := regexp_replace(q, ' (pw|physicswallah|physic walla|physic wala|physicwallah) ', ' physic wallah ');

  -- Subject names in any spelling: chemestry, fizics.
  select ' ' || string_agg(coalesce((select x from unnest('{physic,chemistry,biology,history,geography,economic,sociology,psychology,sanskrit,english,accountancy}'::text[]) x
      where length(o) >= 5 and public.learn_loose(public.learn_sound(x)) = public.learn_loose(public.learn_sound(o)) limit 1), o), ' ' order by k) || ' '
    into q from unnest(string_to_array(btrim(q), ' ')) with ordinality t(o, k);

  q := coalesce(q, ' ');

  -- Spelling: only words that no title and no chapter uses, in any script.
  foreach w in array string_to_array(btrim(q), ' ') loop
    fixed := w;
    if w !~ '^[0-9]+$' and length(w) >= 3 and not exists (select 1 from public.search_words where word = w and uses >= 2)
       and not exists (select 1 from public.search_words where sound = public.learn_sound(w) and length(sound) >= 4 and uses >= 2) then
      select word into fixed from (
        select word, uses, 3 as how, 1.0 as near from public.search_words
          where loose = public.learn_loose(public.learn_sound(w)) and length(loose) >= 3 and word !~ ':' and uses >= 5 and extensions.similarity(word, w) >= 0.2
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

  -- Class: "10th", "class 10", "कक्षा 10", or just 10. Not "chapter 10".
  m.number := public.learn_number(btrim(q));
  q := regexp_replace(q, ' (chapter|chap|ch|अध्याय|पाठ) [0-9]{1,2} ', ' ');
  m.class_level := coalesce(substring(q from ' (?:class|कक्सा|क्लास|kaksha) (9|10|11|12) '), substring(q from ' (9|10|11|12) (?:th|वि|विं|class|क्लास) '),
    substring(q from ' (9|10|11|12) (?!mark|number|day|अंक)'), case when q ~ ' (matric|metric|मैट्रिक|दसवि|दसविं) ' then '10'
    when q ~ ' (inter|intermediate|इंटर|बारहवि|बारहविं) ' then '12' when q ~ ' (नौवि|नवि|नौविं) ' then '9' when q ~ ' (ग्यारहवि|ग्यारहविं) ' then '11' end);
  q := regexp_replace(q, ' (9|10|11|12) (th |वि |विं )?', ' ', 'g');
  q := regexp_replace(replace(q, ' ', '  '), ' (class|कक्सा|क्लास|kaksha|matric|metric|मैट्रिक|inter|intermediate|इंटर|video|videos|विडियो|chapter|अध्याय|by|please|plz|chahiye|चाहिए|lecture|दसवि|दसविं|बारहवि|बारहविं|नौवि|नौविं|ग्यारहवि|ग्यारहविं|bihar|board|bseb) ', ' ', 'g');
  q := ' ' || btrim(regexp_replace(q, ' +', ' ', 'g')) || ' ';

  -- Teacher: a channel, or "... sir" in the titles.
  select array_agg(channel_id), max(length(k)) into m.channels, best from (
    select c.channel_id, k, rank() over (order by length(k) desc) o from public.youtube_channels c
    cross join lateral (select public.learn_norm(c.channel_title) n) a
    cross join lateral (values (n), (split_part(n, ' ', 1) || ' ' || split_part(n, ' ', 2))) b(k)
    where length(k) >= 6 and position(' ' || k || ' ' in q) > 0) x where o = 1;
  if m.channels is not null then
    select k into w from public.youtube_channels c cross join lateral (select public.learn_norm(c.channel_title) n) a
      cross join lateral (values (n), (split_part(n, ' ', 1) || ' ' || split_part(n, ' ', 2))) b(k)
      where c.channel_id = m.channels[1] and length(k) = best and position(' ' || k || ' ' in q) > 0 limit 1;
    q := replace(q, ' ' || w || ' ', ' ');
  else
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
    select array_agg(distinct chapter_id) into m.chapters from public.chapter_names n
      where (m.class_level is null or n.class_level = m.class_level) and (cardinality(m.subjects) = 0 or n.subject = any (books))
        and n.main and not exists (select 1 from unnest(m.words) x(o) where length(o) < 4
          or not (position(' ' || o || ' ' in ' ' || n.norm || ' ') > 0 or (length(public.learn_sound(o)) >= 4 and position(' ' || public.learn_sound(o) || ' ' in ' ' || n.sound || ' ') > 0)));
    if cardinality(m.chapters) > 6 then m.chapters := null; end if;
    m.whole := m.chapters is not null;
    if m.whole then m.words := '{}'; end if;
  end if;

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

-- 4. SEARCH ---------------------------------------------------------------------------
-- p_sort: 'best', 'latest' or 'oldest'. Never uses views, likes or subscribers.
-- The student's language, from what they searched and watched. (profiles.exam_language is "English" for everyone.)
-- Empty until there are 3 signs and two thirds of them agree.
create function public.student_medium(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when hi >= 3 and hi >= 2 * en then 'hindi' when en >= 3 and en >= 2 * hi then 'english' end from (
    select count(*) filter (where medium = 'hindi') hi, count(*) filter (where medium = 'english') en from (
      (select (public.read_search(query)).medium from (select distinct on (lower(btrim(query))) query, created_at from
          (select query, created_at from public.search_history where user_id = p_user order by created_at desc limit 8) a order by lower(btrim(query))) q)
      union all
      (select s.medium from public.watch_history w join public.video_search s on s.video_id = w.video_id
        where w.user_id = p_user and w.seconds_watched >= 60 order by w.last_watched_at desc limit 30)) x) y
$$;

create function public.search_videos(p_query text, p_sort text default 'best', p_limit integer default 30, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.search_meaning; kinds jsonb; ids text[]; more boolean; hint text;
  n integer := least(greatest(coalesce(p_limit, 30), 1), 50); o integer := greatest(coalesce(p_offset, 0), 0);
  asked integer; wide text[]; lang text;
begin
  if btrim(coalesce(p_query, '')) = '' then return jsonb_build_object('items', '[]'::jsonb, 'more', false); end if;
  m := public.read_search(p_query);
  if m.number is not null then m.words := m.words || ('ch:' || m.number); end if;
  asked := cardinality(m.words);
  lang := coalesce(m.medium, public.student_medium(auth.uid()));
  -- For Physics, a video of the whole Science book also counts, but after the Physics ones.
  wide := case when m.subjects && '{physics,chemistry,biology}' then '{science}'::text[]
               when m.subjects && '{history,political science,geography,economics}' then '{social science}'::text[] else '{}' end;

  with tokens as (
    select t, array[t] || case when t !~ ':' and length(public.learn_sound(t)) >= 3 then array['~' || public.learn_sound(t)] else '{}' end as forms
    from unnest(m.words) t
  ), every as (select coalesce(array_agg(f), '{}') all_forms from tokens, unnest(forms) f)
  , found as (
    select s.*, (select count(*) from tokens where s.words && forms) as hit,
           coalesce(s.chapter_id = any (m.chapters), false) as in_chapter,
           coalesce(s.channel_id = any (m.channels), false) or coalesce(s.words @> array[m.teacher], false) as by_teacher
    from public.video_search s, every
    where not s.is_short and s.playable
      and (m.class_level is null or s.class_level is null or s.class_level = m.class_level)
      and (cardinality(m.subjects) = 0 or cardinality(s.subjects) = 0 or s.subjects && m.subjects or s.subjects <@ wide)
      and (s.chapter_id = any (m.chapters) or s.channel_id = any (m.channels) or s.words @> array[m.teacher] or s.words && all_forms
           or (asked = 0 and m.chapters is null and m.channels is null and m.teacher is null and (m.class_level is not null or cardinality(m.subjects) > 0) and s.class_level is not distinct from coalesce(m.class_level, s.class_level)
               and (cardinality(m.subjects) = 0 or s.subjects && m.subjects or (cardinality(s.subjects) > 0 and s.subjects <@ wide))))
  ), scored as (
    select video_id, published_at,
      case when by_teacher then 1000 else 0 end
      + case when in_chapter then 100 when m.chapters is null and asked > 0 and hit = asked and position(' ' || array_to_string(m.words, ' ') || ' ' in ' ' || title || ' ') > 0 then 90 else 0 end
      + case when asked > 0 then case when hit = asked then 60 else 30.0 * hit / asked end else 0 end as base,
      case when m.class_level is not null and class_level = m.class_level then 8 else 0 end
      + case when cardinality(m.subjects) > 0 and subjects && m.subjects then 4 else 0 end as extra,
      in_chapter or by_teacher or asked = 0 or hit = asked as sure,
      (case when by_teacher then 4 else 0 end + case when in_chapter then 2 else 0 end + case when hit = asked then 1 else 0 end) as fits,
      case when lang is null then 0 when medium = lang then 2 when medium is null then 1 else 0 end as same_language,
      case when chapter_id = any (m.named) then 1 else 0 end as named
    from found
  ), picked as (
    -- Half-matches only when nothing matches properly. "Latest" and "oldest" sort the good matches only.
    select *, max(base) over () as top, bool_or(sure) over () as any_sure from scored
  ), ordered as (
    select video_id, row_number() over (order by
        -- Best: what was asked for, then the student's language, then the chapter of that very name, then the closest title, then newer.
        case when p_sort in ('latest', 'oldest') then null else fits * 100 + extra end desc nulls last,
        case when p_sort in ('latest', 'oldest') then null else same_language end desc nulls last,
        case when p_sort in ('latest', 'oldest') then null else named end desc nulls last,
        case when p_sort in ('latest', 'oldest') then null else base end desc nulls last,
        case when p_sort = 'oldest' then published_at end asc nulls last,
        published_at desc nulls last, video_id) as place
    from picked where (sure or not any_sure) and (coalesce(p_sort, 'best') not in ('latest', 'oldest') or base >= top - 45)
  )
  select coalesce(array_agg(video_id order by place) filter (where place <= o + n), '{}'), count(*) > n into ids, more
    from (select * from ordered where place > o order by place limit n + 1) x;

  if o = 0 and cardinality(ids) = 0 then
    select c.chapter_name_en || ' class ' || c.class_level into hint from public.chapter_names k join public.chapters c on c.id = k.chapter_id
      where extensions.similarity(k.norm, public.learn_norm(p_query)) >= 0.2
      order by extensions.similarity(k.norm, public.learn_norm(p_query)) desc, k.main desc limit 1;
  end if;
  return jsonb_build_object('more', more, 'corrected', m.corrected, 'did_you_mean', hint, 'items', coalesce((
    select jsonb_agg(to_jsonb(v) - 'tags' - 'hashtags' || jsonb_build_object(
        'youtube_channels', (select to_jsonb(c) from (select channel_title, channel_handle, channel_avatar, subscriber_count, channel_banner_url, description
                             from public.youtube_channels where channel_id = v.channel_id) c),
        'youtube_playlists', (select jsonb_build_object('title', p.title) from public.youtube_playlists p where p.playlist_id = v.playlist_id)) order by i.k)
    from unnest(ids) with ordinality i(id, k) join public.youtube_videos v on v.video_id = i.id), '[]'::jsonb));
end $$;

-- 5. SUGGESTIONS WHILE TYPING --------------------------------------------------------------
-- Empty text: the student's own last searches. Otherwise own searches, chapters, teachers.
create function public.search_suggestions(p_text text default '') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); said text := lower(btrim(left(coalesce(p_text, ''), 80))); q text := public.learn_norm(left(coalesce(p_text, ''), 80));
  s text; cls text; hindi boolean := coalesce(p_text, '') ~ '[ऀ-ॿ]'; result jsonb;
begin
  if said = '' then
    return coalesce((select jsonb_agg(jsonb_build_object('kind', 'recent', 'text', query) order by t desc) from (
      select min(query) query, max(created_at) t from public.search_history where user_id = me group by lower(btrim(query)) order by 2 desc limit 8) x), '[]');
  end if;
  cls := substring(' ' || q || ' ' from ' (9|10|11|12) ');
  q := btrim(regexp_replace(regexp_replace(' ' || q || ' ', ' (class |कक्सा )?(9|10|11|12) (th |class )?', ' '), '^ (class|कक्सा) ', ' '));
  s := public.learn_sound(q);
  with mine as (
    select 1 as o, 'recent' as kind, min(query) as text, null::text as hint, extract(epoch from max(created_at)) as rank from public.search_history
      where user_id = me and position(said in lower(query)) > 0 and lower(btrim(query)) <> said group by lower(btrim(query)) order by 5 desc limit 2
  ), chapter as (
    select 3, 'chapter', case when hindi then c.chapter_name_hi when c.chapter_name_en = upper(c.chapter_name_en) then initcap(c.chapter_name_en) else c.chapter_name_en end || ' class ' || c.class_level,
           'Class ' || c.class_level || ' · ' || initcap(c.subject), x.near * 1000 + (select count(*) from public.video_search v where v.chapter_id = c.id) as rank
    from (select chapter_id, max(case when norm like q || '%' then 3 when norm like '% ' || q || '%' then 2 when sound like s || '%' and length(s) >= 4 then 2
                                      else extensions.similarity(norm, q) end + case when main then 0.5 else 0 end) near
          from public.chapter_names where length(q) >= 2 and (cls is null or class_level = cls)
            and (norm like q || '%' or norm like '% ' || q || '%' or (length(s) >= 4 and sound like s || '%') or (length(q) >= 5 and norm operator(extensions.%) q and extensions.similarity(norm, q) >= 0.45))
          group by 1) x join public.chapters c on c.id = x.chapter_id
    order by rank desc limit 5
  ), teacher as (
    select * from (
      select 2, 'teacher', c.channel_title, 'Channel', 1e6 from public.youtube_channels c where length(q) >= 2 and ' ' || public.learn_norm(c.channel_title) like '% ' || q || '%'
      union all
      select 2, 'teacher', case word when 'sir:vika' then 'Vikas' else initcap(split_part(word, ':', 2)) end || case when hindi or word ~ '[ऀ-ॿ]' then ' सर' else ' Sir' end, 'Teacher', uses from public.search_words
        where length(q) >= 2 and uses >= 10 and word like 'sir:' || q || '%') t order by 5 desc limit 2
  )
  select jsonb_agg(jsonb_build_object('kind', kind, 'text', text, 'hint', hint) order by o, rank desc) into result
    from (select * from mine union all select * from chapter union all select * from teacher) a;
  return coalesce(result, '[]');
end $$;

revoke execute on function public.learn_loose(text), public.learn_teachers(text), public.video_words(public.youtube_videos), public.save_video_words(),
  public.fill_video_search(integer, integer), public.fill_search_words(), public.read_search(text),
  public.said_medium(text), public.is_hindi(text), public.video_medium(text, text, text, text), public.student_medium(uuid),
  public.search_videos(text, text, integer, integer), public.search_suggestions(text) from public, anon, authenticated;
grant execute on function public.search_videos(text, text, integer, integer), public.search_suggestions(text) to authenticated;
