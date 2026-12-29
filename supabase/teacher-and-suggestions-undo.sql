-- Puts back the functions as they were before teacher-and-suggestions.sql. No student data is touched.
create or replace function public.learn_subjects(p_norm text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  with t as (select ' ' || regexp_replace(p_norm, '(hindi|english|हिंदि|इंग्लिस) (medium|meadium|मिडियम|माध्यम)', '', 'g') || ' ' s)
  select coalesce(array_agg(v.name), '{}') from t, (values
    ('physics', '{physic,physics,phy,भौतिकि,भौतिक विज्ञान,bhautiki}'::text[]),
    ('chemistry', '{chemistry,chem,che,रसायन विज्ञान,रसायन सास्त्र,रसायनसास्त्र}'::text[]),
    ('biology', '{biology,bio,bology,जिव विज्ञान,जिवविज्ञान,jiv vigyan}'::text[]),
    ('maths', '{math,mathematic,गनित,ganit}'::text[]),
    ('history', '{history,histroy,इतिहास,itihas}'::text[]),
    ('political science', '{political science,poltical science,political,pol sc,pol sci,pol,polity,civic,राजनिति सास्त्र,राजनितिक सास्त्र,राजनितिसास्त्र,राजनितिक विज्ञान}'::text[]),
    ('geography', '{geography,geograpy,geo,भुगोल,bhugol}'::text[]),
    ('economics', '{economic,eco,अर्थसास्त्र,arthshastra,arthashastra}'::text[]),
    ('home science', '{home science,home sc,home,गृहविज्ञान,गृह विज्ञान}'::text[]),
    ('sociology', '{sociology,समाजसास्त्र,समाज सास्त्र}'::text[]),
    ('psychology', '{psychology,मनोविज्ञान}'::text[]),
    ('accountancy', '{accountancy,account,accounting,लेखासास्त्र,लेखांकन}'::text[]),
    ('business studies', '{business studie,business study,bst,व्यवसाय अध्ययन,व्यावसायिक अध्ययन}'::text[]),
    ('entrepreneurship', '{entrepreneurship,ep,उद्यमिता}'::text[]),
    ('disaster management', '{disaster management,आपदा प्रबंधन}'::text[]),
    ('hindi', '{godhuli,varnika,गोधुलि,वर्निका,गद्यखंड,काव्यखंड,गद्य खंड,काव्य खंड,हिंदि,hindi}'::text[]),
    ('sanskrit', '{sanskrit,sanskrt,संस्कृत}'::text[]),
    ('english', '{english,अंग्रेजि,prose,poetry,panorama,rainbow}'::text[])
  ) v(name, words) where exists (select 1 from unnest(v.words) w where position(' ' || w || ' ' in t.s) > 0)
$$;

create or replace function public.video_words(v public.youtube_videos) returns public.video_search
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

create or replace function public.read_search(p_query text) returns public.search_meaning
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

create or replace function public.search_videos(p_query text, p_sort text default 'best', p_limit integer default 30, p_offset integer default 0) returns jsonb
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

create or replace function public.search_suggestions(p_text text default '') returns jsonb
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

create or replace function public.learn_from_search() returns trigger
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

-- Subjects and chapters as before
update public.youtube_videos v set chapter_id = g.chapter_id, chapter_name_en = g.chapter_name_en, video_type = g.video_type
  from (select x.video_id, t.* from public.youtube_videos x left join public.youtube_playlists p on p.playlist_id = x.playlist_id cross join lateral public.tag_video(x) t
        where x.title ~* 'physics\s*wal' or p.title ~* 'physics\s*wal') g
  where g.video_id = v.video_id and (v.chapter_id, v.chapter_name_en, v.video_type) is distinct from (g.chapter_id, g.chapter_name_en, g.video_type);
update public.video_search s set subjects = w.subjects, chapter_id = w.chapter_id
  from public.youtube_videos v cross join lateral public.video_words(v) w
  where v.title ~* 'physics\s*wal' and s.video_id = v.video_id and s.subjects is distinct from w.subjects;

drop function if exists public.favourite_teacher(uuid), public.real_subject(text, text), public.coaching(text);
