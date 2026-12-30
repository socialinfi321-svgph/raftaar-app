-- NO NAMES IN THE CODE. Run after search-meaning.sql. search-names-undo.sql takes it back.
-- Home, language and the older search no longer know "Raj Shamani", "Disha" or "PW" by name: what they need is read from the videos of each channel.
-- No student row and no video is changed. In the helper table video_search the language of some videos becomes "not known" (see 2).

-- 1. WHAT A CHANNEL IS LIKE
alter table public.channel_brands add column speaks_hindi boolean not null default false, add column off_topic boolean not null default false;

-- 2. COACHINGS, and what their channels are like
create or replace function public.learn_channel_brands() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.channel_brands where true;
  insert into public.channel_brands
  with c as (select channel_id, channel_title, string_to_array(public.learn_norm(channel_title), ' ') t from public.youtube_channels),
  w as (select c.channel_id, x.w, min(x.o) o from c, unnest(c.t) with ordinality x(w, o) where length(x.w) >= 2 and x.w !~ '^(class|classe|academy|institute|coaching|tutorial|online|offline|official|education|study|studie|school|art|commerce|science|junior|senior|medium|channel|live|foundation|competitive|point|hub|center|centre|th|the|and|by|with|of|for|my|new|[0-9]+)$' group by 1, 2),
  shared as (select w, count(*) named from w group by 1 having count(*) >= 2),
  size as (select channel_id, count(*) n from public.video_search group by 1),
  used as (select s.w, v.channel_id, count(*) n from shared s join public.video_search v on v.words @> array[s.w] and ' ' || v.title || ' ' like '% ' || s.w || ' %' group by 1, 2),
  own as (select s.w, s.named from shared s where (select count(*) from used u join size z using (channel_id) where u.w = s.w and u.n >= 0.005 * z.n
      and not exists (select 1 from w where w.w = s.w and w.channel_id = u.channel_id)) <= greatest(1, 0.2 * ((select count(*) from c) - s.named))),
  pick as (select distinct on (w.channel_id) w.channel_id, w.w from w join own using (w) order by w.channel_id, own.named desc, w.o),
  -- first letters of two to four words that stand together in the name of a channel
  letters as (select distinct on (o.w) o.w, array_to_string(c.t[i : i + length(o.w) - 1], ' ') whole, c.channel_id from own o, c, generate_series(1, cardinality(c.t)) i
      where length(o.w) between 2 and 4 and o.w ~ '^[a-z]+$' and i + length(o.w) - 1 <= cardinality(c.t)
        and (select string_agg(left(x, 1), '' order by k) from unnest(c.t[i : i + length(o.w) - 1]) with ordinality y(x, k)) = o.w order by o.w, i),
  named as (select c.channel_id, c.channel_title, c.t, coalesce(p.w, l.w) w from c left join pick p using (channel_id) left join letters l on l.channel_id = c.channel_id and p.w is null),
  -- "target" always has "board" behind it: that belongs to the name
  longer as (select n.w, min(n.t[array_position(n.t, n.w) + 1]) nxt from named n where n.w is not null and n.w = any (n.t) group by n.w
      having count(*) >= 2 and count(distinct coalesce(n.t[array_position(n.t, n.w) + 1], '')) = 1 and min(n.t[array_position(n.t, n.w) + 1]) !~ '^(class|classe|academy|institute|coaching|tutorial|online|offline|official|education|study|studie|school|art|commerce|science|junior|senior|medium|channel|live|foundation|competitive|point|hub|center|centre|th|the|and|by|with|of|for|my|new|[0-9]+)$')
  select n.channel_id, n.channel_title,
    case when n.w is null then btrim(n.channel_title) else initcap(coalesce(l.whole, concat_ws(' ', n.w, g.nxt))) end,
    case when n.w is null then btrim(regexp_replace(n.channel_title, '^bihar board ', '', 'i')) when l.w is not null then upper(n.w) else initcap(concat_ws(' ', n.w, g.nxt)) end
  from named n left join letters l on l.w = n.w left join longer g on g.w = n.w;
  -- the name as the channels write it: "Physics", not "Physic"
  update public.channel_brands b set brand = x.said from (
    select distinct on (b2.brand) b2.brand, array_to_string((regexp_split_to_array(btrim(c.channel_title), '\s+'))[k : k + cardinality(string_to_array(b2.brand, ' ')) - 1], ' ') said
    from public.channel_brands b2 join public.youtube_channels c on true cross join generate_series(1, 8) k
    where public.learn_norm(array_to_string((regexp_split_to_array(btrim(c.channel_title), '\s+'))[k : k + cardinality(string_to_array(b2.brand, ' ')) - 1], ' ')) = lower(b2.brand)
    order by b2.brand, c.channel_title) x where x.brand = b.brand;
  update public.channel_brands set brand = initcap(brand) where brand = upper(brand) and length(brand) > 4;
  -- In a channel that teaches in Hindi a quarter of the titles or more are Hindi, in the others hardly any
  update public.channel_brands b set speaks_hindi = x.hindi >= 0.25, off_topic = x.other >= 0.8 from (
    select channel_id, avg((medium is not distinct from 'hindi')::integer) hindi, avg((class_level is null and cardinality(subjects) = 0)::integer) other
    from public.video_search where not is_short group by 1 having count(*) >= 20) x where x.channel_id = b.channel_id;
  -- there an English title proves nothing about the language, unless it says "English Medium"
  update public.video_search s set medium = null from public.channel_brands b, public.youtube_videos v
    where b.channel_id = s.channel_id and b.speaks_hindi and s.medium = 'english' and v.video_id = s.video_id
      and public.said_medium(v.title) is null and public.said_medium((select p.title from public.youtube_playlists p where p.playlist_id = v.playlist_id)) is null;
end $$;

-- 3. LANGUAGE OF A VIDEO
create or replace function public.video_medium(p_title text, p_playlist text, p_channel text, p_handle text) returns text
language sql stable parallel safe set search_path = '' as $$
  select coalesce(public.said_medium(p_title), public.said_medium(p_playlist),
    case when p_handle ~* 'english' and p_handle !~* 'hindi' then 'english' else public.said_medium(p_channel) end,
    case when p_title ~* '\min hindi\M' or public.is_hindi(p_title) then 'hindi'
      -- Many channels teach in Hindi under English titles too, so an English title there proves nothing.
      when p_title ~ '[A-Za-z]{3}' and not exists (select 1 from public.channel_brands b where b.channel_title = p_channel and b.speaks_hindi) then 'english' end)
$$;

-- 4. HOME: one place for a channel that is not about school, whichever it is
create or replace function public.get_home_feed(p_limit integer default 20, p_skip text[] default '{}', p_subject text default null, p_match text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  other_who text[] := array(select distinct b.brand from public.channel_brands b where b.off_topic); -- talks and podcasts: at most one on a page
  me uuid := auth.uid(); n integer := least(greatest(coalesce(p_limit, 20), 1), 40);
  skip text[] := coalesce(p_skip, '{}'); skip_from integer := greatest(cardinality(coalesce(p_skip, '{}')) - 799, 1);
  words_asked text := public.learn_norm(p_match);
  -- what the student likes
  s record; m public.search_meaning; asks public.search_meaning[] := '{}'; ask_text text[] := '{}'; ask_at timestamptz[] := '{}'; ask_share double precision[] := '{0,0}'; ask_who text[];
  a1 public.search_meaning; a2 public.search_meaning; only1 boolean; only2 boolean;
  likes text[]; like_share double precision[]; seen_channels text[]; seen_who text[];
  my_class text; class_share double precision := 0; my_subjects text[] := '{}'; my_chapters smallint[] := '{}'; weak smallint[] := '{}'; weak_wrong integer[] := '{}';
  lang text; is_new boolean; classes constant text[] := '{9,10,11,12,-}';
  -- choosing
  pool public.feed_video[]; v public.feed_video; ids text[]; gone text[]; shown text[]; away text[]; every_channel text[]; liked_channels text[]; picks public.feed_video[] := '{}'; used text[] := '{}'; used_channels text[] := '{}'; used_who text[] := '{}';
  used_classes text[] := '{}'; used_subjects text[] := '{}'; plan integer[] := '{}'; kind integer; want integer; exact boolean; counts integer[]; i integer; r double precision; spread double precision[];
  last_channel text; ordered text[] := '{}'; left_over public.feed_video[]; late text[];
begin
  if me is null then return jsonb_build_object('items', '[]'::jsonb); end if;
  skip := skip[skip_from:];

  -- The last two different things searched for. A search for a class alone counts through the class below.
  for s in select q, at from (select lower(btrim(query)) q, max(created_at) at from public.search_history
             where user_id = me and created_at > now() - interval '45 days' group by 1) x order by at desc limit 4 loop
    m := public.read_search(s.q);
    continue when m.channels is null and m.teacher is null and m.chapters is null and cardinality(m.subjects) = 0 and m.words <@ '{bihar,board,bseb,video,class,study}';
    continue when cardinality(asks) = 1 and (asks[1]).channels is not distinct from m.channels and (asks[1]).chapters is not distinct from m.chapters
      and (asks[1]).teacher is not distinct from m.teacher and (asks[1]).subjects is not distinct from m.subjects;
    asks := asks || m; ask_text := ask_text || s.q; ask_at := ask_at || s.at;
    ask_share[cardinality(asks)] := case when cardinality(asks) = 1 then 0.45 else 0.15 end * public.feed_fade(s.at);
    exit when cardinality(asks) = 2;
  end loop;
  a1 := asks[1]; a2 := asks[2];
  -- Nothing but words was asked: then the words have to be there.
  only1 := a1.channels is null and a1.teacher is null and a1.chapters is null and cardinality(a1.subjects) = 0;
  only2 := a2.channels is null and a2.teacher is null and a2.chapters is null and cardinality(a2.subjects) = 0;
  select coalesce(array_agg(distinct public.coaching(c.channel_title)), '{}') into ask_who from public.youtube_channels c where c.channel_id = any (a1.channels) or c.channel_id = any (a2.channels);

  -- Coachings watched: 2 videos of a minute or more 40%, 4 or more 60%. The newest 4 decide how fresh that is.
  select array_agg(who order by share desc, at desc), array_agg(share order by share desc, at desc) into likes, like_share from (
    select who, case when count(*) >= 4 then 0.6 when count(*) >= 2 then 0.4 else 0 end * avg(public.feed_fade(at)) filter (where k <= 4) as share, max(at) as at from (
      select public.coaching(c.channel_title) who, w.last_watched_at at, row_number() over (partition by public.coaching(c.channel_title) order by w.last_watched_at desc) k
      from public.watch_history w join public.youtube_channels c on c.channel_id = w.channel_id
      where w.user_id = me and w.seconds_watched >= 60 and w.last_watched_at > now() - interval '60 days') x group by who) y where share >= 0.05;
  select coalesce(array_agg(distinct w.channel_id), '{}'), coalesce(array_agg(distinct public.coaching(c.channel_title)), '{}') into seen_channels, seen_who
    from public.watch_history w join public.youtube_channels c on c.channel_id = w.channel_id where w.user_id = me and w.seconds_watched >= 60;
  -- The same coaching searched and watched: one share, the larger one.
  if likes is not null and ask_who && likes then
    ask_share[1] := greatest(ask_share[1], (select max(x.sh) from unnest(likes, like_share) x(who, sh) where x.who = any (ask_who)));
    select array_agg(x.who order by o), array_agg(x.sh order by o) into likes, like_share from unnest(likes, like_share) with ordinality x(who, sh, o) where x.who <> all (ask_who);
  end if;
  likes := coalesce(likes, '{}'); like_share := coalesce(like_share, '{}');

  -- Class, subjects and chapters. One sign is a guess (40%), three are sure (80%), the rest stays open.
  select c.class_level, case when c.signals >= 3 then 0.8 when c.signals = 2 then 0.65 else 0.4 end into my_class, class_share from public.student_classes(me) c limit 1;
  class_share := coalesce(class_share, 0);
  select coalesce(array_agg(subject), '{}') into my_subjects from (
    select subject from public.user_learning where user_id = me and subject <> '' and chapter_name_en = '' and interest > 0
    group by subject order by sum(interest * public.feed_fade(interest_at)) desc limit 3) x;
  if my_subjects && '{physics,chemistry,biology}' and my_class in ('9', '10') then my_subjects := my_subjects || 'science'::text; end if;
  if my_subjects && '{history,geography,political science,economics}' then my_subjects := my_subjects || 'social science'::text; end if;
  select coalesce(array_agg(id), '{}') into my_chapters from (
    select c.id from public.user_learning u join public.chapters c on c.class_level = u.class_level and c.subject = u.subject and c.chapter_name_en = u.chapter_name_en
    where u.user_id = me and u.interest * public.feed_fade(u.interest_at) >= 2 order by u.interest * public.feed_fade(u.interest_at) desc limit 3) x;
  select coalesce(array_agg(c.id), '{}'), coalesce(array_agg(w.wrong), '{}') into weak, weak_wrong
    from public.weak_chapters(me) w join public.chapters c on c.class_level = w.class_level and c.subject = w.subject and c.chapter_name_en = w.chapter_name_en;
  if my_class is null and cardinality(weak) > 0 then my_class := '12'; class_share := 0.4; end if; -- the tests are for class 12
  lang := public.student_medium(me);
  is_new := cardinality(asks) = 0 and cardinality(seen_channels) = 0 and my_class is null and cardinality(weak) = 0;

  -- Not again: loaded in the app now, watched to the end in 30 days, shown in 4 days
  gone := skip || array(select w.video_id from public.watch_history w where w.user_id = me and w.last_watched_at > now() - interval '30 days'
    and w.duration_seconds > 0 and greatest(w.seconds_watched, w.position_seconds) >= 0.9 * w.duration_seconds);
  shown := gone || array(select f.video_id from public.feed_shown f where f.user_id = me and f.shown_at > now() - interval '4 days');
  select array_agg(channel_id), array_agg(channel_id) filter (where public.coaching(channel_title) = any (likes)) into every_channel, liked_channels from public.youtube_channels;

  -- Some videos of every channel in every class, by luck: old good ones come as often as new ones.
  if words_asked <> '' then
    -- A tab like "One Shot"
    ids := array(select x.video_id from public.video_search x where x.playable and not x.is_short and x.words @> regexp_split_to_array(words_asked, ' ')
      and position(words_asked in x.title) > 0 and x.video_id <> all (shown) order by random() limit 1000);
  else
    ids := array(select public.feed_draw(every_channel, classes, case when p_subject is not null then array[p_subject] end, null, case when is_new then 6 else 4 end, shown));
    if my_class is not null and cardinality(my_subjects) > 0 then ids := ids || array(select public.feed_draw(every_channel, array[my_class], my_subjects, null, 6, shown, p_subject)); end if;
    if my_class is not null then ids := ids || array(select public.feed_draw(every_channel, array[my_class], null, null, 6, shown, p_subject)); end if;
    if cardinality(my_chapters || weak) > 0 then ids := ids || array(select public.feed_draw(every_channel, null, null, my_chapters || weak, 6, shown, p_subject)); end if;
    if liked_channels is not null then
      ids := ids || array(select public.feed_draw(liked_channels, classes, null, null, 10, shown, p_subject));
    end if;
  end if;
  -- What was searched for may return although it was shown before the search
  for i in 1..cardinality(asks) loop
    continue when ask_share[i] = 0;
    m := asks[i];
    away := gone || array(select f.video_id from public.feed_shown f where f.user_id = me and f.shown_at > greatest(ask_at[i], now() - interval '4 days'));
    if m.teacher is not null or (m.channels is null and m.chapters is null and cardinality(m.subjects) = 0) then
      ids := ids || array(select x.video_id from public.video_search x where x.playable and not x.is_short and x.video_id <> all (away)
        and x.words @> case when m.teacher is null then m.words else array[m.teacher] end order by random() limit 300);
    else
      ids := ids || array(select public.feed_draw(coalesce(m.channels, every_channel), case when m.class_level is null then classes else array[m.class_level] end,
        case when m.chapters is null and cardinality(m.subjects) > 0 then m.subjects end, m.chapters[1:8], case when m.channels is null then 6 else 14 end, away, p_subject));
    end if;
  end loop;

  select array_agg(row(x.video_id, x.channel_id, public.coaching(c.channel_title), x.class_level, coalesce(x.subjects[1], ''), x.chapter_id,
      case when x.chapter_id = any (my_chapters || weak) then 3 when x.class_level = my_class and x.subjects && my_subjects then 2 when x.class_level = my_class then 1 else 0 end,
      case when ask_share[1] > 0 and (a1.channels is null or x.channel_id = any (a1.channels)) and (a1.chapters is null or x.chapter_id = any (a1.chapters))
          and (a1.class_level is null or x.class_level = a1.class_level) and (a1.chapters is not null or cardinality(a1.subjects) = 0 or x.subjects && a1.subjects)
          and (a1.teacher is null or x.words @> array[a1.teacher]) and (not only1 or x.words @> a1.words)
          and not exists (select 1 from public.feed_shown f where f.user_id = me and f.video_id = x.video_id and f.shown_at > greatest(ask_at[1], now() - interval '4 days')) then 1
        when ask_share[2] > 0 and (a2.channels is null or x.channel_id = any (a2.channels)) and (a2.chapters is null or x.chapter_id = any (a2.chapters))
          and (a2.class_level is null or x.class_level = a2.class_level) and (a2.chapters is not null or cardinality(a2.subjects) = 0 or x.subjects && a2.subjects)
          and (a2.teacher is null or x.words @> array[a2.teacher]) and (not only2 or x.words @> a2.words)
          and not exists (select 1 from public.feed_shown f where f.user_id = me and f.video_id = x.video_id and f.shown_at > greatest(ask_at[2], now() - interval '4 days')) then 2
        else 0 end,
      x.channel_id = any (seen_channels),
      -ln(1 - random()) / (case when lang is null then 1 when x.medium = lang then 3 when x.medium is null then 1.5 else 0.7 end
        * case when x.class_level is null and cardinality(x.subjects) = 0 then 0.5 else 1 end))::public.feed_video)
    into pool from public.video_search x join public.youtube_channels c using (channel_id)
    where x.video_id = any (ids) and (p_subject is null or x.subjects @> array[p_subject]) and (words_asked = '' or position(words_asked in x.title) > 0);
  pool := coalesce(pool, '{}');

  -- How many places each gets: 1, 2 = searches, 3, 4 = coachings watched, 9 = a channel that is not about school, for a new student, 0 = the others
  counts := array[round(n * ask_share[1]), round(n * ask_share[2])]::integer[];
  counts := counts || least(round(n * coalesce(like_share[1], 0)), greatest(round(n * 0.8) - counts[1] - counts[2], 0))::integer;
  counts := counts || least(round(n * coalesce(like_share[2], 0)), greatest(round(n * 0.8) - counts[1] - counts[2] - counts[3], 0))::integer;
  for i in 1..4 loop plan := plan || array_fill(i, array[counts[i]]); end loop;
  if is_new and n >= 10 then plan := plan || 9; end if;
  plan := plan || array_fill(0, array[greatest(n - cardinality(plan), 0)]);

  -- The share of class and subject is spread over the page, so the open places are there on every page.
  select array_agg((o - random()) / n order by random()) into spread from generate_series(1, n) o;
  for i in 1..n loop
    kind := plan[i]; r := spread[i]; exact := random() < 0.6;
    want := case when r < greatest(class_share * 0.4, case when cardinality(weak) > 0 then 0.25 else 0 end) then 3 when r < class_share * 0.9 then 2 when r < class_share then 1 else 0 end;
    v := null;
    select p.* into v from unnest(pool) p
      where p.video_id <> all (used) and case kind when 1 then p.asked = 1 when 2 then p.asked = 2 when 3 then p.who = likes[1] when 4 then p.who = likes[2]
          when 9 then p.who = any (other_who) else p.who <> all (likes || ask_who) and (is_new is false or p.who <> all (other_who))
            and cardinality(array_positions(used_channels, p.channel_id)) < 2 and cardinality(array_positions(used_who, p.who)) < case when p.who = any (other_who) then 1 else 5 end end
      order by case when is_new then cardinality(array_positions(used_classes, coalesce(p.class_level, '-'))) + case when p.class_level is null then 4 else 0 end end,
        case when is_new then cardinality(array_positions(used_subjects, p.subject)) end,
        case when is_new or kind in (1, 2) then 0 else abs(p.fit - want) end,
        case when want = 3 and p.fit = 3 and cardinality(weak) > 0 then (p.chapter_id = any (weak)) is not distinct from exact end desc nulls last,
        case when kind in (3, 4) and exact then p.watched end desc nulls last,
        cardinality(array_positions(used_channels, p.channel_id)) / 2, p.luck limit 1;
    -- Not enough of that kind: any other channel, still with its limits
    if v.video_id is null then
      select p.* into v from unnest(pool) p where p.video_id <> all (used)
          and cardinality(array_positions(used_channels, p.channel_id)) < 2 and cardinality(array_positions(used_who, p.who)) < case when p.who = any (other_who) then 1 else 5 end
        order by p.fit desc, p.luck limit 1;
    end if;
    -- A small tab: without limits
    if v.video_id is null then select p.* into v from unnest(pool) p where p.video_id <> all (used) order by p.fit desc, p.luck limit 1; end if;
    exit when v.video_id is null;
    picks := picks || v; used := used || v.video_id; used_channels := used_channels || v.channel_id; used_who := used_who || v.who;
    used_classes := used_classes || coalesce(v.class_level, '-'); used_subjects := used_subjects || v.subject;
  end loop;

  -- Order: never the same channel twice in a row while another one is left
  select channel_id into last_channel from public.video_search where video_id = skip[cardinality(skip)];
  left_over := picks;
  for i in 1..cardinality(picks) loop
    select p.* into v from (select q.*, count(*) over (partition by q.channel_id) as still from unnest(left_over) q) p
      order by p.channel_id is distinct from last_channel desc, 2 * p.still > cardinality(left_over) desc, random() limit 1;
    ordered := ordered || v.video_id; last_channel := v.channel_id;
    select coalesce(array_agg(q), '{}') into left_over from unnest(left_over) q where q.video_id <> v.video_id;
  end loop;

  -- Too few new ones: the ones shown longest ago, then the ones watched to the end. Never an empty Home.
  if cardinality(ordered) < n then
    select array_agg(video_id order by k) into late from (
      select x.video_id, row_number() over (order by w.video_id is not null, f.shown_at nulls first, w.last_watched_at nulls first) k from public.video_search x
        left join public.feed_shown f on f.user_id = me and f.video_id = x.video_id
        left join public.watch_history w on w.user_id = me and w.video_id = x.video_id and w.duration_seconds > 0 and greatest(w.seconds_watched, w.position_seconds) >= 0.9 * w.duration_seconds
        where not x.is_short and x.playable and x.video_id <> all (skip || ordered)
          and (p_subject is null or x.subjects @> array[p_subject]) and (words_asked = '' or position(words_asked in x.title) > 0)
        order by k limit n - cardinality(ordered)) y;
    ordered := ordered || coalesce(late, '{}');
  end if;

  return jsonb_build_object('new_student', is_new, 'items', coalesce((
    select jsonb_agg(to_jsonb(y) - 'tags' - 'hashtags' || jsonb_build_object(
        'youtube_channels', (select to_jsonb(c) from (select channel_title, channel_handle, channel_avatar, subscriber_count, channel_banner_url, description
                             from public.youtube_channels where channel_id = y.channel_id) c),
        'youtube_playlists', (select jsonb_build_object('title', title) from public.youtube_playlists where playlist_id = y.playlist_id)) || why.w order by o.k)
    from unnest(ordered) with ordinality o(id, k) join public.youtube_videos y on y.video_id = o.id
    left join lateral (select q.* from unnest(picks) q where q.video_id = o.id) p on true
    left join public.chapters c on c.id = p.chapter_id
    cross join lateral (select case when c.chapter_name_en = upper(c.chapter_name_en) then initcap(c.chapter_name_en) else c.chapter_name_en end as chapter) n
    cross join lateral (select case
        when p.chapter_id = any (weak) then jsonb_build_object('feed_kind', 'weak', 'feed_group', n.chapter, 'feed_reason', n.chapter || ' mein ' || weak_wrong[array_position(weak, p.chapter_id)] || ' galat hue, isliye')
        when p.asked > 0 then jsonb_build_object('feed_kind', 'search', 'feed_group', ask_text[p.asked], 'feed_reason', 'Aapne "' || ask_text[p.asked] || '" search kiya, isliye')
        when p.chapter_id = any (my_chapters) then jsonb_build_object('feed_kind', 'chapter', 'feed_group', n.chapter, 'feed_reason', 'Aap ye chapter padh rahe ho, isliye')
        when p.who = any (likes) then jsonb_build_object('feed_kind', 'teacher', 'feed_group', p.who, 'feed_reason', 'Aap ' || p.who || ' ki video dekhte ho, isliye')
        when cardinality(seen_who) > 0 and p.who is not null and p.who <> all (seen_who || ask_who) then jsonb_build_object('feed_kind', 'new', 'feed_reason', 'Inki video aapne abhi nahi dekhi')
        else jsonb_build_object('feed_kind', 'mix') end w) why), '[]'::jsonb));
end $$;

-- "pw", "physicswallah", "targat bord": the name of the coaching as it is written. Read from the names of the channels.
create or replace function public.name_brands(p_text text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare t text[] := string_to_array(btrim(p_text), ' '); b record; i integer; l integer; piece text; k integer;
begin
  for b in select distinct public.learn_norm(brand) nb, public.learn_norm(short) ns from public.channel_brands loop
    k := cardinality(string_to_array(b.nb, ' '));
    for i in 1 .. cardinality(t) loop
      for l in reverse k .. 1 loop
        continue when i + l - 1 > cardinality(t);
        piece := array_to_string(t[i : i + l - 1], ' ');
        exit when piece = b.nb;
        if piece = b.ns or (length(piece) >= 4 and (l = k or replace(b.nb, ' ', '') ^@ left(piece, 3))
            and (rtrim(replace(public.learn_loose(public.learn_sound(piece)), ' ', ''), 'h') = rtrim(replace(public.learn_loose(public.learn_sound(b.nb)), ' ', ''), 'h')
              or length(piece) >= 8 and extensions.similarity(replace(piece, ' ', ''), replace(b.nb, ' ', '')) >= 0.6)
            and (piece ~ '[ऀ-ॿ]' and length(replace(public.learn_sound(piece), ' ', '')) >= 4 or extensions.similarity(piece, b.nb) >= 0.25)
            and not exists (select 1 from public.search_words w where w.word = piece and w.uses >= 100)) then
          t := t[1 : i - 1] || b.nb || t[i + l : cardinality(t)]; exit;
        end if;
      end loop;
    end loop;
  end loop;
  return ' ' || array_to_string(t, ' ') || ' ';
end $$;

-- 5. THE OLDER SEARCH (Home and the memory use it)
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
  q := public.name_brands(q);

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

-- 6. TEACHERS
create or replace function public.learn_teachers(p_norm text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(array_agg(distinct m[1]), '{}')
  from regexp_matches(p_norm, '([^ 0-9]{3,}) (?:sir|maam|ma am|mam|madam|सर|मैम|मैडम)(?= |$)', 'g') m
  where m[1] !~ '^(class|classe|online|science|math|physic|chemistry|biology|hindi|english|sanskrit|history|geography|economic|political|polity|civic|sst|all|new|dear|hello|your|our|best|with|from|top|teacher|book|part|day|full|live)$'
$$;

-- 7. NAMES IN HINDI LETTERS
-- "विवेक" as it is written in Latin letters: "vivek". Only to compare two words that sound alike.
create or replace function public.latin_letters(p_word text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select translate(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(regexp_replace(replace(replace(replace(replace(replace(p_word, 'ee', 'i'), 'oo', 'u'), 'aa', 'a'), 'w', 'v'), 'z', 'j'), '([क-ह])(?=[क-हंँ])', '\1a', 'g'),
    'ख', 'kh'), 'घ', 'gh'), 'छ', 'chh'), 'च', 'ch'), 'झ', 'jh'), 'ठ', 'th'), 'थ', 'th'), 'ध', 'dh'), 'ढ', 'dh'), 'भ', 'bh'), 'ै', 'ai'), 'ौ', 'au'),
    'कगजटडतदनणपफबमयरलवसशषहअआाइईिीउऊुूएेओोंँ्', 'kgjtdtdnnpfbmyrlvssshaaaiiiiuuuueeoonn')
$$;

create or replace function public.search_parse(p_query text, p_typing boolean, p_exact boolean, out parts public.search_part[], out corrected text)
language plpgsql stable security definer set search_path = '' as $$
declare
  raws text[]; norms text[] := '{}'; froms integer[] := '{}'; shown text[]; q text; t text; r record; i integer; j integer; k integer; n integer; total real;
  cls text; num text; solid text[]; w text; best record; mine integer; p public.search_part; changed boolean := false; only_tags boolean; unfinished boolean; dropped integer := 0; key text; loose_key text; company text[]; skip boolean[]; chan_ids text[]; chan_names text[]; chan_firsts text[];
begin
  parts := '{}';
  raws := regexp_split_to_array(btrim(regexp_replace(lower(normalize(left(coalesce(p_query, ''), 120), NFKC)), '[^a-z0-9ऀ-ॿ''’‘]+', ' ', 'g')), ' ');
  raws := regexp_split_to_array(regexp_replace(array_to_string(raws, ' '), '(^| )(ma[''’‘ ]?am|mam|madam|मैम|मैडम)(?= |$)', '\1maam', 'g'), ' ');
  shown := raws;
  total := greatest((select reltuples from pg_catalog.pg_class where oid = 'public.video_search'::regclass), 1000) * 0.8;
  unfinished := p_typing and p_query !~ '\s$';
  for i in 1 .. cardinality(raws) loop
    foreach w in array string_to_array(public.learn_norm(raws[i]), ' ') loop
      norms := norms || w; froms := froms || i;
    end loop;
  end loop;
  n := cardinality(norms);
  if n = 0 then return; end if;
  norms := norms[1:12]; n := least(n, 12);
  skip := array_fill(false, array[n]);
  select array_agg(channel_id), array_agg(' ' || c.nm || ' '), array_agg((select string_agg(left(y.x, 1), '' order by y.o) from unnest(string_to_array(c.nm, ' ')) with ordinality y(x, o)))
    into chan_ids, chan_names, chan_firsts from (select channel_id, public.learn_norm(channel_title) nm from public.youtube_channels offset 0) c;

  -- "chapter 2", "ch2", then "class 12", "12th", "12"
  for i in 1 .. n loop
    if norms[i] in ('chapter', 'chap', 'ch', 'अध्याय', 'पाठ') and i < n and norms[i + 1] ~ '^[0-9]{1,2}$' then
      num := norms[i + 1]::integer::text; skip[i] := true; skip[i + 1] := true;
    elsif norms[i] in ('class', 'कक्सा', 'क्लास', 'kaksha') and i < n and norms[i + 1] ~ '^(9|1|10|11|12)$' then
      if norms[i + 1] <> '1' then cls := norms[i + 1]; end if;
      skip[i] := true; skip[i + 1] := true;
    end if;
  end loop;
  for i in 1 .. n loop
    if not skip[i] and cls is null and norms[i] ~ '^(9|10|11|12)$' and (i = n or norms[i + 1] !~ '^(mark|number|day|अंक|question|most|top)') then cls := norms[i]; skip[i] := true; end if;
  end loop;
  for i in 2 .. n loop
    if norms[i - 1] ~ '^[0-9]+$' and norms[i] in ('t', 'th', 'st', 'nd', 'rd', 'वि', 'विं', 'वां') then skip[i] := true; end if;
    if cls is not null and norms[i] = 'class' and skip[i - 1] then skip[i] := true; end if; -- "12th class"
  end loop;

  -- SPELLING. The words that are surely right give the company in which the others are checked.
  solid := array(select x from (select u.x, s.uses from unnest(norms) with ordinality u(x, o) join public.search_words s on s.word = u.x
    where not skip[u.o] and s.uses >= 20 and length(u.x) >= 2 and (u.o < n or not unfinished) order by s.uses limit 3) z);
  if not p_exact then
    for i in 1 .. n loop
      w := norms[i];
      continue when skip[i] or w ~ '[0-9]' or length(w) < 3 or w in ('sir', 'mam', 'maam', 'madam');
      key := public.learn_sound(w); loose_key := public.learn_loose(key);
      company := array_remove(solid, w);
      select uses into mine from public.search_words where word = w;
      mine := coalesce(mine, 0); only_tags := false;
      continue when mine >= 1000;
      -- With company only videos that hold both count
      if cardinality(company) > 0 and mine > 0 then
        mine := public.search_together(company || w);
        -- a teacher or topic that stands only in the tags is a right word too
        if mine = 0 then select count(*) into mine from public.video_facts f join public.video_search s on s.video_id = f.video_id where f.tagged operator(pg_catalog.&&) (company || w) and (s.words || f.tagged) @> (company || w); only_tags := mine > 0; end if;
      end if;
      if unfinished and i = n and mine < 3 then
        select coalesce(max(case when cardinality(company) > 0 then public.search_together(company || s.word) else s.uses end), 0) + mine into mine
          from (select word, uses from public.search_words where word ^@ w and word !~ ':' order by uses desc limit 8) s;
      end if;
      continue when mine >= 400;
      -- "cheme": all that begins so is "chemestry", itself a rare misspelling
      if unfinished and i = n and mine between 1 and 19 and length(w) >= 4 and not exists (select 1 from public.search_words where word = w) then
        w := coalesce((select word from public.search_words where word ^@ w and word !~ ':' order by uses desc limit 1), w);
        key := public.learn_sound(w); loose_key := public.learn_loose(key);
      end if;
      <<look>> loop
      select c.word, c.uses, c.alike into best from (
        select x.word, x.alike, case when cardinality(company) > 0 then public.search_together(company || x.word) else x.uses end as uses from (
          select s.word, s.uses, public.search_alike(s.word, w) + case when s.sound = key and (length(key) >= 3 or (length(w) >= 5 and cardinality(company) > 0)) then 0.35 when s.loose = loose_key and length(loose_key) >= 3 then 0.4 else 0 end as alike
            from public.search_words s where s.word !~ ':' and s.word <> w and s.uses >= 5 and (left(s.word, 1) ~ '[a-z]') = (left(w, 1) ~ '[a-z]')
              and (s.sound = key or s.loose = loose_key or s.word operator(extensions.%) w)
          order by 3 desc, 2 desc limit 20) x where x.alike >= 0.45) c
        where c.uses >= 2 order by c.alike + least(ln(c.uses), 7) * 0.09 desc, c.uses desc limit 1;
      exit look when best.word is not null or mine > 0 or cardinality(company) = 0;
      company := '{}'; -- no video has it together with the other words: look at the word alone
      end loop;
      -- A word that finds videos stays, unless it is only a rare misspelling of a very common one.
      if best.word is not null and (mine = 0 or (best.uses >= case when only_tags then 5 else 50 end * mine and best.alike >= 0.6)) then
        -- the same word stands in the titles in the other script: it is no mistake
        continue when mine = 0 and length(key) >= 2 and exists (select 1 from public.search_words s where s.sound = key and s.uses >= 3 and (s.word ~ '[ऀ-ॿ]') <> (w ~ '[ऀ-ॿ]')
            and (s.word !~ ':' and length(key) >= 3 or s.word ^@ 'sir:' and i < n and norms[i + 1] in ('sir', 'सर', 'maam'))
            and extensions.similarity(public.latin_letters(regexp_replace(s.word, '^sir:', '')), public.latin_letters(w)) >= 0.4)
          and public.learn_sound(best.word) <> key;
        norms[i] := best.word; changed := true;
        shown[froms[i]] := coalesce((select s.shown from public.search_phrases s where s.phrase = best.word), best.word);
        solid := solid || best.word;
      end if;
    end loop;
    -- "physics wala" is Physics Wallah: the second word sounds like the one in the name of a channel
    for i in 1 .. n - 1 loop
      continue when skip[i] or skip[i + 1] or length(norms[i]) < 3 or length(norms[i + 1]) < 3;
      select y.x[z.g + 1] into t from (select string_to_array(btrim(c), ' ') x from unnest(chan_names) c) y cross join lateral generate_series(1, cardinality(y.x) - 1) z(g)
        where y.x[z.g] = norms[i] and y.x[z.g + 1] <> norms[i + 1] and left(y.x[z.g + 1], 1) = left(norms[i + 1], 1) and rtrim(public.learn_sound(y.x[z.g + 1]), 'h') = rtrim(public.learn_sound(norms[i + 1]), 'h') limit 1;
      if t is not null then norms[i + 1] := t; shown[froms[i + 1]] := t; changed := true; end if;
    end loop;
    t := null;
    -- What students themselves wrote next, when at least 3 of them did
    if not changed and not unfinished and not exists (select 1 from public.search_words where word = any (norms) and uses >= 5) then
      select h2.query into t from public.search_history h1 join public.search_history h2 on h2.user_id = h1.user_id and h2.created_at > h1.created_at
          and h2.created_at < h1.created_at + interval '3 minutes' and h2.clicked_video_id is not null
        where public.learn_norm(h1.query) = public.learn_norm(p_query) and public.learn_norm(h2.query) <> public.learn_norm(p_query) and extensions.similarity(h1.query, h2.query) >= 0.35
        group by public.learn_norm(h2.query), h2.query having count(distinct h1.user_id) >= 3 order by count(distinct h1.user_id) desc limit 1;
      if t is not null then
        select x.parts into parts from public.search_parse(t, false, true) x;
        corrected := t;
        return;
      end if;
    end if;
    if changed then corrected := array_to_string(shown, ' '); end if;
  end if;

  if cls is not null then
    parts := parts || row(cls, 'class', 1.0, null, null, null, null, null, null, cls)::public.search_part;
  end if;
  if num is not null then
    parts := parts || row(num, 'number', 2.2, array['ch:' || num], null, null, null, null, null, num)::public.search_part;
  end if;

  for i in 1 .. n loop
    continue when skip[i];
    w := norms[i]; key := public.learn_sound(w);
    p := row(w, 'word', 0, array[w], '{}', null, null, null, null, null)::public.search_part;
    if w ~ '^[0-9]+$' then
      p.weight := 1.2;
      p.near := '{}';
    else
      -- the same word in Hindi letters or spelled a little differently
      if w in ('sir', 'सर') then p.near := array_remove(array['sir', 'सर'], w); -- one word in two scripts
      elsif length(key) = 3 and not exists (select 1 from public.search_words s where s.word = w and s.uses >= 3) then
        -- no title has written it so: the word of the other script that sounds and reads the same
        p.near := array(select x.word from (select s.word, extensions.similarity(public.latin_letters(s.word), public.latin_letters(w)) alike from public.search_words s
          where s.sound = key and s.word !~ ':' and (s.word ~ '[ऀ-ॿ]') <> (w ~ '[ऀ-ॿ]') and s.uses >= 3) x where x.alike >= 0.4 order by x.alike desc limit 2);
      elsif length(key) >= 4 then
        p.near := array(select s.word from public.search_words s where s.sound = key and s.word <> w and s.word !~ ':'
          and ((s.word ~ '[ऀ-ॿ]') <> (w ~ '[ऀ-ॿ]') or extensions.similarity(s.word, w) >= 0.3)
          -- "matrices" is a chapter: "matric" (more common) and "मात्रक" (in the name of another chapter) are other words that sound alike
          and not (exists (select 1 from public.chapter_names c where c.norm = w)
            and not exists (select 1 from public.chapter_names c join public.chapter_names d on d.chapter_id = c.chapter_id where c.norm = w and ' ' || d.norm || ' ' like '% ' || s.word || ' %')
            and ((s.uses > (select coalesce(sum(m.uses), 0) from public.search_words m where m.word = w) and not (s.word ~ '[ऀ-ॿ]' and w ~ '[ऀ-ॿ]'))
              or (s.word !~ '[ऀ-ॿ]' and w !~ '[ऀ-ॿ]' and extensions.similarity(s.word, w) < 0.5)
              or exists (select 1 from public.chapter_names c where ' ' || c.norm || ' ' like '% ' || s.word || ' %'))) order by s.uses desc limit 12);
      end if;
      -- "विवेक सर" is "Vivek Sir": before "sir" a word is a name, so it is looked for among the names of teachers in the other script
      if i < n and norms[i + 1] in ('sir', 'सर', 'maam') then
        p.near := p.near || array(select x.word from (select substr(s.word, 5) word, extensions.similarity(public.latin_letters(substr(s.word, 5)), public.latin_letters(w)) alike from public.search_words s
          where s.word ^@ 'sir:' and s.sound = key and s.uses >= 2 and (s.word ~ '[ऀ-ॿ]') <> (w ~ '[ऀ-ॿ]')) x where x.alike >= 0.4 and x.word <> all (p.near) order by x.alike desc limit 2);
      end if;
      -- a batch under all its spellings
      p.near := p.near || array(select distinct s.x from public.known_batches b, unnest(b.spellings) s(x) where b.spellings @> array[w] and s.x <> w and s.x <> all (p.near));
      -- "sent up" is also written "sentup"
      if i < n and not skip[i + 1] and exists (select 1 from public.search_words where word = w || norms[i + 1] and uses >= 3) then
        p.near := p.near || (w || norms[i + 1]) || array(select word from public.search_words where sound = public.learn_sound(w || norms[i + 1]) and length(sound) >= 4 limit 6);
      elsif i > 1 and not skip[i - 1] and exists (select 1 from public.search_words where word = norms[i - 1] || w and uses >= 3) then
        p.near := p.near || (norms[i - 1] || w) || array(select word from public.search_words where sound = public.learn_sound(norms[i - 1] || w) and length(sound) >= 4 limit 6);
      elsif length(w) >= 5 then
        select s.phrase into t from unnest(p.exact || p.near) y cross join lateral generate_series(2, length(y) - 2) c join public.search_phrases s on s.phrase = left(y, c) || ' ' || substr(y, c + 1) where s.uses >= 5 order by s.uses desc limit 1;
        if t is not null then p.value := t; end if;
      end if;
      if w = 'maam' then p.near := '{mam,madam,मैम,मैडम}'; p.value := 'ma am'; end if;
      if w = 'one' then p.near := p.near || '1'::text; end if; -- "1 shot"
      p.subjects := nullif(public.learn_subjects(w), '{}');
      -- a channel is named by a word of its name, or by its first letters: PW = Physics Wallah
      p.channels := array(select chan_ids[c] from generate_series(1, cardinality(chan_ids)) c where chan_names[c] like '% ' || w || ' %'
          or (length(w) between 2 and 4 and w ~ '^[a-z]+$' and chan_firsts[c] ^@ w and exists (select 1 from unnest(chan_names) d where d like '% ' || w || ' %')));
      if unfinished and i = n and not (i > 1 and w in ('sir', 'सर', 'maam', 'मैम')) or (not exists (select 1 from public.search_words s where s.word = any (p.exact || p.near) and s.uses >= 3)) then p.starts := w; end if;
      select coalesce(sum(uses), 0) into k from public.search_words where word = any (p.exact || p.near);
      if p.starts is not null then
        select greatest(k, coalesce(sum(s.uses), 0)) into k from (select uses from public.search_words where word ^@ w and word !~ ':' order by uses desc limit 200) s;
      end if;
      if k = 0 and p.value is null then dropped := i; continue; end if; -- nothing has this word: the others decide
      continue when dropped > 0 and dropped = i - 1 and w in ('sir', 'सर', 'maam'); -- a teacher who has no video here: not every "sir" there is
      if p.value is not null then k := greatest(k, (select uses from public.search_phrases where phrase = p.value)); end if;
      p.weight := least(greatest(ln(1 + total / greatest(k, 1)), 0.15), 6.5);
      if p.weight < 1.2 or p.subjects is not null then p.channels := null; end if; -- "class" and "physics" are in names of channels, but do not mean them
    end if;
    parts := parts || p;
  end loop;

  -- "physics wallah" typed in full: the channels that are called so by their first letters
  for i in 1 .. cardinality(parts) - 1 loop
    if parts[i].kind = 'word' and parts[i + 1].kind = 'word' and cardinality(parts[i + 1].channels) > 0 and parts[i + 1].typed not in ('medium', 'madhyam', 'मिडियम', 'माध्यम') then
      t := left(parts[i].typed, 1) || left(parts[i + 1].typed, 1);
      if exists (select 1 from unnest(chan_names) c where c like '% ' || parts[i].typed || ' ' || parts[i + 1].typed || ' %') then
        company := array(select chan_ids[c] from generate_series(1, cardinality(chan_ids)) c where chan_names[c] like '% ' || t || ' %' or chan_names[c] like '% ' || parts[i].typed || ' ' || parts[i + 1].typed || ' %');
        parts[i].channels := company; parts[i + 1].channels := company; parts[i].subjects := null;
        parts[i].weight := parts[i + 1].weight;
      end if;
    end if;
  end loop;

  -- "social science", "political science": two words, one subject
  for i in 1 .. cardinality(parts) - 1 loop
    if parts[i].kind = 'word' and parts[i + 1].kind = 'word' then
      company := array(select x.subject from (select distinct subject from public.chapters) x where public.learn_norm(x.subject) = parts[i].typed || ' ' || parts[i + 1].typed)
        || array(select x from unnest(public.learn_subjects(parts[i].typed || ' ' || parts[i + 1].typed)) x where x <> all (public.learn_subjects(parts[i].typed) || public.learn_subjects(parts[i + 1].typed)));
      if cardinality(company) > 0 and not company <@ (coalesce(parts[i].subjects, '{}') || coalesce(parts[i + 1].subjects, '{}')) then parts[i].subjects := company; parts[i + 1].subjects := company; end if;
    end if;
  end loop;

  -- A chapter under all its names: सारणिक = Determinants. The longest name that was typed.
  with a as materialized (select o, l, name, public.learn_sound(name) sound from (
      select o, l, (select string_agg(norms[x], ' ' order by x) from generate_series(o, o + l - 1) x) name from generate_series(1, n) o, generate_series(1, 6) l where o + l - 1 <= n) b where length(name) >= 4)
  select a.o, a.o + a.l - 1 as z, array_agg(distinct c.chapter_id) ids into r from a
    join public.chapter_names c on (c.norm = a.name or (length(a.sound) >= 5 and c.sound = a.sound)) and (cls is null or c.class_level = cls)
    group by a.o, a.l order by a.l desc, a.o limit 1;
  if r.ids is not null and cardinality(r.ids) <= 12 then
    for i in 1 .. cardinality(parts) loop
      for j in r.o .. r.z loop
        if parts[i].kind = 'word' and parts[i].typed = norms[j] then
          parts[i].chapters := r.ids;
          if r.o = r.z then -- a name of one word: the other one-word names mean the same
            parts[i].near := parts[i].near || array(select distinct norm from public.chapter_names where chapter_id = any (r.ids) and main and norm !~ ' ' and norm <> parts[i].typed and (norm ~ '[ऀ-ॿ]') <> (parts[i].typed ~ '[ऀ-ॿ]'));
          end if;
        end if;
      end loop;
    end loop;
  end if;

  -- "hindi" and "english" are a subject and also a language. With "medium" behind it, another subject or a chapter of another subject it is the language.
  for i in 1 .. cardinality(parts) loop
    continue when cardinality(parts[i].subjects) is distinct from 1 or parts[i].subjects[1] not in ('hindi', 'english');
    if exists (select 1 from unnest(parts) z where cardinality(z.subjects) > 0 and not z.subjects && parts[i].subjects)
      or exists (select 1 from unnest(norms) with ordinality u(x, o) where u.x = parts[i].typed and norms[u.o + 1] in ('medium', 'madhyam', 'मिडियम', 'माध्यम'))
      or exists (select 1 from unnest(parts) z, unnest(z.chapters) h having count(*) > 0 and not bool_or((select c.subject from public.chapters c where c.id = h) = parts[i].subjects[1])) then
      parts[i].kind := 'language'; parts[i].value := parts[i].subjects[1]; parts[i].subjects := null; parts[i].starts := null;
    end if;
  end loop;
end $$;

-- 8. SUGGESTIONS WHILE TYPING, faster for one to three letters
create or replace function public.search_ideas(p_typed text, p_parts public.search_part[], p_ids text[], p_unfinished boolean) returns text[]
language plpgsql stable security definer set search_path = '' as $$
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
      select 'teacher' kind, 'by ' || initcap(substr(w, 5)) || case when bool_or(v.title ~ (substr(w, 5) || ' (maam|ma am|mam|madam|मैम|मैडम)( |$)')) then ' Ma''am' else ' Sir' end as shown, count(*)::integer c, substr(w, 5) as phrase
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
end $$;

create or replace function public.search_suggest(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = force_custom_plan set work_mem = '16MB' set enable_seqscan = on as $$
declare
  parsed record; r public.search_part; conditions text[] := '{}'; words text[]; x text; ids text[]; one_subject text[];
begin
  select a.parts, a.corrected into parsed from public.search_parse(p_query, true, false) a;
  if coalesce(cardinality(parsed.parts), 0) = 0 then
    -- "class", "class 1": the classes there are, the one with most videos first
    return jsonb_build_object('suggestions', case when btrim(p_query) ~* '^(class|kaksha|कक्षा)( *1)?$' then (select jsonb_agg(regexp_replace(lower(btrim(p_query)), ' *1$', '') || ' ' || c order by k desc)
      from (select class_level c, count(*) k from public.video_search where class_level is not null group by 1) x where p_query !~ '1$' or c like '1%') else '[]'::jsonb end);
  end if;

  select case when count(distinct p.subjects) = 1 then min(p.subjects) end into one_subject from unnest(parsed.parts) p where cardinality(p.subjects) > 0;
  foreach r in array parsed.parts loop
    if r.kind = 'class' then
      x := format('(s.class_level = %1$L or (s.class_level is null and s.title like any (%2$L::text[])))', r.value, array['%' || r.value || ' th%', '%class ' || r.value || '%']);
    elsif r.kind = 'language' then x := format('(s.medium = %L or s.words && %L::text[])', r.value, r.exact);
    elsif r.kind = 'number' then x := format('s.words && %L::text[]', r.exact);
    else
      words := r.exact || coalesce(r.near, '{}');
      if r.starts is not null then
        -- The words most titles use are enough to see how it goes on; reading every title for one letter is slow
        words := words || array(select word from public.search_words where word ^@ r.starts and word !~ ':' order by uses desc limit 30);
      end if;
      x := '(' || concat_ws(' or ', format('s.words && %L::text[]', words), case when cardinality(r.channels) > 0 then format('s.channel_id = any (%L::text[])', r.channels) end,
        case when r.value is not null then format('s.words @> %L::text[]', string_to_array(r.value, ' ')) end, case when cardinality(r.subjects) > 0 then format('s.subjects && %L::text[]', r.subjects) end) || ')';
      if one_subject is not null and cardinality(r.subjects) > 0 then x := x || format(' and (s.subjects && %L::text[] or cardinality(s.subjects) = 0)', r.subjects); end if;
    end if;
    conditions := conditions || x;
  end loop;
  perform set_config('enable_seqscan', 'off', true);
  execute 'select array(select z.video_id from (select s.video_id, row_number() over (partition by s.channel_id order by hashtext(s.video_id)) k from public.video_search s where s.playable and not s.is_short and '
    || array_to_string(conditions, ' and ') || ') z order by z.k, hashtext(z.video_id) limit 80)' into ids; -- every channel in turn: a large channel does not fill the list
  -- No video has all words: those that have the most
  if cardinality(ids) = 0 then
    ids := array(select m.video_id from public.search_match(parsed.parts) m order by m.fit desc, m.published_at desc limit 80);
  end if;
  return jsonb_build_object('corrected', parsed.corrected, 'suggestions', to_jsonb(public.search_ideas(coalesce(parsed.corrected, p_query), parsed.parts, ids, p_query !~ '\s$')));
end $$;

revoke all on function public.name_brands(text), public.latin_letters(text) from public, anon, authenticated;
select public.learn_channel_brands();

-- A search for chemistry asks for the subject too; without this every video was read for it
create index idx_video_search_subjects on public.video_search using gin (subjects) with (fastupdate = off);
