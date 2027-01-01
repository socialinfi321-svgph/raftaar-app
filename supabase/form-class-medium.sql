-- FORM CLASS AND MEDIUM: what the student chose in the form (profiles.class_level, profiles.exam_language) leads Home and search.
-- Students who never filled the form (class_level is empty) keep the Home they have: not one line of theirs is changed.
-- Nothing is deleted, no row is rewritten. One new column, three new functions, one new type, seven functions get a new body.
-- Undo: form-class-medium-undo.sql

begin;

-- When class or medium was last chosen anew. What was watched and searched before that does not pull the new Home back.
alter table public.profiles add column if not exists study_set_at timestamptz;

-- No row = the student has not filled the form
create or replace function public.student_form(p_user uuid)
 returns table(class_level text, medium text, since timestamptz)
 language sql stable security definer set search_path to ''
as $function$
  select p.class_level, lower(p.exam_language), coalesce(p.study_set_at, '-infinity') from public.profiles p
  where p.id = p_user and p.class_level in ('9', '10', '11', '12') and p.exam_language in ('Hindi', 'English')
$function$;

-- Some videos of each channel by luck, like feed_draw, and only of these mediums ('-' = not known)
create or replace function public.form_draw(p_channels text[], p_classes text[], p_mediums text[], p_subjects text[], p_chapters smallint[], p_each integer, p_away text[], p_tab text default null)
 returns setof text language plpgsql set search_path to ''
as $function$
declare start integer := floor(random() * 4294967296 - 2147483648)::integer; part text;
begin
  part := '(select s.video_id from public.video_search s where s.playable and not s.is_short and s.channel_id = c.id'
    || case when p_chapters is not null then ' and s.chapter_id = g.id' else ' and coalesce(s.class_level, ''-'') = l.id' end
    || case when p_subjects is not null then ' and coalesce(s.subjects[1], '''') = b.id' else '' end
    || ' and coalesce(s.medium, ''-'') = any ($8) and s.video_id <> all ($6)' || case when p_tab is not null then ' and s.subjects @> array[$7]' else '' end;
  return query execute 'select z.video_id from unnest($1) c(id)'
    || case when p_chapters is not null then ', unnest($4) g(id)' else ', unnest($2) l(id)' end || case when p_subjects is not null then ', unnest($3) b(id)' else '' end
    || ', lateral (select x.video_id from (' || part || ' and hashtext(s.video_id) >= $9 order by hashtext(s.video_id) limit $5) union all '
    || part || ' and hashtext(s.video_id) < $9 order by hashtext(s.video_id) limit $5)) x limit $5) z'
    using p_channels, p_classes, p_subjects, p_chapters, p_each, p_away, p_tab, p_mediums, start;
end $function$;

-- tier: 0 = class and medium of the form, 1 = class right, medium not known, 2 = medium right, class not known, 3 = neither known, 5 = the other kind the student watches, 9 = only because it was searched for
create type public.form_video as (video_id text, channel_id text, who text, class_level text, medium text, subject text, chapter_id smallint, tier smallint, fit smallint, asked smallint, watched boolean, luck double precision);

-- Home of a student with a form
create or replace function public.form_feed(me uuid, p_limit integer, p_skip text[], p_subject text, p_match text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  n integer := least(greatest(coalesce(p_limit, 20), 1), 40); skip text[] := coalesce(p_skip, '{}'); words_asked text := public.learn_norm(p_match);
  cls text; med text; since timestamptz; other_who text[] := array(select distinct b.brand from public.channel_brands b where b.off_topic);
  s record; m public.search_meaning; asks public.search_meaning[] := '{}'; ask_text text[] := '{}'; ask_at timestamptz[] := '{}'; ask_share double precision[] := '{0,0}'; ask_class text[] := '{}'; ask_med text[] := '{}'; ask_who text[];
  c_asked text; m_asked text; only_words boolean[] := '{}'; off_ask boolean[] := '{}'; sign_class text[] := '{}'; sign_med text[] := '{}'; sign_at timestamptz[] := '{}';
  off_class text; off_med text; off_share double precision := 0; off_used double precision := 0; own double precision;
  likes text[]; like_share double precision[]; seen_channels text[]; seen_who text[]; my_subjects text[]; my_chapters smallint[]; weak smallint[] := '{}'; weak_wrong integer[] := '{}';
  ids text[]; more_ids text[]; gone text[]; shown text[]; away text[]; every_channel text[]; liked_channels text[]; pool public.form_video[]; v public.form_video; picks public.form_video[] := '{}'; left_over public.form_video[];
  used text[] := '{}'; used_channels text[] := '{}'; used_who text[] := '{}'; used_subjects text[] := '{}'; plan integer[] := '{}'; counts integer[]; spread double precision[]; i integer; kind integer; want integer; exact boolean;
  last_channel text; ordered text[] := '{}'; late text[];
begin
  select f.class_level, f.medium, f.since into cls, med, since from public.student_form(me) f;
  skip := skip[greatest(cardinality(skip) - 799, 1):];

  -- The last two different things searched for, each with the class and medium it names. What it does not name comes from the form.
  for s in select q, at from (select lower(btrim(query)) q, max(created_at) at from public.search_history
             where user_id = me and created_at > now() - interval '45 days' group by 1) x order by at desc limit 6 loop
    m := public.read_search(s.q);
    m_asked := coalesce(public.said_medium(s.q), case when s.q ~ '\m(in\s+hindi|hindi\s+(me|mein|mai))\M|(हिंदी|हिन्दी)\s+में' then 'hindi' when s.q ~ '\m(in\s+english|english\s+(me|mein|mai))\M|(इंग्लिश|अंग्रेजी)\s+में' then 'english' end);
    c_asked := coalesce(m.class_level, case when m.chapters is not null then (select case when bool_or(c.class_level = cls) then cls else min(c.class_level) end from public.chapters c where c.id = any (m.chapters)) end);
    -- Another class or medium was asked for: a sign, as long as the form was not filled anew after it
    continue when s.at <= since and (c_asked <> cls or m_asked <> med);
    if c_asked is not null or m_asked is not null then
      sign_class := sign_class || coalesce(c_asked, cls); sign_med := sign_med || coalesce(m_asked, med); sign_at := sign_at || s.at;
    end if;
    continue when cardinality(asks) = 2 or (m.channels is null and m.teacher is null and m.chapters is null and cardinality(m.subjects) = 0 and m.words <@ '{bihar,board,bseb,video,class,study,medium}');
    continue when cardinality(asks) = 1 and (asks[1]).channels is not distinct from m.channels and (asks[1]).chapters is not distinct from m.chapters
      and (asks[1]).teacher is not distinct from m.teacher and (asks[1]).subjects is not distinct from m.subjects;
    asks := asks || m; ask_text := ask_text || s.q; ask_at := ask_at || s.at; i := cardinality(asks);
    ask_class := ask_class || coalesce(c_asked, cls); ask_med := ask_med || coalesce(m_asked, med);
    off_ask := off_ask || (ask_class[i] <> cls or ask_med[i] <> med);
    only_words := only_words || (m.channels is null and m.teacher is null and m.chapters is null and cardinality(m.subjects) = 0);
    ask_share[i] := case when i = 1 and not off_ask[i] then 0.45 else 0.15 end * public.feed_fade(s.at);
  end loop;
  select coalesce(array_agg(distinct public.coaching(c.channel_title)), '{}') into ask_who from public.youtube_channels c where c.channel_id = any (asks[1].channels) or c.channel_id = any (asks[2].channels);

  -- Another class or medium, watched or searched at least twice: it gets places little by little, never more than half. The form stays the rest.
  with signs as (
    select coalesce(x.class_level, cls) sc, coalesce(x.medium, med) sm, public.feed_fade(w.last_watched_at) sp from public.watch_history w join public.video_search x on x.video_id = w.video_id
      where w.user_id = me and w.seconds_watched >= 60 and w.last_watched_at > greatest(since, now() - interval '60 days') and not x.is_short
    union all select z.c1, z.m1, public.feed_fade(z.t1) from unnest(sign_class, sign_med, sign_at) z(c1, m1, t1) where z.t1 > since),
  kinds as (select sc, sm, sum(sp) points, count(*) times from signs group by 1, 2)
  select k.sc, k.sm, k.points, coalesce((select o.points from kinds o where o.sc = cls and o.sm = med), 0) into off_class, off_med, off_share, own
    from kinds k where (k.sc <> cls or k.sm <> med) and k.times >= 2 order by k.points desc, 1, 2 limit 1;
  off_share := coalesce(least(0.5, off_share / (off_share + own + 20)), 0);
  -- Searches outside the form take their places out of the same share, and all together not more than half either
  for i in 1..cardinality(asks) loop
    continue when not off_ask[i];
    ask_share[i] := least(ask_share[i] + off_share / 3, 0.5 - off_used); off_used := off_used + ask_share[i];
  end loop;
  off_share := greatest(off_share - off_used, 0);

  -- Coachings watched: 2 videos of a minute or more 40%, 4 or more 60%
  select array_agg(who order by share desc, at desc), array_agg(share order by share desc, at desc) into likes, like_share from (
    select who, case when count(*) >= 4 then 0.6 when count(*) >= 2 then 0.4 else 0 end * avg(public.feed_fade(at)) filter (where k <= 4) as share, max(at) as at from (
      select public.coaching(c.channel_title) who, w.last_watched_at at, row_number() over (partition by public.coaching(c.channel_title) order by w.last_watched_at desc) k
      from public.watch_history w join public.youtube_channels c on c.channel_id = w.channel_id
      where w.user_id = me and w.seconds_watched >= 60 and w.last_watched_at > now() - interval '60 days') x group by who) y where share >= 0.05 and who <> all (ask_who);
  select coalesce(array_agg(distinct w.channel_id), '{}'), coalesce(array_agg(distinct public.coaching(c.channel_title)), '{}') into seen_channels, seen_who
    from public.watch_history w join public.youtube_channels c on c.channel_id = w.channel_id where w.user_id = me and w.seconds_watched >= 60;
  likes := coalesce(likes, '{}'); like_share := coalesce(like_share, '{}');

  -- Subjects and chapters, of this class only
  select coalesce(array_agg(subject), '{}') into my_subjects from (
    select subject from public.user_learning where user_id = me and subject <> '' and chapter_name_en = '' and interest > 0 and class_level in (cls, '')
    group by subject order by sum(interest * public.feed_fade(interest_at)) desc limit 3) x;
  if my_subjects && '{physics,chemistry,biology}' and cls in ('9', '10') then my_subjects := my_subjects || 'science'::text; end if;
  if my_subjects && '{history,geography,political science,economics}' then my_subjects := my_subjects || 'social science'::text; end if;
  select coalesce(array_agg(id), '{}') into my_chapters from (
    select c.id from public.user_learning u join public.chapters c on c.class_level = u.class_level and c.subject = u.subject and c.chapter_name_en = u.chapter_name_en
    where u.user_id = me and u.class_level = cls and u.interest * public.feed_fade(u.interest_at) >= 2 order by u.interest * public.feed_fade(u.interest_at) desc limit 3) x;
  select coalesce(array_agg(c.id), '{}'), coalesce(array_agg(w.wrong), '{}') into weak, weak_wrong
    from public.weak_chapters(me) w join public.chapters c on c.class_level = w.class_level and c.subject = w.subject and c.chapter_name_en = w.chapter_name_en where c.class_level = cls;

  -- Not again: loaded in the app now, watched to the end in 30 days, shown in 4 days
  gone := skip || array(select w.video_id from public.watch_history w where w.user_id = me and w.last_watched_at > now() - interval '30 days'
    and w.duration_seconds > 0 and greatest(w.seconds_watched, w.position_seconds) >= 0.9 * w.duration_seconds);
  shown := gone || array(select f.video_id from public.feed_shown f where f.user_id = me and f.shown_at > now() - interval '4 days');
  select array_agg(channel_id), array_agg(channel_id) filter (where public.coaching(channel_title) = any (likes)) into every_channel, liked_channels from public.youtube_channels;

  if words_asked <> '' then
    -- A tab like "One Shot"
    ids := array(select x.video_id from public.video_search x where x.playable and not x.is_short and x.words @> regexp_split_to_array(words_asked, ' ') and position(words_asked in x.title) > 0
      and coalesce(x.class_level, cls) = cls and coalesce(x.medium, med) = med and x.video_id <> all (shown) order by x.class_level is null, x.medium is null, random() limit 600);
  else
    ids := array(select public.form_draw(every_channel, array[cls], array[med], null, null, 8, shown, p_subject));
    if cardinality(my_subjects) > 0 then ids := ids || array(select public.form_draw(every_channel, array[cls], array[med], my_subjects, null, 6, shown, p_subject)); end if;
    if cardinality(my_chapters || weak) > 0 then ids := ids || array(select public.form_draw(every_channel, null, array[med], null, my_chapters || weak, 6, shown, p_subject)); end if;
    if liked_channels is not null then ids := ids || array(select public.form_draw(liked_channels, array[cls], array[med], null, null, 14, shown, p_subject)); end if;
    if p_subject is null then ids := ids || array(select public.form_draw(every_channel, array[cls], array[med], '{physics,chemistry,mathematics,biology,science,social science,hindi,english}', null, 2, shown)); end if;
    -- Videos whose class or medium is not known: only when the right ones are running out
    if (select count(distinct x) from unnest(ids) x) < n then ids := ids || array(select public.form_draw(every_channel, array[cls, '-'], array[med, '-'], null, null, 10, shown, p_subject)); end if;
    if off_share > 0 then ids := ids || array(select public.form_draw(every_channel, array[off_class], array[off_med], null, null, 6, shown, p_subject)); end if;
    -- What was searched for may return although it was shown before the search
    for i in 1..cardinality(asks) loop
      m := asks[i];
      away := gone || array(select f.video_id from public.feed_shown f where f.user_id = me and f.shown_at > greatest(ask_at[i], now() - interval '4 days'));
      if m.teacher is not null or only_words[i] then
        ids := ids || array(select x.video_id from public.video_search x where x.playable and not x.is_short and x.video_id <> all (away) and x.words @> case when m.teacher is null then m.words else array[m.teacher] end
          and coalesce(x.class_level, ask_class[i]) = ask_class[i] and coalesce(x.medium, ask_med[i]) = ask_med[i] order by x.medium is null, random() limit 300);
      else
        ids := ids || array(select public.form_draw(coalesce(m.channels, every_channel), array[ask_class[i]], array[ask_med[i], '-'], case when m.chapters is null and cardinality(m.subjects) > 0 then m.subjects end,
          m.chapters[1:8], case when m.channels is null then 8 else 20 end, away, p_subject));
      end if;
    end loop;
  end if;

  select array_agg(row(x.video_id, x.channel_id, public.coaching(c.channel_title), x.class_level, x.medium, coalesce(x.subjects[1], ''), x.chapter_id,
      case when x.class_level = cls and x.medium = med then 0 when x.class_level = cls and x.medium is null then 1 when x.class_level is null and x.medium = med then 2 when x.class_level is null and x.medium is null then 3
        when x.class_level = off_class and x.medium = off_med and off_share > 0 then 5 else 9 end,
      case when x.chapter_id = any (my_chapters || weak) then 3 when x.subjects && my_subjects then 2 else 1 end,
      coalesce((select min(a.k) from generate_series(1, cardinality(asks)) a(k) where ask_share[a.k] > 0 and coalesce(x.class_level, ask_class[a.k]) = ask_class[a.k] and coalesce(x.medium, ask_med[a.k]) = ask_med[a.k]
        and (asks[a.k].channels is null or x.channel_id = any (asks[a.k].channels)) and (asks[a.k].chapters is null or x.chapter_id = any (asks[a.k].chapters))
        and (asks[a.k].chapters is not null or cardinality(asks[a.k].subjects) = 0 or x.subjects && asks[a.k].subjects) and (asks[a.k].teacher is null or x.words @> array[asks[a.k].teacher]) and (not only_words[a.k] or x.words @> asks[a.k].words)
        and not exists (select 1 from public.feed_shown f where f.user_id = me and f.video_id = x.video_id and f.shown_at > greatest(ask_at[a.k], now() - interval '4 days'))), 0),
      x.channel_id = any (seen_channels), -ln(1 - random()) / case when cardinality(x.subjects) = 0 then 0.5 else 1 end)::public.form_video)
    into pool from public.video_search x join public.youtube_channels c using (channel_id)
    where x.video_id = any (ids) and (p_subject is null or x.subjects @> array[p_subject]) and (words_asked = '' or position(words_asked in x.title) > 0);
  pool := coalesce(pool, '{}');

  -- How many places each gets: 1, 2 = searches, 5 = the other class or medium, 3, 4 = coachings watched, 0 = all others
  counts := array[round(n * ask_share[1]), round(n * ask_share[2]), round(n * off_share)]::integer[];
  counts := counts || least(round(n * coalesce(like_share[1], 0)), greatest(round(n * 0.8) - counts[1] - counts[2] - counts[3], 0))::integer;
  counts := counts || least(round(n * coalesce(like_share[2], 0)), greatest(round(n * 0.8) - counts[1] - counts[2] - counts[3] - counts[4], 0))::integer;
  for i in 1..5 loop plan := plan || array_fill((array[1, 2, 5, 3, 4])[i], array[counts[i]]); end loop;
  plan := (plan || array_fill(0, array[greatest(n - cardinality(plan), 0)]))[1:n];

  select array_agg((o - random()) / n order by random()) into spread from generate_series(1, n) o;
  for i in 1..n loop
    kind := plan[i]; exact := random() < 0.6;
    want := case when cardinality(my_chapters || weak) > 0 and spread[i] < 0.35 then 3 when cardinality(my_subjects) > 0 and spread[i] < 0.8 then 2 else 1 end;
    v := null;
    select p.* into v from unnest(pool) p
      where p.video_id <> all (used) and case kind when 1 then p.asked = 1 when 2 then p.asked = 2 when 3 then p.who = likes[1] and p.tier = 0 when 4 then p.who = likes[2] and p.tier = 0 when 5 then p.tier = 5 else p.tier <= 3 end
      -- The right class and medium before all else. Then two videos of a channel and five of a coaching on a page, more only when nothing else is left.
      order by case when kind in (1, 2) then (p.medium is null)::integer when kind in (3, 4, 5) then 0 else p.tier end,
        case when p.who = any (other_who) then cardinality(array_positions(used_who, p.who)) end nulls first,
        case when kind in (0, 5) then greatest(cardinality(array_positions(used_channels, p.channel_id)) - 1, 0) + greatest(cardinality(array_positions(used_who, p.who)) - 4, 0) else cardinality(array_positions(used_channels, p.channel_id)) / 2 end,
        case when kind = 0 then p.who = any (likes || ask_who) end,
        case when kind not in (1, 2, 5) then abs(p.fit - want) end,
        case when want = 3 and p.fit = 3 and cardinality(weak) > 0 then (p.chapter_id = any (weak)) is not distinct from exact end desc nulls last,
        case when kind in (3, 4) and exact then p.watched end desc nulls last,
        case when kind = 0 and (cardinality(my_subjects) = 0 or want = 1) then cardinality(array_positions(used_subjects, p.subject)) end, p.luck limit 1;
    if v.video_id is null then
      select p.* into v from unnest(pool) p where p.video_id <> all (used) and p.tier <= 3
        order by p.tier, greatest(cardinality(array_positions(used_channels, p.channel_id)) - 1, 0) + greatest(cardinality(array_positions(used_who, p.who)) - 4, 0), p.fit desc, p.luck limit 1;
    end if;
    continue when v.video_id is null;
    picks := picks || v; used := used || v.video_id; used_channels := used_channels || v.channel_id; used_who := used_who || v.who; used_subjects := used_subjects || v.subject;
  end loop;

  -- Order: never the same channel twice in a row while another one is left
  select channel_id into last_channel from public.video_search where video_id = skip[cardinality(skip)];
  left_over := picks;
  for i in 1..cardinality(picks) loop
    select p.* into v from (select q.*, count(*) over (partition by q.channel_id) as still from unnest(left_over) q) p
      order by case when words_asked <> '' or p_subject is not null then p.tier end, p.channel_id is distinct from last_channel desc, 2 * p.still > cardinality(left_over) desc, random() limit 1;
    ordered := ordered || v.video_id; last_channel := v.channel_id;
    select coalesce(array_agg(q), '{}') into left_over from unnest(left_over) q where q.video_id <> v.video_id;
  end loop;

  -- Too few new ones: those shown longest ago, still of this class and medium. A tab with nothing for this class: other classes, never the other medium.
  for i in 1..2 loop
    exit when cardinality(ordered) >= n or (i = 2 and cardinality(ordered || skip) > 0);
    select array_agg(video_id order by k) into late from (
      select x.video_id, row_number() over (order by w.video_id is not null, x.class_level is null, x.medium is null, f.shown_at nulls first, w.last_watched_at nulls first) k from public.video_search x
        left join public.feed_shown f on f.user_id = me and f.video_id = x.video_id
        left join public.watch_history w on w.user_id = me and w.video_id = x.video_id and w.duration_seconds > 0 and greatest(w.seconds_watched, w.position_seconds) >= 0.9 * w.duration_seconds
        where not x.is_short and x.playable and x.video_id <> all (skip || ordered) and (i = 2 or coalesce(x.class_level, cls) = cls) and coalesce(x.medium, med) = med
          and (p_subject is null or x.subjects @> array[p_subject]) and (words_asked = '' or position(words_asked in x.title) > 0)
        order by k limit n - cardinality(ordered)) y;
    ordered := ordered || coalesce(late, '{}');
  end loop;

  return jsonb_build_object('new_student', false, 'items', coalesce((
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
end $function$;

revoke all on function public.student_form(uuid), public.form_draw(text[], text[], text[], text[], smallint[], integer, text[], text), public.form_feed(uuid, integer, text[], text, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_home_feed(p_limit integer DEFAULT 20, p_skip text[] DEFAULT '{}'::text[], p_subject text DEFAULT NULL::text, p_match text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- A student with a form has a Home of its own. All below is for those without one.
  if exists (select 1 from public.student_form(me)) then return public.form_feed(me, n, p_skip, p_subject, p_match); end if;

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
end $function$;

CREATE OR REPLACE FUNCTION public.student_medium(p_user uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- The form first. Without one: what was searched and watched.
  select coalesce((select f.medium from public.student_form(p_user) f), (select case when hindi >= 3 and hindi >= 2 * english then 'hindi' when english >= 3 and english >= 2 * hindi then 'english' end
  from public.student_memory where user_id = p_user))
$function$;

CREATE OR REPLACE FUNCTION public.student_classes(p_user uuid)
 RETURNS TABLE(class_level text, interest real, signals integer, sure boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- The class of the form first and sure, then the others
  select * from (select f.class_level, 1000::real as i, 3, true from public.student_form(p_user) f union all (
  select u.class_level, sum(u.interest * power(0.5, extract(epoch from now() - u.interest_at) / (14 * 86400)))::real as i, sum(u.signals)::integer, sum(u.signals) >= 3
  from public.user_learning u where u.user_id = p_user and u.class_level <> '' and u.chapter_name_en = '' and u.class_level not in (select f.class_level from public.student_form(p_user) f)
  group by 1 having sum(u.interest) > 0 order by 2 desc, 1)) x order by 2 desc, 1
$function$;

CREATE OR REPLACE FUNCTION public.save_my_profile(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    study_set_at = case when coalesce(p ->> 'class_level', x.class_level) is distinct from x.class_level or coalesce(p ->> 'exam_language', x.exam_language) is distinct from x.exam_language then now() else x.study_set_at end,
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
end $function$;

CREATE OR REPLACE FUNCTION public.search_parse(p_query text, p_typing boolean, p_exact boolean, OUT parts search_part[], OUT corrected text)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      -- "... in english", "... hindi me" at the end, behind something else that is looked for
      or (lower(p_query) ~ case parts[i].subjects[1] when 'hindi' then '(\min\s+hindi|(\mhindi|हिंदी|हिन्दी)\s+(me|mein|mai|में))\s*$' else '(\min\s+english|(\menglish|इंग्लिश|अंग्रेजी|अंग्रेज़ी)\s+(me|mein|mai|में))\s*$' end
        and exists (select 1 from unnest(parts) z where z.kind in ('word', 'number') and z.typed <> parts[i].typed))
      or exists (select 1 from unnest(parts) z, unnest(z.chapters) h having count(*) > 0 and not bool_or((select c.subject from public.chapters c where c.id = h) = parts[i].subjects[1])) then
      parts[i].kind := 'language'; parts[i].value := parts[i].subjects[1]; parts[i].subjects := null; parts[i].starts := null; parts[i].weight := 1.0;
    end if;
  end loop;
  -- "medium" and "in" belong to the language: few titles have them, and they say nothing more
  if exists (select 1 from unnest(parts) z where z.kind = 'language') then
    select coalesce(array_agg(z.part order by z.o), '{}') into parts from (select parts[g] as part, g as o from generate_series(1, cardinality(parts)) g) z
      where not ((z.part).kind = 'word' and (z.part).typed in ('medium', 'madhyam', 'मिडियम', 'माध्यम', 'in', 'me', 'mein', 'mai', 'में'));
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.search_match(p_parts search_part[])
 RETURNS TABLE(video_id text, fit integer, channel_id text, published_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER ROWS 6000
 SET search_path TO ''
 SET enable_seqscan TO 'on'
AS $function$
declare one_subject text[]; anchors text[] := '{}'; chans text[] := '{}'; chaps smallint[] := '{}'; classes text[] := '{}'; topic text; topics integer; total real; rest real; r record; subject text[]; x text; share text := '0'; low text := ''; n integer := 0; langs text[]; found text[]; begins text[] := '{}'; by_tag text[]; every text[]; looked text[];
begin
  if coalesce(cardinality(p_parts), 0) = 0 then return; end if;
  select sum(weight), string_agg(typed, ' ') filter (where kind = 'word' and weight >= 0.6), count(*) filter (where kind = 'word' and weight >= 0.6) into total, topic, topics from unnest(p_parts);
  rest := total;
  langs := array(select distinct value from unnest(p_parts) where kind = 'language');
  -- One subject was named: a video that surely is of another subject does not match that word, even if the word stands in its title ("... Hindi Medium")
  select case when count(distinct p.subjects) = 1 then min(p.subjects) end into one_subject from unnest(p_parts) p where cardinality(p.subjects) > 0;
  every := array(select distinct u.w from unnest(p_parts) p, unnest(coalesce(p.exact, '{}') || coalesce(p.near, '{}')) u(w) where p.kind = 'word' and p.weight >= 3 and length(u.w) >= 3);
  for r in select * from unnest(p_parts) with ordinality order by weight desc, ordinality loop
    -- How well one video fits this word
    x := case r.kind
      when 'class' then format('case when c.class_level = %1$L or (c.class_level is null and (c.t like %2$L or c.t like %3$L)) then 1.0 else 0 end', r.value, '% ' || r.value || ' th %', '% class ' || r.value || ' %')
      when 'number' then format('case when c.words && %L::text[] then 1.0 else 0 end', r.exact)
      when 'language' then format('case when c.medium = %1$L then 1.0 when c.medium is not null then 0.3 when c.t like %2$L or c.words && %3$L::text[] then 0.9 else 0.6 end', r.value, '% ' || r.typed || ' %', r.exact)
      else case when cardinality(r.subjects) > 0 and one_subject is not null then format('case when cardinality(c.subjects) > 0 and not c.subjects && %L::text[] then 0.5 when c.t like %L then 1.0', r.subjects, '% ' || r.typed || ' %')
          else format('case when c.t like %L then 1.0', '% ' || r.typed || ' %') end
        || case when cardinality(r.channels) > 0 then format(' when c.channel_id = any (%L::text[]) then 1.0', r.channels) else '' end
        || case when r.value is not null then format(' when c.t like %L then 1.0', '% ' || r.value || ' %') else '' end
        || case when cardinality(r.near) > 0 then format(' when c.words && %1$L::text[] and c.t like any (%2$L::text[]) then 0.95', r.near, array(select '% ' || w || ' %' from unnest(r.near) w)) else '' end
        || case when r.starts is not null then format(' when c.t like %L then 0.9', '% ' || r.starts || '%') else '' end
        || case when cardinality(r.subjects) > 0 then format(' when c.subjects && %L::text[] then 0.8', r.subjects) else '' end
        || format(' when c.words && %L::text[] then 0.75', r.exact || coalesce(r.near, '{}'))
        || case when cardinality(r.chapters) > 0 then format(' when c.chapter_id = any (%L::smallint[]) then 0.7', r.chapters) else '' end
        || format(' when c.tagged && %1$L::text[] then 0.6 when c.said && %1$L::text[] then 0.4 else 0 end', r.exact || coalesce(r.near, '{}')) end;
    n := n + 1;
    low := low || case when low = '' then '' else ', ' end || format('(%s)::double precision as m%s', x, n);
    -- Look up by the rarest words until what is left could not reach a third of the match anyway. No video that matches is left out.
    continue when r.kind = 'language'; -- it only chooses among the videos that the other words find
    if rest >= total * 0.34 then
      if r.kind = 'class' then classes := classes || r.value;
      else
        anchors := anchors || coalesce(r.exact, '{}') || coalesce(r.near, '{}') || coalesce(string_to_array(case when r.kind = 'word' then r.value end, ' '), '{}');
        chans := chans || coalesce(r.channels, '{}');
        chaps := chaps || coalesce(r.chapters, '{}');
        if r.starts is not null and not (cardinality(p_parts) = 1 and coalesce(cardinality(r.subjects), 0) > 0) then
          -- A few words begin so: the index has them. Many (one or two letters): reading all titles is faster.
          found := array(select word from public.search_words where word ^@ r.starts and word !~ ':' limit 31);
          if cardinality(found) <= 30 then anchors := anchors || found; else begins := begins || format('s.title like %L or s.title like %L', r.starts || '%', '% ' || r.starts || '%'); end if;
        end if;
        if cardinality(p_parts) = 1 then subject := r.subjects; end if;
      end if;
    end if;
    rest := rest - r.weight;
  end loop;
  select string_agg(format('c.m%s * %s', o, weight), ' + ') into share from (select weight, row_number() over (order by weight desc, ordinality) o from unnest(p_parts) with ordinality) z;
  select 'least(' || string_agg(format('c.m%s', o), ', ') || ')' into x from generate_series(1, cardinality(p_parts)) o;

  -- Videos that have a word only in their tags or description
  looked := array(select w from unnest(anchors) w where w = any (every));
  if cardinality(looked) > 0 then
    by_tag := array(select f.video_id from public.video_facts f where f.tagged && looked or f.said && looked);
  end if;
  -- Comparing lists of words row by row is slow, the index has them. Only half-written short words need all titles.
  perform set_config('enable_seqscan', case when cardinality(begins) > 0 then 'on' else 'off' end, true);
  return query execute format($q$
    select d.video_id, case when d.off then 1 when d.plain then 90
        when d.low >= 0.95 then case when %s < 2 or d.t like %L then 100 else 98 end
        when d.low >= 0.9 then 95 when d.low > 0.7 then 90 when d.low > 0.65 then 80 when d.low > 0.55 then 75 when d.low >= 0.3 then 70
        else 5 * floor(d.share * 16)::integer end, d.channel_id, d.published_at
    from (select c.video_id, c.t, c.channel_id, c.published_at, (%s) / %s as share, %s as low, c.off, c.plain from (
      select c.video_id, c.t, c.channel_id, c.published_at, %s, %s as off, %s as plain from (
        select s.video_id, ' ' || s.title || ' ' as t, s.words, s.channel_id, s.class_level, s.chapter_id, s.subjects, s.published_at, s.medium, f.tagged, f.said
        from public.video_search s left join (select z.video_id, z.tagged, z.said from public.video_facts z where z.tagged && $2 or z.said && $2) f on f.video_id = s.video_id where s.playable and not s.is_short and (%s) offset 0) c offset 0) c offset 0) d
    where d.share >= 0.34$q$, topics, '% ' || topic || ' %', share, total, x, low,
      -- One language was asked for: a video that surely is in the other one comes after all others
      case when cardinality(langs) = 1 then format('(c.medium is not null and c.medium <> %L)', langs[1]) else 'false' end,
      -- Nothing but the language: first the videos for a class or with the language in the title, then talks and the like
      case when cardinality(langs) = cardinality(p_parts) then format('(c.class_level is null and c.t not like %L)', '% ' || p_parts[1].typed || ' %') else 'false' end,
      concat_ws(' or ', case when cardinality(langs) = cardinality(p_parts) then format('s.medium = any (%L::text[])', langs) end, nullif(array_to_string(begins, ' or '), ''), case when cardinality(subject) > 0 then format('s.subjects && %1$L::text[] or s.title like %2$L', subject, '%' || p_parts[1].typed || '%') end, -- the cheapest question first
      case when cardinality(anchors) > 0 then format('s.words && %L::text[]', anchors) end, case when cardinality(chans) > 0 then format('s.channel_id = any (%L::text[])', chans) end,
      case when cardinality(chaps) > 0 then format('s.chapter_id = any (%L::smallint[])', chaps) end, case when cardinality(classes) > 0 then format('s.class_level = any (%L::text[]) or s.class_level is null', classes) end,
      case when cardinality(by_tag) > 0 then 's.video_id = any ($1)' end)) using by_tag, every;
end $function$;

commit;
