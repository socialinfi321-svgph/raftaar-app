-- THE MEANING OF A SEARCH, AND NAMES READ FROM THE DATA. Run after video-facts.sql. search-meaning-undo.sql takes it back.
-- Adds two helper tables. No video, no student row and no old policy or trigger is changed.
-- "Hindi" is a subject and a language: a Maths video "in Hindi Medium" is no longer a video of the subject Hindi. The same for every subject.
-- Coachings and batches are found in the titles themselves, so new channels, teachers and batches need no new code. No name stands in this file.

-- 1. COACHINGS -------------------------------------------------------------------------------------
create table public.channel_brands (
  channel_id text primary key,
  channel_title text not null,
  brand text not null,   -- channels of one coaching have the same
  short text not null    -- how it is written in a suggestion
);
create index idx_channel_brands_title on public.channel_brands (channel_title);
-- 2. BATCHES ---------------------------------------------------------------------------------------
create table public.known_batches (
  name text primary key,
  shown text not null,
  spellings text[] not null,   -- the same batch in other letters
  brand text not null,         -- the coaching it mostly belongs to
  videos integer not null
);
create table public.names_read (id boolean primary key default true check (id), at timestamptz not null);
alter table public.channel_brands enable row level security;
alter table public.known_batches enable row level security;
alter table public.names_read enable row level security;
revoke all on public.channel_brands, public.known_batches, public.names_read from anon, authenticated;

-- Channels with a word in common that is not a general one and that other channels hardly use belong together. "PW" are the first letters of "Physics Wallah".
create function public.learn_channel_brands() returns void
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
end $$;

-- The name of a coaching used to be a list in this function; now it is read from the table.
create or replace function public.coaching(p_channel_title text) returns text
language sql stable parallel safe security definer set search_path = '' as $$
  select coalesce((select b.brand from public.channel_brands b where b.channel_title = p_channel_title limit 1), btrim(p_channel_title))
$$;

-- "X batch" in titles and playlists. A real name stands mostly with "batch" or only with one coaching; "new batch", "best batch" stand everywhere.
create function public.learn_batches() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.known_batches where true;
  insert into public.known_batches
  with texts as materialized (select b.brand, v.title x from public.video_search v join public.channel_brands b using (channel_id) where not v.is_short
      union all select min(b.brand), public.learn_norm(p.title) from public.youtube_playlists p join public.youtube_videos y using (playlist_id) join public.channel_brands b on b.channel_id = y.channel_id group by p.playlist_id, p.title),
  said as materialized (select t.brand, m[1] w, count(*) n from texts t, regexp_matches(' ' || t.x || ' ', ' ([^ 0-9]{3,}) (?:20[0-9]{2} )?(?:batch|बैच)(?= )', 'g') m where t.x ~ '(batch|बैच)' group by 1, 2),
  cand as materialized (select w, sum(n) n from said group by 1 having sum(n) >= 2),
  used as materialized (select c.w, b.brand, count(*) n from cand c join public.video_search v on v.words @> array[c.w] and ' ' || v.title || ' ' like '% ' || c.w || ' %' join public.channel_brands b using (channel_id) group by 1, 2),
  -- a batch has a year ("Udaan 2026"); "most awaited batch" has none
  dated as materialized (select m[1] w, count(*) y from texts t, regexp_matches(' ' || t.x || ' ', ' ([^ 0-9]{3,}) (?:batch |बैच )?(?:20[0-9]{2}|[0-9] 0)(?= )', 'g') m where t.x ~ '(20[0-9]{2}|[0-9] 0)' group by 1),
  score as (select c.w, c.n, coalesce((select d.y from dated d where d.w = c.w), 0) y, public.learn_sound(c.w) sound, greatest(sum(u.n), c.n) uses, (array_agg(u.brand order by u.n desc))[1] brand, max(u.n)::real / sum(u.n) home,
      (select max(s.n)::real / sum(s.n) from said s where s.w = c.w) batch_home from cand c join used u using (w) group by c.w, c.n),
  real as (select * from score where cardinality(public.learn_subjects(w)) = 0 and (y >= 2 or n >= 20) and w !~ '^(class|classe|academy|institute|coaching|tutorial|online|offline|official|education|study|studie|school|art|commerce|science|junior|senior|medium|channel|live|foundation|competitive|point|hub|center|centre|th|the|and|by|with|of|for|my|new|[0-9]+)$' and batch_home >= 0.6
      and (home >= 0.9 and n >= 3 and n >= 0.04 * uses or home >= 0.6 and n >= 0.2 * uses)),
  -- other spellings: they sound the same and the same coaching writes "batch" behind them too
  alike as (select r.sound, r.brand, k.word from (select distinct sound, brand from real) r join public.search_words k on k.sound = r.sound and k.word !~ ':' and length(r.sound) >= 3
      where exists (select 1 from said s where s.w = k.word and s.brand = r.brand)),
  joined as (select r.sound, r.brand, sum(n)::integer n, array(select distinct x from unnest(array_agg(r.w) || coalesce((select array_agg(a.word) from alike a where a.sound = r.sound and a.brand = r.brand), '{}')) x) spellings from real r group by 1, 2)
  select l.w, coalesce(case when l.w !~ '[ऀ-ॿ]' then initcap(l.w) end, (select p.shown from public.search_phrases p where p.phrase = l.w), l.w), j.spellings, j.brand, j.n
  -- shown in the letters most students type
  from joined j cross join lateral (select x.w from unnest(j.spellings) x(w) left join public.search_words k on k.word = x.w order by x.w ~ '[ऀ-ॿ]', k.uses desc nulls last limit 1) l on conflict do nothing;
end $$;

create function public.learn_names() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- a new channel at once; new videos once a day
  if tg_table_name = 'youtube_videos' and exists (select 1 from public.names_read where at > now() - interval '1 day') then return null; end if;
  insert into public.names_read values (true, now()) on conflict (id) do update set at = now();
  perform public.learn_channel_brands();
  if tg_table_name = 'youtube_videos' then perform public.learn_batches(); end if;
  return null;
exception when others then
  return null; -- must never stop the sync
end $$;
create trigger youtube_channels_names_new after insert on public.youtube_channels for each statement execute function public.learn_names();
create trigger youtube_channels_names_changed after update of channel_title on public.youtube_channels for each row when (old.channel_title is distinct from new.channel_title) execute function public.learn_names();
create trigger youtube_videos_words_then_names after insert on public.youtube_videos for each statement execute function public.learn_names();

revoke all on function public.learn_channel_brands(), public.learn_batches(), public.learn_names(), public.coaching(text) from public, anon, authenticated;
select public.learn_channel_brands();
select public.learn_batches();
insert into public.names_read values (true, now());

-- 3. WHAT WAS TYPED: subject or language, batches in every spelling ----
create or replace function public.search_parse(p_query text, p_typing boolean, p_exact boolean, out parts public.search_part[], out corrected text)
language plpgsql stable security definer set search_path = '' as $$
declare
  raws text[]; norms text[] := '{}'; froms integer[] := '{}'; shown text[]; q text; t text; r record; i integer; j integer; k integer; n integer; total real;
  cls text; num text; solid text[]; w text; best record; mine integer; p public.search_part; changed boolean := false; only_tags boolean; unfinished boolean; key text; loose_key text; company text[]; skip boolean[]; chan_ids text[]; chan_names text[]; chan_firsts text[];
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
      if length(key) >= 4 then
        p.near := array(select s.word from public.search_words s where s.sound = key and s.word <> w and s.word !~ ':'
          and ((s.word ~ '[ऀ-ॿ]') <> (w ~ '[ऀ-ॿ]') or extensions.similarity(s.word, w) >= 0.3)
          -- "matrices" is a chapter: "matric" (more common) and "मात्रक" (in the name of another chapter) are other words that sound alike
          and not (exists (select 1 from public.chapter_names c where c.norm = w)
            and not exists (select 1 from public.chapter_names c join public.chapter_names d on d.chapter_id = c.chapter_id where c.norm = w and ' ' || d.norm || ' ' like '% ' || s.word || ' %')
            and ((s.uses > (select coalesce(sum(m.uses), 0) from public.search_words m where m.word = w) and not (s.word ~ '[ऀ-ॿ]' and w ~ '[ऀ-ॿ]'))
              or (s.word !~ '[ऀ-ॿ]' and w !~ '[ऀ-ॿ]' and extensions.similarity(s.word, w) < 0.5)
              or exists (select 1 from public.chapter_names c where ' ' || c.norm || ' ' like '% ' || s.word || ' %'))) order by s.uses desc limit 12);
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
      if unfinished and i = n or (not exists (select 1 from public.search_words s where s.word = any (p.exact || p.near) and s.uses >= 3)) then p.starts := w; end if;
      select coalesce(sum(uses), 0) into k from public.search_words where word = any (p.exact || p.near);
      if p.starts is not null then
        select greatest(k, coalesce(sum(s.uses), 0)) into k from (select uses from public.search_words where word ^@ w and word !~ ':' order by uses desc limit 200) s;
      end if;
      continue when k = 0 and p.value is null; -- nothing has this word: the others decide
      if p.value is not null then k := greatest(k, (select uses from public.search_phrases where phrase = p.value)); end if;
      p.weight := least(greatest(ln(1 + total / greatest(k, 1)), 0.15), 6.5);
      if p.weight < 1.2 or p.subjects is not null then p.channels := null; end if; -- "class" and "physics" are in names of channels, but do not mean them
    end if;
    parts := parts || p;
  end loop;

  -- "physics wallah" typed in full: the channels that are called so by their first letters
  for i in 1 .. cardinality(parts) - 1 loop
    if parts[i].kind = 'word' and parts[i + 1].kind = 'word' and cardinality(parts[i + 1].channels) > 0 then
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
        || public.learn_subjects(parts[i].typed || ' ' || parts[i + 1].typed);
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
    continue when cardinality(parts[i].subjects) is distinct from 1 or not exists (select 1 from public.video_search where medium = parts[i].subjects[1] limit 1);
    if exists (select 1 from unnest(parts) z where cardinality(z.subjects) > 0 and not z.subjects && parts[i].subjects)
      or exists (select 1 from unnest(norms) with ordinality u(x, o) where u.x = parts[i].typed and norms[u.o + 1] in ('medium', 'madhyam', 'मिडियम', 'माध्यम'))
      or exists (select 1 from unnest(parts) z, unnest(z.chapters) h having count(*) > 0 and not bool_or((select c.subject from public.chapters c where c.id = h) = parts[i].subjects[1])) then
      parts[i].kind := 'language'; parts[i].value := parts[i].subjects[1]; parts[i].subjects := null; parts[i].starts := null;
    end if;
  end loop;
end $$;

-- 4. MATCHING: the subject of the video counts, not only the word in the title ----
create or replace function public.search_match(p_parts public.search_part[]) returns table (video_id text, fit integer, channel_id text, published_at timestamptz)
language plpgsql stable security definer rows 6000 set search_path = '' set enable_seqscan = on as $$
declare one_subject text[]; anchors text[] := '{}'; chans text[] := '{}'; chaps smallint[] := '{}'; classes text[] := '{}'; topic text; topics integer; total real; rest real; r record; subject text[]; x text; share text := '0'; low text := ''; n integer := 0; found text[]; begins text[] := '{}'; by_tag text[]; every text[]; looked text[];
begin
  if coalesce(cardinality(p_parts), 0) = 0 then return; end if;
  select sum(weight), string_agg(typed, ' ') filter (where kind = 'word' and weight >= 0.6), count(*) filter (where kind = 'word' and weight >= 0.6) into total, topic, topics from unnest(p_parts);
  rest := total;
  -- One subject was named: a video that surely is of another subject does not match that word, even if the word stands in its title ("... Hindi Medium")
  select case when count(distinct p.subjects) = 1 then min(p.subjects) end into one_subject from unnest(p_parts) p where cardinality(p.subjects) > 0;
  every := array(select distinct u.w from unnest(p_parts) p, unnest(coalesce(p.exact, '{}') || coalesce(p.near, '{}')) u(w) where p.kind = 'word' and p.weight >= 3 and length(u.w) >= 3);
  for r in select * from unnest(p_parts) with ordinality order by weight desc, ordinality loop
    -- How well one video fits this word
    x := case r.kind
      when 'class' then format('case when c.class_level = %1$L or (c.class_level is null and (c.t like %2$L or c.t like %3$L)) then 1.0 else 0 end', r.value, '% ' || r.value || ' th %', '% class ' || r.value || ' %')
      when 'number' then format('case when c.words && %L::text[] then 1.0 else 0 end', r.exact)
      when 'language' then format('case when c.medium = %1$L or c.t like %2$L then 1.0 when c.words && %3$L::text[] then 0.9 when c.medium is null then 0.6 else 0.3 end', r.value, '% ' || r.typed || ' %', r.exact)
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
    select d.video_id, case
        when d.low >= 0.95 then case when %s < 2 or d.t like %L then 100 else 98 end
        when d.low >= 0.9 then 95 when d.low > 0.7 then 90 when d.low > 0.65 then 80 when d.low > 0.55 then 75 when d.low >= 0.3 then 70
        else 5 * floor(d.share * 16)::integer end, d.channel_id, d.published_at
    from (select c.video_id, c.t, c.channel_id, c.published_at, (%s) / %s as share, %s as low from (
      select c.video_id, c.t, c.channel_id, c.published_at, %s from (
        select s.video_id, ' ' || s.title || ' ' as t, s.words, s.channel_id, s.class_level, s.chapter_id, s.subjects, s.published_at, s.medium, f.tagged, f.said
        from public.video_search s left join (select z.video_id, z.tagged, z.said from public.video_facts z where z.tagged && $2 or z.said && $2) f on f.video_id = s.video_id where s.playable and not s.is_short and (%s) offset 0) c offset 0) c offset 0) d
    where d.share >= 0.34$q$, topics, '% ' || topic || ' %', share, total, x, low, concat_ws(' or ', nullif(array_to_string(begins, ' or '), ''), case when cardinality(subject) > 0 then format('s.subjects && %1$L::text[] or s.title like %2$L', subject, '%' || p_parts[1].typed || '%') end, -- the cheapest question first
      case when cardinality(anchors) > 0 then format('s.words && %L::text[]', anchors) end, case when cardinality(chans) > 0 then format('s.channel_id = any (%L::text[])', chans) end,
      case when cardinality(chaps) > 0 then format('s.chapter_id = any (%L::smallint[])', chaps) end, case when cardinality(classes) > 0 then format('s.class_level = any (%L::text[]) or s.class_level is null', classes) end,
      case when cardinality(by_tag) > 0 then 's.video_id = any ($1)' end)) using by_tag, every;
end $$;

-- 5. SUGGESTIONS: nothing of another subject; channels and teachers take turns ----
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
          group by 1 order by w like last.starts || '%' desc, 2 desc limit 4) x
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
      union all select 'batch', b.shown || case when stem ~* 'batch' then '' else ' batch' end, count(*)::integer, b.name from v join public.channel_brands h using (channel_id) join public.known_batches b on b.spellings && v.words
        -- not when only the channel is called so
        where not b.spellings && own and (v.title ~ ('(^| )(' || array_to_string(b.spellings, '|') || ')( |$)') or not b.spellings && string_to_array(public.learn_norm(h.channel_title), ' ')) group by b.name, b.shown
      union all select 'class', 'class ' || v.class_level, count(*)::integer, 'class ' || v.class_level from v where v.class_level is not null and not has_class group by v.class_level
      union all (select 'number', concat_ws(' ', case when not s1 = any (select unnest(subjects) from unnest(p_parts)) then s1 end, 'chapter ' || substr(w, 4)), count(*)::integer, w
        from (select v.words, coalesce(v.subjects[1], '') s1 from v) v, unnest(v.words) w where w like 'ch:%' and not has_number group by w, s1 having count(*) >= case when stem ~ '(^| )chapter$' then 2 else greatest(2, n / 4) end order by 3 desc limit case when stem ~ '(^| )chapter$' then 4 else 1 end))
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
      if r.kind = 'number' then numbers := numbers || substr(r.phrase, 4); end if;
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
  out := case when ends[1] <> said then ends[1:1] else '{}' end;
  if stem ~ '(^| )class$' then
    out := array(select regexp_replace(stem, 'class$', c) from unnest(classes[1:4]) c);
    classes := '{}';
  end if;
  if cardinality(numbers) > 0 then -- "chapter": its number belongs there
    return array(select stem || ' ' || x from unnest(numbers) with ordinality u(x, o) order by o);
  end if;
  out := out || array(select case when k = 'c' then stem else with_class end || ' ' || x from (
      select x, 'p' k, o * 2.0 as at from unnest(phrases) with ordinality u(x, o)
      union all select x, 'c', o * 3.0 - 1.1 from unnest(classes[1:2]) with ordinality u(x, o)
      union all select x, 'n', o * 4.0 + 0.5 from unnest(names[1:3]) with ordinality u(x, o)
      union all select x, 'b', o * 6.0 + 0.9 from unnest(batches[1:1]) with ordinality u(x, o)
      union all select x, 't', o * 5.0 + 1.3 from unnest(teachers[1:2]) with ordinality u(x, o)) z where x is not null order by at) || ends[2:3];
  return array(select x from (select (array_agg(x order by o))[1] x, min(o) o from unnest(out) with ordinality u(x, o) where x <> said and x is not null group by lower(x)) z order by o limit 10);
end $$;

-- 6. SUGGESTIONS WHILE TYPING: every channel is asked, not only the large ones ----
create or replace function public.search_suggest(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = force_custom_plan set work_mem = '16MB' set enable_seqscan = on as $$
declare
  parsed record; r public.search_part; conditions text[] := '{}'; words text[]; begins text; x text; ids text[]; all_titles boolean := false; one_subject text[];
begin
  select a.parts, a.corrected into parsed from public.search_parse(p_query, true, false) a;
  if coalesce(cardinality(parsed.parts), 0) = 0 then return jsonb_build_object('suggestions', '[]'::jsonb); end if;

  select case when count(distinct p.subjects) = 1 then min(p.subjects) end into one_subject from unnest(parsed.parts) p where cardinality(p.subjects) > 0;
  foreach r in array parsed.parts loop
    if r.kind = 'class' then
      x := format('(s.class_level = %1$L or (s.class_level is null and s.title like any (%2$L::text[])))', r.value, array['%' || r.value || ' th%', '%class ' || r.value || '%']);
    elsif r.kind = 'language' then x := format('(s.medium = %L or s.words && %L::text[])', r.value, r.exact);
    elsif r.kind = 'number' then x := format('s.words && %L::text[]', r.exact);
    else
      words := r.exact || coalesce(r.near, '{}'); begins := null;
      if r.starts is not null then
        words := words || array(select word from public.search_words where word ^@ r.starts and word !~ ':' limit 31);
        if cardinality(words) > 30 then begins := format('s.title like %L or s.title like %L', r.starts || '%', '% ' || r.starts || '%'); words := r.exact || coalesce(r.near, '{}'); all_titles := cardinality(parsed.parts) = 1; end if;
      end if;
      x := '(' || concat_ws(' or ', format('s.words && %L::text[]', words), begins, case when cardinality(r.channels) > 0 then format('s.channel_id = any (%L::text[])', r.channels) end,
        case when r.value is not null then format('s.words @> %L::text[]', string_to_array(r.value, ' ')) end, case when cardinality(r.subjects) > 0 then format('s.subjects && %L::text[]', r.subjects) end) || ')';
      if one_subject is not null and cardinality(r.subjects) > 0 then x := x || format(' and (s.subjects && %L::text[] or cardinality(s.subjects) = 0)', r.subjects); end if;
    end if;
    conditions := conditions || x;
  end loop;
  perform set_config('enable_seqscan', case when all_titles then 'on' else 'off' end, true);
  execute 'select array(select z.video_id from (select s.video_id, row_number() over (partition by s.channel_id order by hashtext(s.video_id)) k from public.video_search s where s.playable and not s.is_short and '
    || array_to_string(conditions, ' and ') || ') z order by z.k, hashtext(z.video_id) limit 80)' into ids; -- every channel in turn: a large channel does not fill the list
  -- No video has all words: those that have the most
  if cardinality(ids) = 0 then
    ids := array(select m.video_id from public.search_match(parsed.parts) m order by m.fit desc, m.published_at desc limit 80);
  end if;
  return jsonb_build_object('corrected', parsed.corrected, 'suggestions', to_jsonb(public.search_ideas(coalesce(parsed.corrected, p_query), parsed.parts, ids, p_query !~ '\s$')));
end $$;

-- 7. RESULTS: equally good videos of different channels take turns ----
create or replace function public.search_app(p_query text, p_sort text default 'best', p_limit integer default 24, p_offset integer default 0, p_typing boolean default false, p_exact boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = force_custom_plan set work_mem = '16MB' as $$
declare
  parsed record; n integer := least(greatest(coalesce(p_limit, 24), 1), 50); o integer := greatest(coalesce(p_offset, 0), 0); total integer; good integer; ids text[]; chans integer[]; fits integer[]; used boolean[];
  out text[] := '{}'; outfit integer[] := '{}'; first integer := 1; i integer; k integer; run integer := 0; before integer := -1; ideas text[] := '{}'; one_channel boolean; unfinished boolean; sample text[]; said text; far integer := o + n + 101; by_choice boolean := coalesce(p_sort, 'best') in ('latest', 'oldest', 'views');
begin
  said := public.learn_norm(p_query);
  select x.parts, x.corrected into parsed from public.search_parse(p_query, coalesce(p_typing, false), coalesce(p_exact, false)) x;
  if coalesce(cardinality(parsed.parts), 0) = 0 then return jsonb_build_object('items', '[]'::jsonb, 'total', 0, 'good', 0, 'more', false, 'suggestions', '[]'::jsonb); end if;
  one_channel := exists (select 1 from unnest(parsed.parts) p where cardinality(p.channels) between 1 and 9 or exists (select 1 from public.search_words s where s.word = 'sir:' || p.typed and s.uses >= 10));
  unfinished := coalesce(p_typing, false) and p_query !~ '\s$';

  with m as materialized (select x.* from public.search_match(parsed.parts) x),
  -- After the best group, only the groups that this page can reach are put in order
  tiers as materialized (select fit, c, coalesce(sum(c) over (order by fit desc rows between unbounded preceding and 1 preceding), 0) as above from (select fit, count(*) c from m group by 1) g),
  reach as materialized (select fit, case when by_choice and fit >= 90 then 90 else fit end as grp from tiers where above <= far or (fit >= 90 and by_choice)),
  opened as materialized (select h.clicked_video_id v, 1 + 0.6 * count(distinct h.user_id)::double precision as boost from public.search_history h where public.learn_norm(h.query) = said and h.clicked_video_id is not null
    and h.created_at > now() - interval '90 days' group by 1 having count(distinct h.user_id) >= 3),
  heat as materialized (select m.video_id, m.channel_id, m.published_at, r.grp, coalesce(y.view_count, 0)::double precision as views, greatest(extract(epoch from now() - m.published_at)::double precision / 86400, 0) as age
    from m join reach r on r.fit = m.fit join public.youtube_videos y on y.video_id = m.video_id),
  -- Only as many of a group as this page can show. Views count for each day the video is online ...
  picked as (
    select h.video_id, h.channel_id, g.grp, h.rh * 1.5::double precision as at from (select distinct grp from reach) g cross join lateral (
        select z.*, row_number() over (order by hot desc, z.video_id) rh from (
          -- The second video of a channel counts half, the third a third: many views of one channel do not fill the page
          select y.video_id, y.channel_id, y.hot / row_number() over (partition by y.channel_id order by y.hot desc, y.video_id) as hot from (
            select x.video_id, x.channel_id, sqrt(x.views / (x.age + 20)) * coalesce(p.boost, 1) as hot from heat x left join opened p on p.v = x.video_id where x.grp = g.grp) y
          order by 3 desc, 1 limit far) z) h where not by_choice
    -- ... and every third place belongs to the videos of the last 4 months, the newest two weeks first
    union all select h.video_id, h.channel_id, g.grp, h.rn * 3 - 0.4::double precision from (select distinct grp from reach) g cross join lateral (
        select z.*, row_number() over (order by weeks, daily desc, z.video_id) rn from (
          select y.video_id, y.channel_id, y.weeks, y.daily / row_number() over (partition by y.channel_id, y.weeks order by y.daily desc, y.video_id) as daily from (
            select x.video_id, x.channel_id, floor(x.age / 14) as weeks, sqrt(x.views / (x.age + 3)) as daily from heat x where x.grp = g.grp and x.age <= 120) y
          order by 3, 4 desc, 1 limit far) z) h where not by_choice
    union all select h.video_id, h.channel_id, g.grp, h.nr from (select distinct grp from reach) g cross join lateral (
        select z.*, row_number() over (order by z.rank desc, z.video_id) nr from (select x.video_id, x.channel_id, case p_sort when 'views' then x.views when 'latest' then -x.age else x.age end as rank from heat x where x.grp = g.grp
          order by 3 desc, 1 limit far) z) h where by_choice),
  sorted as (select video_id, grp, dense_rank() over (order by channel_id)::integer ch, row_number() over (order by grp desc, case when one_channel or by_choice then at else greatest(at, 4 * (nth - 1)) end, at, video_id) as place
    -- The second video of a channel stands at place 4 or later, the third at 8 or later: a large channel does not fill the page while others are just as good
    from (select w.*, row_number() over (partition by grp, channel_id order by at, video_id) nth from (select video_id, channel_id, grp, min(at) at from picked group by 1, 2, 3) w) u)
  select (select sum(c) from tiers), (select sum(c) from tiers where fit >= 90), array_agg(video_id order by place), array_agg(ch order by place), array_agg(grp order by place),
      -- 90 of the best group: enough to see which words go with the search
      case when o = 0 and p_typing then array(select z.video_id from m z where z.fit >= (select least(max(fit), 90) from tiers) order by z.fit desc, hashtext(z.video_id) limit 90) end
    into total, good, ids, chans, fits, sample from sorted where place <= far;

  -- Never more than 3 in a row from one channel, as long as an equally good video of another one is near
  k := coalesce(cardinality(ids), 0);
  if k > 0 then
    used := array_fill(false, array[k]);
    while cardinality(out) < least(k, o + n + 1) loop
      while used[first] loop first := first + 1; end loop;
      i := first;
      if run >= 3 and not one_channel and not by_choice then
        while i <= k and i <= first + 100 and (used[i] or chans[i] = before) and fits[i] = fits[first] loop i := i + 1; end loop;
        if i > k or i > first + 100 or fits[i] <> fits[first] or used[i] then i := first; end if;
      end if;
      used[i] := true;
      if chans[i] = before then run := run + 1; else run := 1; before := chans[i]; end if;
      out := out || ids[i]; outfit := outfit || fits[i];
    end loop;
  end if;

  if sample is not null then ideas := public.search_ideas(coalesce(parsed.corrected, p_query), parsed.parts, sample, unfinished); end if;

  return jsonb_build_object('total', coalesce(total, 0), 'good', coalesce(good, 0), 'more', cardinality(out) > o + n, 'corrected', parsed.corrected, 'suggestions', to_jsonb(ideas), 'items', coalesce((
    select jsonb_agg(jsonb_build_object('video_id', v.video_id, 'title', v.title, 'channel_id', v.channel_id, 'published_at', v.published_at, 'description_short', left(v.description_short, 300), 'view_count', v.view_count, 'like_count', v.like_count,
        'duration_seconds', v.duration_seconds, 'is_short', v.is_short, 'subject', v.subject, 'class_level', v.class_level, 'chapter_name_en', v.chapter_name_en, 'playlist_id', v.playlist_id, 'playlist_position', v.playlist_position,
        'medium', s.medium, 'grp', x.g, 'youtube_channels', (select to_jsonb(c) from (select channel_title, channel_handle, channel_avatar, subscriber_count from public.youtube_channels where channel_id = v.channel_id) c)) order by x.k)
    from unnest(out[o + 1 : o + n], outfit[o + 1 : o + n]) with ordinality x(id, g, k) join public.youtube_videos v on v.video_id = x.id join public.video_search s on s.video_id = x.id), '[]'::jsonb));
end $$;
