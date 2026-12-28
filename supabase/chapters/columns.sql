-- 6. NEW COLUMNS ON VIDEOS ------------------------------------------------------
-- Empty at first; the sync (raftaar-sync) does not know them and never overwrites them.
alter table public.youtube_videos
  add column chapter_id smallint references public.chapters(id) on delete set null,
  add column chapter_name_en text,
  add column video_type text check (video_type in ('chapter', 'revision', 'grammar', 'other'));
create index idx_youtube_videos_chapter on public.youtube_videos (chapter_id, published_at desc) where chapter_id is not null;

-- 7. CHAPTER NUMBERS --------------------------------------------------------------
-- "Chapter 4" means different things in old and new books, so a number is trusted only where the
-- titles that do name their chapter agree: 2 or more in the same playlist (all of them), or
-- 5 or more in the same class and subject (95%). Only science and maths: the others have two books,
-- each with its own chapter 1.
create table public.chapter_numbers (
  place text not null,              -- a playlist id, or 'class|subject'
  number smallint not null,
  chapter_id smallint not null references public.chapters(id) on delete cascade,
  primary key (place, number)
);
alter table public.chapter_numbers enable row level security;
revoke all on public.chapter_numbers from anon, authenticated;

-- The one chapter number in a title; null when there is none or more than one.
create function public.learn_number(p_norm text) returns smallint
language sql immutable parallel safe set search_path = '' as $$
  select case when count(distinct m[1]) = 1 and p_norm !~ '(chapter|ch|अध्याय|पाठ) [0-9]{1,2} ([0-9]|से|se |tak|लेकर)'
    then min(m[1])::smallint end
  from regexp_matches(p_norm, '(?:^| )(?:chapter|chap|ch|अध्याय|पाठ) ([0-9]{1,2})(?= |$)', 'g') m
$$;

create function public.refresh_chapter_numbers() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.chapter_numbers where true;
  with t as (
    select v.playlist_id, v.class_level || '|' || c.subject as class_subject, v.chapter_id, public.learn_number(public.learn_norm(v.title)) as num
    from public.youtube_videos v join public.chapters c on c.id = v.chapter_id
    where v.title ~* '(ch|अध्याय|पाठ)' and c.subject in ('physics', 'chemistry', 'biology', 'maths')
  ), places as (
    select playlist_id as place, num, chapter_id, count(*) k, 2 as least, 1.0 as share from t where num is not null and playlist_id is not null group by 1, 2, 3
    union all
    select class_subject, num, chapter_id, count(*), 5, 0.95 from t where num is not null group by 1, 2, 3
  ), best as (
    select *, sum(k) over (partition by place, num) total, row_number() over (partition by place, num order by k desc) r from places
  )
  insert into public.chapter_numbers select place, num, chapter_id from best where r = 1 and total >= least and k >= share * total;
  get diagnostics n = row_count;
  return n;
end $$;

-- 8. EVERY NEW VIDEO IS TAGGED BY ITSELF ------------------------------------------
create function public.tag_video(v public.youtube_videos) returns public.chapter_guess
language plpgsql stable security definer set search_path = '' as $$
declare g public.chapter_guess; n text; num smallint; books text[];
begin
  g := public.guess_chapter(v.title, v.class_level, v.subject, (select title from public.youtube_playlists where playlist_id = v.playlist_id));
  if g.chapter_id is null and g.video_type is distinct from 'other' and g.video_type is distinct from 'grammar' and v.class_level is not null then
    n := public.learn_norm(v.title);
    num := public.learn_number(n);
    if num is not null then
      books := public.learn_subjects(n);
      select c.id, c.chapter_name_en into g.chapter_id, g.chapter_name_en
        from public.chapter_numbers k join public.chapters c on c.id = k.chapter_id
        where k.number = num and n !~ ' commerce ' and c.class_level = v.class_level
          and k.place in (v.playlist_id, v.class_level || '|' || coalesce(case when cardinality(books) = 1 then books[1] end, v.subject))
          and (cardinality(books) = 0 or c.subject = any (books) or books <@ '{hindi,english}')
        order by k.place = v.playlist_id desc limit 1;
      if g.chapter_id is not null then
        g.found_by := 'number'; g.video_type := public.learn_video_type(n, true);
      end if;
    end if;
  end if;
  return g;
end $$;

create function public.tag_video_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare g public.chapter_guess;
begin
  -- The hourly sync sends old videos again to refresh their views: nothing to do for those.
  if tg_op = 'INSERT' and exists (select 1 from public.youtube_videos where video_id = new.video_id) then return new; end if;
  g := public.tag_video(new);
  new.chapter_id := g.chapter_id; new.chapter_name_en := g.chapter_name_en; new.video_type := g.video_type;
  return new;
exception when others then
  return new; -- a title we cannot read must never stop the sync
end $$;
create trigger youtube_videos_tag_new before insert on public.youtube_videos
  for each row execute function public.tag_video_row();
create trigger youtube_videos_tag_changed before update of title, class_level, subject, playlist_id on public.youtube_videos
  for each row when (old.title is distinct from new.title or old.class_level is distinct from new.class_level
    or old.subject is distinct from new.subject or old.playlist_id is distinct from new.playlist_id)
  execute function public.tag_video_row();

-- 9. OLD VIDEOS ---------------------------------------------------------------------
-- Fills only the three new columns, one part (0 to p_parts - 1) at a time.
create function public.tag_old_videos(p_part integer, p_parts integer default 10) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.youtube_videos v set chapter_id = g.chapter_id, chapter_name_en = g.chapter_name_en, video_type = g.video_type
  from (select x.video_id, t.* from public.youtube_videos x cross join lateral public.tag_video(x) t
        where mod(abs(hashtext(x.video_id)::bigint), p_parts) = p_part) g
  where g.video_id = v.video_id and (v.chapter_id is distinct from g.chapter_id or v.video_type is distinct from g.video_type);
  get diagnostics n = row_count;
  return n;
end $$;

-- Only the owner may run these from outside.
revoke execute on function public.refresh_chapter_numbers(), public.tag_old_videos(integer, integer), public.tag_video(public.youtube_videos),
  public.tag_video_row(), public.fill_chapter_names(), public.guess_chapter(text, text, text, text), public.find_chapter(text, text, text[]),
  public.learn_norm(text), public.learn_sound(text), public.learn_subjects(text), public.learn_video_type(text, boolean), public.learn_number(text)
  from public, anon, authenticated;
