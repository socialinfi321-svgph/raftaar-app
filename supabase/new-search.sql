-- NEW SEARCH: videos while typing, suggestions and spelling read from the titles themselves. Run after tests-and-library.sql,
-- then new-search-old-videos.sql once. new-search-undo.sql takes everything back.
-- Adds only. No video, no student row, no old policy or trigger is changed. Two helpers get better:
--   learn_teachers() also knows "Ma'am"; video_search.words gets those teachers.
-- The old search_videos() and search_suggestions() stay for apps that are still open; read_search() stays for Home and the memory.

-- 1. PHRASES OF THE TITLES -------------------------------------------------------------------
-- "one shot", "answer key", "electric charges and fields": 1 to 4 words that stand together in a title, and how they are written.
create table public.search_phrases (
  phrase text primary key,          -- as learn_norm() writes it
  shown text not null,              -- as the titles write it
  uses integer not null
);
alter table public.search_phrases enable row level security;
revoke all on public.search_phrases from anon, authenticated;

-- The words of a title as written, with the part of the title (between | , 🔥 ...) each stands in.
create function public.title_tokens(p_title text) returns table (part integer, o integer, raw text)
language sql immutable parallel safe set search_path = '' as $$
  select p.n::integer, t.o::integer, t.raw
  from regexp_split_to_table(regexp_replace(lower(normalize(coalesce(p_title, ''), NFKC)), '[^a-z0-9ऀ-ॿ''’‘ .&+-]|।| - ', '|', 'g'), '\|') with ordinality p(x, n)
  cross join lateral regexp_split_to_table(btrim(regexp_replace(p.x, '[ .&+-]+', ' ', 'g')), ' ') with ordinality t(raw, o)
  where t.raw <> ''
$$;

-- The phrases of some titles. A word that says nothing ("and", "के") is only shown inside a phrase.
create function public.title_phrases(p_titles text[]) returns table (title_no integer, phrase text, shown text)
language sql immutable set search_path = '' as $$
  with tok as materialized (select i::integer no, t.* from unnest(p_titles) with ordinality x(title, i) cross join lateral public.title_tokens(x.title) t),
  norm as materialized (select raw, public.learn_norm(raw) n from (select distinct raw from tok) d),
  seg as (select t.no, t.part, array_agg(t.raw order by t.o) raws, array_agg(m.n order by t.o) filter (where m.n <> '') ns, array_agg(t.o order by t.o) filter (where m.n <> '') os
    from tok t join norm m using (raw) group by 1, 2)
  select distinct s.no, p.phrase, array_to_string(s.raws[s.os[i] : s.os[i + l]], ' ') from seg s cross join lateral generate_series(1, cardinality(s.ns)) i cross join generate_series(0, 3) l
    cross join lateral (select array_to_string(s.ns[i : i + l], ' ') phrase) p
  where i + l <= cardinality(s.ns) and length(p.phrase) between 2 and 60
$$;

create function public.save_search_phrases() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(new.is_short, false) then
    insert into public.search_phrases as s select phrase, min(shown), 1 from public.title_phrases(array[new.title]) group by 1 order by 1
      on conflict (phrase) do update set uses = s.uses + 1;
  end if;
  return null;
exception when others then
  return null; -- must never stop the sync
end $$;
create trigger youtube_videos_phrases_new after insert on public.youtube_videos for each row execute function public.save_search_phrases();
create trigger youtube_videos_phrases_changed after update of title on public.youtube_videos for each row
  when (old.title is distinct from new.title) execute function public.save_search_phrases();

-- For the videos that are already there. Phrases of one single title (names, typing errors) are left out.
create function public.fill_search_phrases() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.search_phrases where true;
  insert into public.search_phrases
    select phrase, mode() within group (order by shown), count(*) from public.title_phrases(array(select title from public.youtube_videos where not coalesce(is_short, false))) group by 1 having count(*) >= 2;
  get diagnostics n = row_count;
  return n;
end $$;

-- 2. TEACHERS: "Shalini Ma'am" too ------------------------------------------------------------
create or replace function public.learn_teachers(p_norm text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(array_agg(distinct m[1]), '{}')
  from regexp_matches(p_norm, '([^ 0-9]{3,}) (?:sir|maam|ma am|mam|madam|सर|मैम|मैडम)(?= |$)', 'g') m
  where m[1] !~ '^(class|classe|disha|online|science|math|physic|chemistry|biology|hindi|english|sanskrit|history|geography|economic|political|polity|civic|sst|all|new|dear|hello|your|our|best|with|from|top|teacher|book|part|day|full|live)$'
$$;

-- 3. WHAT WAS TYPED ---------------------------------------------------------------------------
-- One part for every word (or "class 12", "chapter 2").
create type public.search_part as (
  typed text, kind text,            -- word, class, number
  weight real,                      -- a rare word counts much, "bihar" almost nothing
  exact text[], near text[],        -- the word; the same word in other letters or the other language
  starts text,                      -- the word is not finished: anything that begins so
  channels text[], chapters smallint[], subjects text[],
  value text);

-- How often these words stand together in one video.
create function public.search_together(p_words text[]) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from (select 1 from public.video_search where words @> p_words and playable and not is_short limit 500) x
$$;

-- Letters in common, also with the beginning of a longer word.
create function public.search_alike(p_word text, p_typed text) returns real
language sql immutable parallel safe set search_path = '' as $$
  select greatest(extensions.similarity(p_word, p_typed), extensions.similarity(left(p_word, length(p_typed)), p_typed) * 0.95, extensions.similarity(left(p_word, length(p_typed) + 1), p_typed) * 0.95)::real
$$;

create function public.search_parse(p_query text, p_typing boolean, p_exact boolean, out parts public.search_part[], out corrected text)
language plpgsql stable security definer set search_path = '' as $$
declare
  raws text[]; norms text[] := '{}'; froms integer[] := '{}'; shown text[]; q text; t text; r record; i integer; j integer; k integer; n integer; total real;
  cls text; num text; solid text[]; w text; best record; mine integer; p public.search_part; changed boolean := false; unfinished boolean; key text; loose_key text; company text[]; skip boolean[]; chan_ids text[]; chan_names text[]; chan_firsts text[];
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
      mine := coalesce(mine, 0);
      continue when mine >= 1000;
      -- With company only videos that hold both count
      if cardinality(company) > 0 and mine > 0 then mine := public.search_together(company || w); end if;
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
      if best.word is not null and (mine = 0 or (best.uses >= 50 * mine and best.alike >= 0.6)) then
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
          and ((s.word ~ '[ऀ-ॿ]') <> (w ~ '[ऀ-ॿ]') or extensions.similarity(s.word, w) >= 0.3) order by s.uses desc limit 12);
      end if;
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
end $$;

-- 4. EVERY VIDEO THAT MATCHES ---------------------------------------------------------------------
-- fit: 100 = all words in title or channel (98: not next to each other), 95 = with an unfinished word, 90 = all words, some only in the playlist,
-- 80 = the same chapter without the word, below: the share of the words, rare ones counting more.
create function public.search_match(p_parts public.search_part[]) returns table (video_id text, fit integer, channel_id text, published_at timestamptz)
language plpgsql stable security definer rows 6000 set search_path = '' set enable_seqscan = on as $$
declare anchors text[] := '{}'; chans text[] := '{}'; chaps smallint[] := '{}'; classes text[] := '{}'; topic text; topics integer; total real; rest real; r record; subject text[]; x text; share text := '0'; low text := ''; n integer := 0; found text[]; begins text[] := '{}';
begin
  if coalesce(cardinality(p_parts), 0) = 0 then return; end if;
  select sum(weight), string_agg(typed, ' ') filter (where kind = 'word' and weight >= 0.6), count(*) filter (where kind = 'word' and weight >= 0.6) into total, topic, topics from unnest(p_parts);
  rest := total;
  for r in select * from unnest(p_parts) with ordinality order by weight desc, ordinality loop
    -- How well one video fits this word
    x := case r.kind
      when 'class' then format('case when c.class_level = %1$L or (c.class_level is null and (c.t like %2$L or c.t like %3$L)) then 1.0 else 0 end', r.value, '% ' || r.value || ' th %', '% class ' || r.value || ' %')
      when 'number' then format('case when c.words && %L::text[] then 1.0 else 0 end', r.exact)
      else format('case when c.t like %L then 1.0', '% ' || r.typed || ' %')
        || case when cardinality(r.channels) > 0 then format(' when c.channel_id = any (%L::text[]) then 1.0', r.channels) else '' end
        || case when r.value is not null then format(' when c.t like %L then 1.0', '% ' || r.value || ' %') else '' end
        || case when cardinality(r.near) > 0 then format(' when c.words && %1$L::text[] and c.t like any (%2$L::text[]) then 0.95', r.near, array(select '% ' || w || ' %' from unnest(r.near) w)) else '' end
        || case when r.starts is not null then format(' when c.t like %L then 0.9', '% ' || r.starts || '%') else '' end
        || case when cardinality(r.subjects) > 0 then format(' when c.subjects && %L::text[] then 0.8', r.subjects) else '' end
        || format(' when c.words && %L::text[] then 0.75', r.exact || coalesce(r.near, '{}'))
        || case when cardinality(r.chapters) > 0 then format(' when c.chapter_id = any (%L::smallint[]) then 0.7', r.chapters) else '' end || ' else 0 end' end;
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

  -- Comparing lists of words row by row is slow, the index has them. Only half-written short words need all titles.
  perform set_config('enable_seqscan', case when cardinality(begins) > 0 then 'on' else 'off' end, true);
  return query execute format($q$
    select d.video_id, case
        when d.low >= 0.95 then case when %s < 2 or d.t like %L then 100 else 98 end
        when d.low >= 0.9 then 95 when d.low > 0.7 then 90 when d.low > 0 then 80
        else 5 * floor(d.share * 16)::integer end, d.channel_id, d.published_at
    from (select c.video_id, c.t, c.channel_id, c.published_at, (%s) / %s as share, %s as low from (
      select c.video_id, c.t, c.channel_id, c.published_at, %s from (
        select s.video_id, ' ' || s.title || ' ' as t, s.words, s.channel_id, s.class_level, s.chapter_id, s.subjects, s.published_at
        from public.video_search s where s.playable and not s.is_short and (%s) offset 0) c offset 0) c offset 0) d
    where d.share >= 0.34$q$, topics, '% ' || topic || ' %', share, total, x, low, concat_ws(' or ', nullif(array_to_string(begins, ' or '), ''), case when cardinality(subject) > 0 then format('s.subjects && %1$L::text[] or s.title like %2$L', subject, '%' || p_parts[1].typed || '%') end, -- the cheapest question first
      case when cardinality(anchors) > 0 then format('s.words && %L::text[]', anchors) end, case when cardinality(chans) > 0 then format('s.channel_id = any (%L::text[])', chans) end,
      case when cardinality(chaps) > 0 then format('s.chapter_id = any (%L::smallint[])', chaps) end, case when cardinality(classes) > 0 then format('s.class_level = any (%L::text[]) or s.class_level is null', classes) end));
end $$;

-- 5. SUGGESTIONS, read from the titles that match ------------------------------------------------------
create function public.search_ideas(p_typed text, p_parts public.search_part[], p_ids text[], p_unfinished boolean) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare said text; last public.search_part; stem text; ends text[]; own text[]; out text[]; r record; n integer := cardinality(p_ids); total real; has_class boolean; has_number boolean; channel_named boolean; latin boolean; key text; seen text[] := '{}';
  phrases text[] := '{}'; classes text[] := '{}'; names text[] := '{}'; teachers text[] := '{}'; numbers text[] := '{}'; with_class text;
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

  -- An unfinished word is finished first, as the titles have it
  ends := array[said];
  if p_unfinished and last.starts is not null then
    ends := array(select case when x.w = last.typed and coalesce(s.shown, '') not like substring(said from '\S+$') || '%' then said else regexp_replace(said, '\S+$', '') || coalesce(s.shown, x.w) end from (
        select w, count(distinct v.video_id) c from public.video_search v, unnest(string_to_array(v.title, ' ')) w where v.video_id = any (p_ids)
          and (w like last.starts || '%' and (length(w) >= 2 or length(last.typed) >= 2) or w = any (last.near) and w !~ '[ऀ-ॿ]' = latin) and not (w in ('class', 'th') and has_class)
          group by 1 order by 2 desc limit 4) x
      left join public.search_phrases s on s.phrase = x.w where x.c >= greatest(1, n / 25) order by x.c desc);
    if cardinality(ends) = 0 then ends := array[said]; end if;
    own := own || string_to_array(public.learn_norm(regexp_replace(ends[1], '^.*\s', '')), ' ');
  end if;
  stem := ends[1];

  for r in
    with v as materialized (select s.video_id, s.channel_id, s.class_level, s.title, s.words, s.subjects from public.video_search s where s.video_id = any (p_ids)),
    grams as (
      select v.video_id, x.phrase from (select v.video_id, string_to_array(v.title, ' ') ta from v) v cross join lateral generate_series(1, cardinality(v.ta)) i cross join generate_series(0, 3) l
        cross join lateral (select v.ta[i : i + l] as part) y cross join lateral (select array_to_string(y.part, ' ') phrase) x
      where i + l <= cardinality(v.ta) and not y.part && own),
    counted as materialized (select phrase, least(count(*), n)::integer c from grams group by 1 having count(*) >= case when n >= 6 then 2 else 1 end order by 2 desc limit 500),
    -- Not a piece of a sentence: it stands so in at least 3 titles, and does not begin or end with a word that nearly every title has
    known as materialized (select c.phrase, c.c, p.shown, ln(1 + total / greatest(p.uses, c.c)) rare from counted c join public.search_phrases p on p.phrase = c.phrase
        left join public.search_phrases a on a.phrase = split_part(c.phrase, ' ', 1) left join public.search_phrases z on z.phrase = split_part(c.phrase, ' ', -1)
      where p.uses >= case when c.phrase ~ ' ' or length(c.phrase) >= 5 then 3 else 30 end and length(c.phrase) >= 3 and c.phrase not in ('shot', 'medium') and c.phrase !~ '^[0-9 ]+$' and (not latin or c.phrase !~ '[ऀ-ॿ]')
        and total / greatest(coalesce(z.uses, 1), 1) > 3 and total / greatest(coalesce(a.uses, 1), 1) > 3
        and c.phrase !~ '(^| )(class|कक्सा|th|part|lecture|lec|day|live|top|by|sir|mam|maam|ma|am|shorts|you|your|i|we|is|are|not|no|do|one|how|this|that|with|why|what|when|who|which|from|his|her|my|more|short|will|can|if|on|at|be|have|has|he|she|they|about|after|before|kaise|kya|kyu|ye|se|par|ho|sabhi|sab|ab|ek|apna|all|full|new)$' and c.phrase !~ '^(th|ma|am|sir|mam|maam|by|you|your|i|we|is|are|not|no|do|shot|how|this|that|with|why|what|when|who|which|from|his|her|my|more|short|will|can|if|on|at|be|have|has|he|she|they|about|after|before|kaise|kya|kyu|ye|se|par|ho|sabhi|sab|ab|ek|apna|[0-9]+) '
        and c.phrase !~ '(^| )(class|कक्सा|chapter|अध्याय) ' and c.phrase !~ '(^| )[0-9]{1,2}$'),
    -- "one shot", not "shot": a part of a longer phrase that is just as common is left out
    sirs as materialized (select coalesce(array_agg(distinct substr(w, 5)), '{}') a from v, unnest(v.words) w where w like 'sir:%'),
    best as materialized (select k.* from known k where not string_to_array(k.phrase, ' ') && (select a from sirs) and k.phrase !~ ' by ' order by c * least(rare, 1.6) desc limit 70),
    whole as (select a.* from best a where not exists (select 1 from best b where b.phrase <> a.phrase and position(' ' || a.phrase || ' ' in ' ' || b.phrase || ' ') > 0 and b.c >= 0.7 * a.c and length(b.shown) <= 34)
      and not case when a.c > 0.5 * n and a.phrase !~ ' ' then cardinality(public.learn_subjects(a.phrase)) > 0 else false end),
    names as (
      select 'teacher' kind, 'by ' || initcap(substr(w, 5)) || case when bool_or(v.title ~ (substr(w, 5) || ' (maam|ma am|mam|madam|मैम|मैडम)( |$)')) then ' Ma''am' else ' Sir' end as shown, count(*)::integer c, substr(w, 5) as phrase
        from v, unnest(v.words) w where w like 'sir:%' and not substr(w, 5) = any (own) and (not latin or w !~ '[ऀ-ॿ]') group by w
      union all select 'channel', case when public.coaching(c.channel_title) = 'Physics Wallah' then 'PW' else regexp_replace(public.coaching(c.channel_title), '^bihar board ', '', 'i') end, count(*)::integer, public.learn_norm(public.coaching(c.channel_title))
        from v join public.youtube_channels c on c.channel_id = v.channel_id where not channel_named group by public.coaching(c.channel_title)
      union all select 'class', 'class ' || v.class_level, count(*)::integer, 'class ' || v.class_level from v where v.class_level is not null and not has_class group by v.class_level
      union all (select 'number', concat_ws(' ', case when not s1 = any (select unnest(subjects) from unnest(p_parts)) then s1 end, 'chapter ' || substr(w, 4)), count(*)::integer, w
        from (select v.words, coalesce(v.subjects[1], '') s1 from v) v, unnest(v.words) w where w like 'ch:%' and not has_number group by w, s1 having count(*) >= case when stem ~ '(^| )chapter$' then 2 else greatest(2, n / 4) end order by 3 desc limit case when stem ~ '(^| )chapter$' then 4 else 1 end))
    select * from (
      (select 'phrase' as kind, w.shown, w.c, w.phrase, w.c * least(w.rare, 1.6) as score from whole w where length(w.shown) <= 40 order by 5 desc limit 25)
      union all (select x.kind, x.shown, x.c, x.phrase, x.c::double precision from names x where x.c >= case when x.kind = 'teacher' then greatest(1, n / 60) else greatest(1, n / 40) end)) y
    order by score desc
  loop
    if r.kind = 'class' then classes := classes || r.shown;
    elsif r.kind = 'channel' then names := names || r.shown;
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
      union all select x, 't', o * 5.0 + 1.3 from unnest(teachers[1:2]) with ordinality u(x, o)) z where x is not null order by at) || ends[2:3];
  return array(select x from (select x, min(o) o from unnest(out) with ordinality u(x, o) where x <> said and x is not null group by x) z order by o limit 10);
end $$;

-- 6. ONE ANSWER FOR THE SEARCH PAGE. The same for every student, so it may be kept for some minutes. -----------
-- Saving a search fills this index in the student's name, so the student must be allowed to use learn_norm(). It only cleans a text.
grant execute on function public.learn_norm(text) to authenticated;
create index idx_search_history_said on public.search_history (public.learn_norm(query), created_at);

create function public.search_app(p_query text, p_sort text default 'best', p_limit integer default 24, p_offset integer default 0, p_typing boolean default false, p_exact boolean default false) returns jsonb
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
        select z.*, row_number() over (order by hot desc, z.video_id) rh from (select x.video_id, x.channel_id, x.views / (x.age + 20) * coalesce(p.boost, 1) as hot from heat x left join opened p on p.v = x.video_id where x.grp = g.grp
          order by 3 desc, 1 limit far) z) h where not by_choice
    -- ... and every third place belongs to the videos of the last 4 months, the newest two weeks first
    union all select h.video_id, h.channel_id, g.grp, h.rn * 3 - 0.4::double precision from (select distinct grp from reach) g cross join lateral (
        select z.*, row_number() over (order by weeks, daily desc, z.video_id) rn from (select x.video_id, x.channel_id, floor(x.age / 14) as weeks, x.views / (x.age + 3) as daily from heat x where x.grp = g.grp and x.age <= 120
          order by 3, 4 desc, 1 limit far) z) h where not by_choice
    union all select h.video_id, h.channel_id, g.grp, h.nr from (select distinct grp from reach) g cross join lateral (
        select z.*, row_number() over (order by z.rank desc, z.video_id) nr from (select x.video_id, x.channel_id, case p_sort when 'views' then x.views when 'latest' then -x.age else x.age end as rank from heat x where x.grp = g.grp
          order by 3 desc, 1 limit far) z) h where by_choice),
  sorted as (select video_id, grp, dense_rank() over (order by channel_id)::integer ch, row_number() over (order by grp desc, at, video_id) as place
    from (select video_id, channel_id, grp, min(at) at from picked group by 1, 2, 3) u)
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

-- 7. WHAT BELONGS TO ONE STUDENT: never kept anywhere but on the student's own phone ------------------------
create function public.search_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'class', (select class_level from public.student_classes((select auth.uid())) limit 1),
    'medium', public.student_medium((select auth.uid())),
    'recent', coalesce((select jsonb_agg(q order by at desc) from (select min(query) q, max(created_at) at from public.search_history where user_id = (select auth.uid()) group by lower(btrim(query)) order by 2 desc limit 30) x), '[]'::jsonb))
$$;

revoke all on function public.title_tokens(text), public.title_phrases(text[]), public.save_search_phrases(), public.fill_search_phrases(), public.search_together(text[]), public.search_alike(text, text),
  public.search_parse(text, boolean, boolean), public.search_match(public.search_part[]), public.search_ideas(text, public.search_part[], text[], boolean),
  public.search_app(text, text, integer, integer, boolean, boolean), public.search_me() from public, anon, authenticated;
grant execute on function public.search_app(text, text, integer, integer, boolean, boolean) to authenticated, service_role;
grant execute on function public.search_me() to authenticated;
