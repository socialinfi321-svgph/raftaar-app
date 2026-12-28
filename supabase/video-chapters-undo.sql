-- Takes away everything video-chapters.sql added, and nothing else.
drop trigger if exists youtube_videos_tag_new on public.youtube_videos;
drop trigger if exists youtube_videos_tag_changed on public.youtube_videos;
drop function if exists public.tag_old_videos(integer, integer), public.tag_video_row(), public.tag_video(public.youtube_videos), public.refresh_chapter_numbers();
alter table public.youtube_videos drop column if exists chapter_id, drop column if exists chapter_name_en, drop column if exists video_type;
drop function if exists public.guess_chapter(text, text, text, text), public.find_chapter(text, text, text[]);
drop table if exists public.chapter_numbers, public.chapter_names, public.chapters;
drop type if exists public.chapter_guess;
drop function if exists public.fill_chapter_names(), public.learn_norm(text), public.learn_sound(text), public.learn_subjects(text), public.learn_video_type(text, boolean), public.learn_number(text);
