-- NIGHT JOB, run only after a separate "haan". Every night at 1:15 (India) it removes "was shown" lines older than 35 days.
-- Nothing else is removed: searches, watched videos and tests stay.
select cron.schedule('learnix-feed-cleanup', '45 19 * * *', $$delete from public.feed_shown where shown_at < now() - interval '35 days'$$);
-- To stop it: select cron.unschedule('learnix-feed-cleanup');
