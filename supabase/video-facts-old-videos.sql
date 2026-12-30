-- Run once after video-facts.sql. Reads the videos that are already there; changes none of them.
select public.learn_channel_habits(channel_id) from public.youtube_channels;
select public.fill_video_facts(0);
select public.fill_video_facts(1);
select public.fill_video_facts(2);
select public.fill_video_facts(3);
select public.fill_video_facts(4);
select public.fill_video_facts(5);
select public.fill_video_facts(6);
select public.fill_video_facts(7);
select public.fill_video_facts(8);
select public.fill_video_facts(9);
analyze public.video_facts;
