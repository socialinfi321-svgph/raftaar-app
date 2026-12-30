-- SEARCH FOR EACH STUDENT. Run after search-names.sql. search-for-you-undo.sql takes it back.
-- No table is made or changed and no row of a student is touched. What a student likes is read from their own history when they open the search, and only for them.
-- The phone puts it into the order of the results; the saved answers stay the same for everybody.

-- 1. NAMES OF TEACHERS as the titles write them: the search keeps "vika", the titles say "Vikas"
create or replace function public.teacher_name(p_word text) returns text
language sql stable security definer set search_path = '' as $$
  select initcap(coalesce((select shown from public.search_phrases where phrase = p_word), p_word))
$$;

-- 2. WHAT A STUDENT LIKES
create or replace function public.student_likes(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  -- Watched: a point for each minute, at most 30 for one video. Older than a month counts half, two months a quarter.
  with watched as (
    select s.subjects, s.words, s.channel_id, 'v:' || w.video_id as one, least(w.seconds_watched / 60.0, 30) * power(0.5, extract(epoch from now() - w.last_watched_at) / (30 * 86400)) as points
      from (select * from public.watch_history where user_id = p_user and seconds_watched >= 60 and last_watched_at > now() - interval '180 days' order by last_watched_at desc limit 200) w
      join public.video_search s on s.video_id = w.video_id
  -- Searched: 3 points for each different search, also when it was a suggestion
  ), searched as (
    select learned, 'q:' || learned as one, 3 * power(0.5, extract(epoch from now() - max(at)) / (30 * 86400)) as points
      from (select public.learn_norm(query) learned, created_at at from public.search_history where user_id = p_user and created_at > now() - interval '180 days' order by created_at desc limit 100) h group by learned
  ), signs as (
    select 'subject' kind, x as liked, one, points from watched, unnest(subjects) x
    union all select 'subject', x, one, points from searched, unnest(public.learn_subjects(learned)) x
    union all select 'teacher', substr(x, 5), one, points from watched, unnest(words) x where x ^@ 'sir:'
    union all select 'teacher', x, one, points from searched, unnest(public.learn_teachers(learned)) x where exists (select 1 from public.search_words where word = 'sir:' || x)
    union all select 'coaching', b.brand, one, points from watched join public.channel_brands b using (channel_id)
    union all select distinct 'coaching', b.brand, one, points from searched join public.channel_brands b on ' ' || learned || ' ' like any (array['% ' || public.learn_norm(b.brand) || ' %', '% ' || public.learn_norm(b.short) || ' %'])
  ), total as (select greatest(sum(points), 0.001) t from (select points from watched union all select points from searched) x),
  -- Three different videos or searches at least, and a quarter of all: one video is no habit
  liked as (select kind, liked, sum(points) p, row_number() over (partition by kind order by sum(points) desc, liked) place from signs group by 1, 2
    having count(distinct one) >= 3 and sum(points) >= 0.25 * (select t from total))
  select jsonb_build_object(
    'subjects', coalesce((select jsonb_agg(liked order by place) from liked where kind = 'subject' and place <= 2), '[]'::jsonb),
    'teachers', coalesce((select jsonb_agg(lower(public.teacher_name(liked)) order by place) from liked where kind = 'teacher' and place <= 2), '[]'::jsonb),
    'coachings', coalesce((select jsonb_agg(jsonb_build_object('name', lower(b.short), 'channels', b.ids) order by place) from liked
      join (select brand, min(short) short, array_agg(channel_id) ids from public.channel_brands group by 1) b on b.brand = liked where kind = 'coaching' and place <= 2), '[]'::jsonb))
$$;
-- 3. A FEW VIDEOS OF WHAT THE STUDENT LIKES, for a search that many videos fit equally well ("bihar board", "one shot").
-- They come from the best group of the search only, so none of them fits it less. Never saved for others.
create or replace function public.search_for_me(p_query text, p_exact boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = force_custom_plan set work_mem = '16MB' as $$
declare me uuid := (select auth.uid()); likes jsonb; found public.search_part[]; mine text; my_medium text; my_subjects text[]; my_teachers text[]; my_channels text[];
begin
  if me is null then return '[]'; end if;
  likes := public.student_likes(me);
  my_subjects := array(select jsonb_array_elements_text(likes->'subjects')); my_teachers := array(select 'sir:' || public.learn_norm(x) from jsonb_array_elements_text(likes->'teachers') x);
  my_channels := array(select jsonb_array_elements_text(c->'channels') from jsonb_array_elements(likes->'coachings') c);
  if cardinality(my_subjects || my_teachers || my_channels) = 0 then return '[]'; end if;
  select x.parts into found from public.search_parse(p_query, false, coalesce(p_exact, false)) x;
  if coalesce(cardinality(found), 0) = 0 then return '[]'; end if;
  if not exists (select 1 from unnest(found) p where p.kind = 'class') then mine := (select class_level from public.student_classes(me) limit 1); end if;
  my_medium := public.student_medium(me);
  return coalesce((
    with m as materialized (select * from public.search_match(found)),
    best as materialized (select video_id, fit from m where fit = (select max(fit) from m)),
    liked as (select b.video_id, b.fit, s.channel_id, s.medium, 2 * (s.subjects && my_subjects)::integer + 3 * (s.words && my_teachers)::integer + (s.channel_id = any (my_channels))::integer as points
      from best b join public.video_search s on s.video_id = b.video_id
      where (select count(*) from best) >= 24 and (mine is null or s.class_level is null or s.class_level = mine) and (my_medium is null or s.medium is null or s.medium = my_medium)
        and (s.subjects && my_subjects or s.words && my_teachers or s.channel_id = any (my_channels))),
    hot as (select l.*, l.points * sqrt(coalesce(y.view_count, 0)::double precision / (greatest(extract(epoch from now() - y.published_at)::double precision / 86400, 0) + 20)) as at from liked l join public.youtube_videos y on y.video_id = l.video_id),
    -- Only the coaching: when nothing of the liked subjects and teachers fits the search
    turns as (select h.*, at / row_number() over (partition by channel_id order by at desc, video_id) as place from hot h where points >= 2 or not exists (select 1 from hot where points >= 2)),
    few as (select * from turns order by place desc, video_id limit 6)
    select jsonb_agg(jsonb_build_object('video_id', v.video_id, 'title', v.title, 'channel_id', v.channel_id, 'published_at', v.published_at, 'description_short', left(v.description_short, 300), 'view_count', v.view_count, 'like_count', v.like_count,
        'duration_seconds', v.duration_seconds, 'is_short', v.is_short, 'subject', v.subject, 'class_level', v.class_level, 'chapter_name_en', v.chapter_name_en, 'playlist_id', v.playlist_id, 'playlist_position', v.playlist_position,
        'medium', f.medium, 'grp', f.fit, 'youtube_channels', (select to_jsonb(c) from (select channel_title, channel_handle, channel_avatar, subscriber_count from public.youtube_channels where channel_id = v.channel_id) c)) order by f.place desc, f.video_id)
    from few f join public.youtube_videos v on v.video_id = f.video_id), '[]'::jsonb);
end $$;
revoke all on function public.search_for_me(text, boolean) from public, anon;
grant execute on function public.search_for_me(text, boolean) to authenticated;

revoke all on function public.teacher_name(text), public.student_likes(uuid) from public, anon, authenticated;

-- 4. "... Wallah" is a name with any subject before it
CREATE OR REPLACE FUNCTION public.learn_subjects(p_norm text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  with t as (select ' ' || regexp_replace(regexp_replace(p_norm, '(^| )[^ ]+ ?(wallah|walla|wala|वाला)(?= |$)', ' ', 'g'), '(hindi|english|हिंदि|इंग्लिस) (medium|meadium|मिडियम|माध्यम)', '', 'g') || ' ' s)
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
$function$;

CREATE OR REPLACE FUNCTION public.real_subject(p_subject text, p_title text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  -- "Physics Wallah" is a name: the subject counts only when the title says it apart from that
  select case when p_title ~* (p_subject || '\s*wal') and regexp_replace(p_title, p_subject || '\s*wal', '', 'gi') !~* p_subject
      and not public.learn_subjects(public.learn_norm(regexp_replace(p_title, p_subject || '\s*wall?ah?', '', 'gi'))) @> array[p_subject] then null else p_subject end
$function$;

-- 5. The teacher's name from the titles
CREATE OR REPLACE FUNCTION public.favourite_teacher(p_user uuid)
 RETURNS TABLE(channel_id text, teacher text, label text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with seen as (
    select s.channel_id, s.words, w.last_watched_at as at from public.watch_history w join public.video_search s on s.video_id = w.video_id
    where w.user_id = p_user and w.seconds_watched >= 120 order by w.last_watched_at desc limit 10
  ), channel as (
    select s.channel_id from seen s where s.channel_id is not null group by 1 having count(*) >= 3 order by count(*) desc, max(at) desc limit 1
  ), person as (
    select t from seen, unnest(words) t where t like 'sir:%' group by 1 having count(*) >= 3 order by count(*) desc, max(at) desc limit 1
  )
  select (select c.channel_id from channel c), (select t from person),
    coalesce((select public.teacher_name(split_part(t, ':', 2)) from person),
             (select public.coaching(y.channel_title) from public.youtube_channels y join channel c on c.channel_id = y.channel_id))
  where exists (select 1 from channel) or exists (select 1 from person)
$function$;

CREATE OR REPLACE FUNCTION public.search_suggestions(p_text text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid(); said text := lower(btrim(left(coalesce(p_text, ''), 80))); q text := public.learn_norm(left(coalesce(p_text, ''), 80));
  s text; cls text; hindi boolean := coalesce(p_text, '') ~ '[ऀ-ॿ]'; result jsonb; reading smallint[]; fav text;
begin
  -- The chapters the student is on now, most interest first, and the teacher watched most.
  select array_agg(id order by i desc) into reading from (
    select c.id, u.interest * power(0.5, extract(epoch from now() - u.interest_at) / (14 * 86400)) i
    from public.user_learning u join public.chapters c on c.class_level = u.class_level and c.subject = u.subject and c.chapter_name_en = u.chapter_name_en
    where u.user_id = me and u.interest >= 1 order by 2 desc limit 3) x;
  select f.label into fav from public.favourite_teacher(me) f;

  cls := substring(' ' || q || ' ' from ' (9|10|11|12) ');
  q := btrim(regexp_replace(regexp_replace(' ' || q || ' ', ' (class |कक्सा )?(9|10|11|12) (th |class )?', ' '), '^ (class|कक्सा) ', ' '));
  s := public.learn_sound(q);
  with mine as (
    select 1 as o, 'recent' as kind, min(query) as text, null::text as hint, extract(epoch from max(created_at)) as rank from public.search_history
      where user_id = me and (said = '' or (position(said in lower(query)) > 0 and lower(btrim(query)) <> said))
      group by lower(btrim(query)) order by 5 desc limit case when said = '' then 8 else 3 end
  ), found as (
    select chapter_id, max(case when norm like q || '%' then 3 when norm like '% ' || q || '%' then 2 when sound like s || '%' and length(s) >= 4 then 2
                                else extensions.similarity(norm, q) end + case when main then 0.5 else 0 end) near
    from public.chapter_names where length(q) >= 1 and (cls is null or class_level = cls)
      and ((length(q) >= 2 or chapter_id = any (reading)) and (norm like q || '%' or norm like '% ' || q || '%')
        or (length(s) >= 4 and sound like s || '%') or (length(q) >= 5 and norm operator(extensions.%) q and extensions.similarity(norm, q) >= 0.45))
    group by 1
    union all select unnest(reading[1:2]), 1 where said = ''
  ), chapter as (
    select c.id, case when hindi then c.chapter_name_hi when c.chapter_name_en = upper(c.chapter_name_en) then initcap(c.chapter_name_en) else c.chapter_name_en end as name,
           c.class_level, c.subject, coalesce(c.id = any (reading), false) as is_reading,
           case when c.id = any (reading) then x.near * 10 - array_position(reading, c.id) else x.near * 1000 + (select count(*) from public.video_search v where v.chapter_id = c.id) end as rank
    from found x join public.chapters c on c.id = x.chapter_id order by 5 desc, 6 desc limit 5
  ), teacher as (
    select 4, 'teacher', case when kind = 'Teacher' then public.teacher_name(lower(text)) || case when text ~ '[ऀ-ॿ]' then ' सर'
        when exists (select 1 from public.video_search v where v.words @> array['sir:' || lower(text)] and v.title ~ (lower(text) || ' (maam|mam|madam)( |$)')) then ' Ma''am' else ' Sir' end else text end,
      kind, uses from (
      select c.channel_title as text, 'Channel' as kind, 1e6 as uses from public.youtube_channels c where length(q) >= 2 and ' ' || public.learn_norm(c.channel_title) like '% ' || q || '%'
      union all
      select initcap(split_part(word, ':', 2)), 'Teacher', uses from public.search_words where length(q) >= 2 and uses >= 10 and word like 'sir:' || q || '%'
      order by 3 desc limit 2) t
  ), lines as (
    select * from mine
    union all select case when is_reading then 2 else 4 end, 'chapter', name || ' class ' || class_level,
        case when is_reading then 'Abhi padh rahe ho · ' else '' end || 'Class ' || class_level || ' · ' || initcap(subject), rank from chapter
    union all (select 3, 'teacher', name || ' ' || fav, 'Aapke teacher', 0 from chapter where fav is not null order by is_reading desc, rank desc limit 1)
    union all select * from teacher
  )
  select jsonb_agg(jsonb_build_object('kind', kind, 'text', text, 'hint', hint) order by o, rank desc) into result
    from (select distinct on (lower(btrim(text))) * from lines order by lower(btrim(text)), o) a;
  return coalesce(result, '[]');
end $function$;

CREATE OR REPLACE FUNCTION public.search_ideas(p_typed text, p_parts search_part[], p_ids text[], p_unfinished boolean)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare said text; last public.search_part; stem text; ends text[]; own text[]; out text[]; r record; n integer := cardinality(p_ids); total real; has_class boolean; has_number boolean; channel_named boolean; latin boolean; key text; seen text[] := '{}';
  phrases text[] := '{}'; classes text[] := '{}'; names text[] := '{}'; teachers text[] := '{}'; numbers text[] := '{}'; with_class text; one_subject text[]; batches text[] := '{}';
begin
  said := btrim(regexp_replace(lower(p_typed), '\s+', ' ', 'g'));
  if p_unfinished then said := regexp_replace(regexp_replace(said, '\m(9|1[0-2])t$', '\1th'), '\m(class) 1$', '\1'); end if; -- "12t", "class 1"
  if coalesce(n, 0) = 0 or coalesce(cardinality(p_parts), 0) = 0 then return '{}'; end if;
  total := greatest((select reltuples from pg_catalog.pg_class where oid = 'public.video_search'::regclass), 1000) * 0.8;
  last := (select x from unnest(p_parts) x where (x).kind = 'word' order by (x).starts is not null desc limit 1);
  latin := said !~ '[ऀ-ॿ]';
  has_class := exists (select 1 from unnest(p_parts) where kind = 'class');
  has_number := exists (select 1 from unnest(p_parts) where kind = 'number');
  channel_named := exists (select 1 from unnest(p_parts) where cardinality(channels) > 0);
  own := array(select distinct x from unnest(p_parts) p, unnest(coalesce(p.exact, '{}') || coalesce(p.near, '{}') || string_to_array(coalesce(p.value, ''), ' ')) x where x <> '');

  -- What these videos are about: the subject that was typed, or the one that nearly all of them have
  select case when count(distinct p.subjects) = 1 then min(p.subjects) end into one_subject from unnest(p_parts) p where cardinality(p.subjects) > 0;
  if one_subject is null and not exists (select 1 from unnest(p_parts) p where cardinality(p.subjects) > 0) then
    one_subject := (select array_agg(x) from (select x from public.video_search s, unnest(s.subjects) x where s.video_id = any (p_ids) group by x having count(*) >= 0.7 * n) y);
  end if;

  -- An unfinished word is finished first, as the titles have it
  ends := array[said];
  if p_unfinished and last.starts is not null then
    ends := array(select case when x.w = last.typed and coalesce(s.shown, '') not like substring(said from '\S+$') || '%' then said else regexp_replace(said, '\S+$', '') || coalesce(s.shown, x.w) end from (
        select w, count(distinct v.video_id) c from public.video_search v, unnest(string_to_array(v.title, ' ')) w where v.video_id = any (p_ids)
          and (w like last.starts || '%' and (length(w) >= 2 or length(last.typed) >= 2) or w = any (last.near) and w !~ '[ऀ-ॿ]' = latin) and not (w in ('class', 'th') and has_class)
          and (w !~ '^[0-9]' or last.typed ~ '^[0-9]') and (w = last.typed or length(last.typed) > 2 or public.phrase_tells(w))
          group by 1 order by w like last.starts || '%' desc, 2 desc limit case when length(last.typed) <= 2 then 8 else 4 end) x
      left join public.search_phrases s on s.phrase = x.w where (x.c >= greatest(1, n / 25) or x.w = last.typed) order by x.w like last.starts || '%' desc, x.c desc);
    if cardinality(ends) = 0 then ends := array[said]; end if;
    own := own || string_to_array(public.learn_norm(regexp_replace(ends[1], '^.*\s', '')), ' ');
  end if;
  stem := ends[1];

  for r in
    with v as materialized (select s.video_id, s.channel_id, s.class_level, s.title, s.words, s.subjects from public.video_search s where s.video_id = any (p_ids)),
    counted as materialized (select x.phrase, least(count(*), n)::integer c from public.video_facts f, unnest(f.pieces) x(phrase) where f.video_id = any (p_ids) and not string_to_array(x.phrase, ' ') && own
      group by 1 having count(*) >= case when n >= 6 then 2 else 1 end order by 2 desc limit 300),
    known as materialized (select c.phrase, c.c, p.shown, ln(1 + total / greatest(p.uses, c.c)) rare from counted c join public.search_phrases p on p.phrase = c.phrase
      where (one_subject is null or cardinality(public.learn_subjects(c.phrase)) = 0 or public.learn_subjects(c.phrase) && one_subject)
        and p.uses >= case when c.phrase ~ ' ' or length(c.phrase) >= 5 then 3 else 30 end and (not latin or c.phrase !~ '[ऀ-ॿ]') and c.phrase !~ '[a-z][0-9]{3,}'),
    -- "one shot", not "shot": a part of a longer phrase that is just as common is left out
    sirs as materialized (select coalesce(array_agg(distinct substr(w, 5)), '{}') a from v, unnest(v.words) w where w like 'sir:%'),
    best as materialized (select k.* from known k where not string_to_array(k.phrase, ' ') && (select a from sirs) and k.phrase !~ ' by ' and not exists (select 1 from public.known_batches b where b.spellings && string_to_array(k.phrase, ' ') and not b.spellings && own) order by c * least(rare, 1.6) desc limit 70),
    whole as (select a.* from best a where not exists (select 1 from best b where b.phrase <> a.phrase and position(' ' || a.phrase || ' ' in ' ' || b.phrase || ' ') > 0 and b.c >= 0.7 * a.c and length(b.shown) <= 34)
      and not case when a.c > 0.5 * n and a.phrase !~ ' ' then cardinality(public.learn_subjects(a.phrase)) > 0 else false end),
    names as (
      select 'teacher' kind, 'by ' || public.teacher_name(substr(w, 5)) || case when bool_or(v.title ~ (substr(w, 5) || ' (maam|ma am|mam|madam|मैम|मैडम)( |$)')) then ' Ma''am' else ' Sir' end as shown, count(*)::integer c, substr(w, 5) as phrase
        from v, unnest(v.words) w where w like 'sir:%' and not substr(w, 5) = any (own) and (not latin or w !~ '[ऀ-ॿ]')
          -- a teacher is a name that nearly always has "Sir" or "Ma'am" behind it; "new sir", "class sir" are none
          and (select k.uses from public.search_words k where k.word = w) >= greatest(2, 0.2 * (select k.uses from public.search_words k where k.word = substr(w, 5))) group by w
      union all select 'channel', b.short, count(*)::integer, public.learn_norm(b.brand) from v join public.channel_brands b on b.channel_id = v.channel_id where not channel_named group by b.brand, b.short
        having not bool_or(b.off_topic) or count(*) >= n / 5 -- talks and podcasts only where they are really about it
      union all select 'batch', b.shown || case when stem ~* 'batch' then '' else ' batch' end, count(*)::integer, b.name from v join public.channel_brands h using (channel_id) join public.known_batches b on b.spellings && v.words
        -- not when only the channel is called so
        where not b.spellings && own and (v.title ~ ('(^| )(' || array_to_string(b.spellings, '|') || ')( |$)') or not b.spellings && string_to_array(public.learn_norm(h.channel_title), ' ')) group by b.name, b.shown
      union all select 'class', 'class ' || v.class_level, count(*)::integer, 'class ' || v.class_level from v where v.class_level is not null and not has_class group by v.class_level
      union all (select 'number', concat_ws(' ', case when not s1 = any (select unnest(subjects) from unnest(p_parts)) then s1 end, 'chapter ' || substr(w, 4)), count(*)::integer, w
        from (select v.words, coalesce(v.subjects[1], '') s1 from v) v, unnest(v.words) w where w like 'ch:%' and not has_number group by w, s1 having count(*) >= case when stem ~ '(^| )chapter$' then 2 else greatest(2, n / 4) end order by 3 desc limit case when stem ~ '(^| )chapter$' then 12 else 1 end))
    select * from (
      (select 'phrase' as kind, w.shown, w.c, w.phrase, w.c * least(w.rare, 1.6) as score from whole w where length(w.shown) <= 40 order by 5 desc limit 25)
      union all (select x.kind, x.shown, x.c, x.phrase, x.c::double precision from names x where x.c >= case when x.kind = 'teacher' then greatest(1, n / 60) when x.kind = 'batch' then greatest(2, n / 30) else greatest(1, n / 40) end)) y
    -- Channels and teachers take turns: which one stands first depends on the search and the week, not on how many videos a channel has
    order by case when y.kind in ('channel', 'teacher') then 0 else score end desc, hashtext(said || y.phrase || to_char(now(), 'IYYYIW'))
  loop
    if r.kind = 'class' then classes := classes || r.shown;
    elsif r.kind = 'channel' then
      continue when string_to_array(r.phrase, ' ') && own; -- not "disha Disha"
      names := names || r.shown;
    elsif r.kind = 'batch' then batches := batches || r.shown;
    elsif r.kind = 'teacher' then teachers := teachers || r.shown;
    elsif stem ~ '(^| )chapter$' then
      if r.kind = 'number' and substr(r.phrase, 4) <> all (numbers) then numbers := numbers || substr(r.phrase, 4); end if;
    else
      -- the same words in another order, or only one small word more, is the same suggestion
      key := array_to_string(array(select distinct x from unnest(string_to_array(r.phrase, ' ')) x where x !~ '^(20[0-9]{2}|th|bihar|board|class|video|question|exam|important|vvi)$' order by 1), ' ');
      if key = '' then key := r.phrase; end if;
      continue when exists (select 1 from unnest(seen) s where string_to_array(s, ' ') @> string_to_array(key, ' ') or string_to_array(key, ' ') @> string_to_array(s, ' '));
      seen := seen || key;
      phrases := phrases || r.shown;
    end if;
  end loop;
  -- "physics class": now the number of the class belongs there
  with_class := case when stem ~ '(^| )class$' and cardinality(classes) > 0 then regexp_replace(stem, 'class$', classes[1]) else stem end;
  -- one or two letters can become many words: several of them, not one word with everything behind it
  out := case when length(last.typed) <= 2 and p_unfinished then array_remove(ends[1:5], said) when ends[1] <> said then ends[1:1] else '{}' end;
  if stem ~ '(^| )class$' then
    out := array(select regexp_replace(stem, 'class$', c) from unnest(classes[1:4]) c);
    classes := '{}';
  end if;
  if cardinality(numbers) > 0 then -- "chapter": its number belongs there
    return array(select stem || ' ' || x from unnest(numbers[1:6]) with ordinality u(x, o) order by o) || case when p_unfinished then ends[2:4] else '{}' end;
  end if;
  out := out || array(select case when k = 'c' then stem else with_class end || ' ' || x from (
      select x, 'p' k, o * 2.0 as at from unnest(phrases) with ordinality u(x, o)
      union all select x, 'c', o * 3.0 - 1.1 from unnest(classes[1:2]) with ordinality u(x, o)
      union all select x, 'n', o * 4.0 + 0.5 from unnest(names[1:3]) with ordinality u(x, o)
      union all select x, 'b', o * 6.0 + 0.9 from unnest(batches[1:1]) with ordinality u(x, o)
      union all select x, 't', o * 5.0 + 1.3 from unnest(teachers[1:2]) with ordinality u(x, o)) z where x is not null order by at) || ends[2:3];
  return array(select x from (select (array_agg(x order by o))[1] x, min(o) o from unnest(out) with ordinality u(x, o) where x <> said and x is not null group by lower(x)) z order by o limit 10);
end $function$;

-- 6. What the phone gets when the search opens, only about the student who asks
CREATE OR REPLACE FUNCTION public.search_me()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'class', (select class_level from public.student_classes((select auth.uid())) limit 1),
    'likes', public.student_likes((select auth.uid())),
    'medium', public.student_medium((select auth.uid())),
    'recent', coalesce((select jsonb_agg(q order by at desc) from (select min(query) q, max(created_at) at from public.search_history where user_id = (select auth.uid()) group by lower(btrim(query)) order by 2 desc limit 30) x), '[]'::jsonb))
$function$;
