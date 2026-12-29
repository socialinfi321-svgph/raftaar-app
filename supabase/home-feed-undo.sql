-- Takes away everything home-feed.sql added. Searches, watched videos and tests are not touched.
-- If home-feed-night.sql was run, first: select cron.unschedule('learnix-feed-cleanup');
create or replace function public.clear_my_history()
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then return; end if;
  delete from public.search_history where user_id = v_user;
  delete from public.watch_history where user_id = v_user;
  delete from public.user_learning where user_id = v_user and last_test_at is null;
  update public.user_learning set interest = 0, signals = 0, interest_at = now() where user_id = v_user;
  -- Marks stay in test_answers, but only newer answers count as weak chapters from now on.
  insert into public.student_memory (user_id, cleared_at) values (v_user, now())
    on conflict (user_id) do update set hindi = 0, english = 0, cleared_at = now();
end $$;

drop function if exists public.get_home_feed(integer, text[], text, text), public.mark_feed_shown(text[]), public.set_my_class(text), public.feed_fade(timestamptz),
  public.feed_draw(text[], text[], text[], smallint[], integer, text[], text, text);
drop index if exists public.idx_feed_subject, public.idx_feed_class, public.idx_feed_chapter;
drop type if exists public.feed_video;
drop table if exists public.feed_shown;
