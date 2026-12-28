-- Run after video-search.sql. Reads the old videos into the new search tables; no old table is touched.
select public.fill_video_search(0); select public.fill_video_search(1);
select public.fill_video_search(2); select public.fill_video_search(3);
select public.fill_video_search(4); select public.fill_video_search(5);
select public.fill_video_search(6); select public.fill_video_search(7);
select public.fill_video_search(8); select public.fill_video_search(9);
select public.fill_search_words();
analyze public.video_search;
analyze public.search_words;
