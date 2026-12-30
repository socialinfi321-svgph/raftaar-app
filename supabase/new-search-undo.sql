-- Takes away everything new-search.sql added. No video and no student row is touched.
-- The app keeps working: without search_app() it uses search_videos() again.
drop trigger if exists youtube_videos_phrases_new on public.youtube_videos;
drop trigger if exists youtube_videos_phrases_changed on public.youtube_videos;
drop function if exists public.search_me();
drop function if exists public.search_app(text, text, integer, integer, boolean, boolean);
drop function if exists public.search_ideas(text, public.search_part[], text[], boolean);
drop function if exists public.search_match(public.search_part[]);
drop function if exists public.search_parse(text, boolean, boolean);
drop function if exists public.search_alike(text, text);
drop function if exists public.search_together(text[]);
drop type if exists public.search_part;
drop index if exists public.idx_search_history_said;
revoke execute on function public.learn_norm(text) from authenticated;
drop function if exists public.fill_search_phrases();
drop function if exists public.save_search_phrases();
drop function if exists public.title_phrases(text[]);
drop function if exists public.title_tokens(text);
drop table if exists public.search_phrases;
-- The teachers as in video-search.sql. "Ma'am" words that were already added to the helper tables do no harm.
create or replace function public.learn_teachers(p_norm text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(array_agg(distinct m[1]), '{}')
  from regexp_matches(p_norm, '([^ 0-9]{3,}) (?:sir|maam|mam|madam|सर|मैम)(?= |$)', 'g') m
  where m[1] !~ '^(class|classe|disha|online|science|math|physic|chemistry|biology|hindi|english|sanskrit|history|geography|economic|political|polity|civic|sst|all|new|dear|hello|your|our|best|with|from|top|teacher|book|part|day|full|live)$'
$$;
