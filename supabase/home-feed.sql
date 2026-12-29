-- HOME FOR EACH STUDENT. Run after teacher-and-suggestions.sql.
-- Adds only; no old row, column, policy or trigger is changed. clear_my_history gets a new body (it also forgets the shown videos).
-- Views, likes and subscribers are never read. home-feed-undo.sql takes everything back.

-- 1. WHAT WAS SHOWN --------------------------------------------------------------
create table public.feed_shown (
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  shown_at timestamptz not null default now(),
  primary key (user_id, video_id)
);
create index idx_feed_shown_at on public.feed_shown (shown_at);
alter table public.feed_shown enable row level security;
revoke all on public.feed_shown from anon, authenticated; -- only through the functions below

-- The app sends the cards that were really on the screen, 20 at a time.
create function public.mark_feed_shown(p_ids text[]) returns void
language sql security definer set search_path = '' as $$
  insert into public.feed_shown (user_id, video_id)
    select (select auth.uid()), v.video_id from public.youtube_videos v where v.video_id = any (p_ids[1:50]) and (select auth.uid()) is not null
  on conflict (user_id, video_id) do update set shown_at = now()
$$;

-- 3 days in full, after 14 days half.
create function public.feed_fade(p_at timestamptz) returns double precision
language sql stable parallel safe set search_path = '' as $$
  select power(0.5, greatest(0, extract(epoch from now() - p_at) / 86400 - 3) / 11)
$$;

-- 2. DRAWING VIDEOS BY LUCK ----------------------------------------------------------
-- Every video has a fixed random number, hashtext(video_id). Reading a few from a random place on is fast; the whole list is never read.
create index idx_feed_subject on public.video_search (channel_id, coalesce(class_level, '-'), coalesce(subjects[1], ''), hashtext(video_id)) where playable and not is_short;
create index idx_feed_class on public.video_search (channel_id, coalesce(class_level, '-'), hashtext(video_id)) where playable and not is_short;
create index idx_feed_chapter on public.video_search (chapter_id, channel_id, hashtext(video_id)) where playable and not is_short;

-- p_each videos of every channel in every class, or every class and subject, or every chapter. Never those in p_away.
create function public.feed_draw(p_channels text[], p_classes text[], p_subjects text[], p_chapters smallint[], p_each integer, p_away text[],
  p_tab text default null, p_match text default '') returns setof text
language plpgsql volatile set search_path = '' as $$
declare start integer := floor(random() * 4294967296 - 2147483648)::integer; part text;
begin
  part := '(select s.video_id from public.video_search s where s.playable and not s.is_short and s.channel_id = c.id'
    || case when p_chapters is not null then ' and s.chapter_id = g.id' else ' and coalesce(s.class_level, ''-'') = l.id' end
    || case when p_subjects is not null then ' and coalesce(s.subjects[1], '''') = b.id' else '' end
    || ' and s.video_id <> all ($6)' || case when p_tab is not null then ' and s.subjects @> array[$7]' else '' end
    || case when p_match <> '' then ' and position($8 in s.title) > 0' else '' end;
  return query execute 'select z.video_id from unnest($1) c(id)'
    || case when p_chapters is not null then ', unnest($4) g(id)' else ', unnest($2) l(id)' end || case when p_subjects is not null then ', unnest($3) b(id)' else '' end
    || ', lateral (select x.video_id from (' || part || ' and hashtext(s.video_id) >= $9 order by hashtext(s.video_id) limit $5) union all '
    || part || ' and hashtext(s.video_id) < $9 order by hashtext(s.video_id) limit $5)) x limit $5) z'
    using p_channels, p_classes, p_subjects, p_chapters, p_each, p_away, p_tab, p_match, start;
end $$;

-- 3. THE FEED ------------------------------------------------------------------------
create type public.feed_video as (
  video_id text, channel_id text, who text, class_level text, subject text, chapter_id smallint,
  fit smallint,       -- 3 chapter of now or weak chapter, 2 class and subject, 1 class, 0 other
  asked smallint,     -- 1 fits the last search, 2 the one before, 0 none
  watched boolean,    -- of a channel the student watches
  luck double precision);

-- p_skip: videos already loaded in the app, the newest last. p_subject and p_match: the tabs of Home.
create function public.get_home_feed(p_limit integer default 20, p_skip text[] default '{}', p_subject text default null, p_match text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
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

  -- How many places each gets: 1, 2 = searches, 3, 4 = coachings watched, 9 = Raj Shamani for a new student, 0 = the others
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
          when 9 then p.who = 'Raj Shamani' else p.who <> all (likes || ask_who) and (is_new is false or p.who <> 'Raj Shamani')
            and cardinality(array_positions(used_channels, p.channel_id)) < 2 and cardinality(array_positions(used_who, p.who)) < case when p.who = 'Raj Shamani' then 1 else 5 end end
      order by case when is_new then cardinality(array_positions(used_classes, coalesce(p.class_level, '-'))) + case when p.class_level is null then 4 else 0 end end,
        case when is_new then cardinality(array_positions(used_subjects, p.subject)) end,
        case when is_new or kind in (1, 2) then 0 else abs(p.fit - want) end,
        case when want = 3 and p.fit = 3 and cardinality(weak) > 0 then (p.chapter_id = any (weak)) is not distinct from exact end desc nulls last,
        case when kind in (3, 4) and exact then p.watched end desc nulls last,
        cardinality(array_positions(used_channels, p.channel_id)) / 2, p.luck limit 1;
    -- Not enough of that kind: any other channel, still with its limits
    if v.video_id is null then
      select p.* into v from unnest(pool) p where p.video_id <> all (used)
          and cardinality(array_positions(used_channels, p.channel_id)) < 2 and cardinality(array_positions(used_who, p.who)) < case when p.who = 'Raj Shamani' then 1 else 5 end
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

-- "Aap kis class mein ho?", asked once from a new student: two signs, so a strong guess and never a lock.
create function public.set_my_class(p_class text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_class is null or p_class not in ('9', '10', '11', '12')
    or exists (select 1 from public.student_classes(auth.uid())) then return; end if;
  for i in 1..2 loop perform public.learn_signal(auth.uid(), p_class, null, null, 2, true); end loop;
end $$;

-- 4. "HISTORY SAAF KARO" (new body: also the shown videos, so Home is that of a new student) -----
create or replace function public.clear_my_history()
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then return; end if;
  delete from public.search_history where user_id = v_user;
  delete from public.watch_history where user_id = v_user;
  delete from public.feed_shown where user_id = v_user;
  delete from public.user_learning where user_id = v_user and last_test_at is null;
  update public.user_learning set interest = 0, signals = 0, interest_at = now() where user_id = v_user;
  -- Marks stay in test_answers, but only newer answers count as weak chapters from now on.
  insert into public.student_memory (user_id, cleared_at) values (v_user, now())
    on conflict (user_id) do update set hindi = 0, english = 0, cleared_at = now();
end $$;

revoke execute on function public.mark_feed_shown(text[]), public.get_home_feed(integer, text[], text, text), public.set_my_class(text), public.feed_fade(timestamptz), public.feed_draw(text[], text[], text[], smallint[], integer, text[], text, text) from public, anon, authenticated;
grant execute on function public.mark_feed_shown(text[]), public.get_home_feed(integer, text[], text, text), public.set_my_class(text) to authenticated;
