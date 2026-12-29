-- Run once after new-search.sql: reads the titles of the videos that are already there. Only the two helper tables are filled.
update public.video_search s set words = array(select distinct w from unnest(s.words || array(select 'sir:' || t from unnest(public.learn_teachers(s.title)) t)) w)
  where ' ' || s.title || ' ' ~ ' (ma am|मैडम) ';
insert into public.search_words
  select w, x.s, public.learn_loose(x.s), k from (select w, count(*)::integer k from public.video_search, unnest(words) w where w like 'sir:%' group by 1) a
    cross join lateral (select public.learn_sound(split_part(w, ':', 2)) s) x
  on conflict (word) do update set uses = excluded.uses;
select public.fill_search_phrases(); -- about 20 seconds
analyze public.search_phrases;
