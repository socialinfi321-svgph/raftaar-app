-- THE CHAPTER OF VIDEOS THAT CAME WITHOUT A CLASS. class-from-title-undo.sql takes it back.
-- Without a class no chapter was looked for, so watching such a video never offered a test.
-- class_level and subject stay as raftaar-sync wrote them; only the empty chapter columns are filled.

-- 1. The class a title names ("Class 12", "12th", "कक्षा 12"). Null when it names none or several.
create function public.learn_class(p_norm text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case when count(distinct k) = 1 then min(k) end from (
    select (regexp_matches(' ' || p_norm || ' ', ' (?:class|clas|kaksha|std|standard|कक्सा|क्लास) (9|10|11|12)(?= )', 'g'))[1] k
    union all select (regexp_matches(' ' || p_norm || ' ', ' (9|10|11|12) (?:th|class|विं|वि)(?= )', 'g'))[1]) x
$$;
revoke all on function public.learn_class(text) from public, anon, authenticated;

-- 2. Reading a video, now also without a class. New videos go through this too.
create or replace function public.tag_video(v public.youtube_videos) returns public.chapter_guess
language plpgsql stable security definer set search_path = '' as $$
declare g public.chapter_guess; n text; num smallint; books text[];
begin
  -- A video that came without its class: the title often names it. The column itself is left as the sync wrote it.
  if v.class_level is null then v.class_level := public.learn_class(public.learn_norm(v.title)); end if;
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

-- 3. The videos that are here already
create table public.class_from_title_done (video_id text primary key, video_type text); -- what was filled, for the undo file
alter table public.class_from_title_done enable row level security;
revoke all on public.class_from_title_done from anon, authenticated;
with found as (
  select x.video_id, x.video_type as before, t.* from public.youtube_videos x cross join lateral public.tag_video(x) t
  where x.class_level is null and x.chapter_id is null and public.learn_class(public.learn_norm(x.title)) is not null
), kept as (
  insert into public.class_from_title_done select f.video_id, f.before from found f where f.chapter_id is not null returning video_id
)
update public.youtube_videos v set chapter_id = f.chapter_id, chapter_name_en = f.chapter_name_en, video_type = f.video_type
from found f where f.video_id = v.video_id and f.chapter_id is not null;
