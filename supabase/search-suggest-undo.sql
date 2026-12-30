-- Takes away what search-suggest.sql added. The app then asks search_app() again.
drop function if exists public.search_suggest(text);
