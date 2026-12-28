-- Takes away everything video-search.sql added, and nothing else. (pg_trgm stays; it does nothing by itself.)
-- If student-memory.sql was run, run student-memory-undo.sql before this file: record_watch reads video_search.
-- To take away the chapters too, run this first and then video-chapters-undo.sql.
drop trigger if exists youtube_videos_words_new on public.youtube_videos;
drop trigger if exists youtube_videos_words_changed on public.youtube_videos;
drop function if exists public.search_videos(text, text, integer, integer), public.search_suggestions(text), public.student_medium(uuid), public.read_search(text),
  public.fill_video_search(integer, integer), public.fill_search_words(), public.save_video_words(), public.video_words(public.youtube_videos);
drop type if exists public.search_meaning;
drop table if exists public.video_search, public.search_words, public.hindi_words;
drop function if exists public.learn_loose(text), public.learn_teachers(text), public.video_medium(text, text, text, text), public.is_hindi(text), public.said_medium(text);
