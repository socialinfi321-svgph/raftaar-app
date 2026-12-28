-- Run after video-chapters.sql. Fills the three new columns of the old videos; nothing else is touched.
-- One line at a time (each about 10 to 20 seconds).
select public.tag_old_videos(0); select public.tag_old_videos(1);
select public.tag_old_videos(2); select public.tag_old_videos(3);
select public.tag_old_videos(4); select public.tag_old_videos(5);
select public.tag_old_videos(6); select public.tag_old_videos(7);
select public.tag_old_videos(8); select public.tag_old_videos(9);

-- Learn which chapter numbers can be trusted, then read once more the titles that give only a number.
select public.refresh_chapter_numbers();
update public.youtube_videos v set chapter_id = g.chapter_id, chapter_name_en = g.chapter_name_en, video_type = g.video_type
from (select x.video_id, t.* from public.youtube_videos x cross join lateral public.tag_video(x) t
      where x.chapter_id is null and x.class_level is not null and x.title ~* '(ch|अध्याय|पाठ)') g
where g.video_id = v.video_id and g.found_by = 'number';
