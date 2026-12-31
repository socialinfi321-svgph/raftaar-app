-- WHEN A TITLE'S NAME AND ITS CHAPTER NUMBER POINT TO TWO CHAPTERS. chapter-by-number-undo.sql takes it back.
-- Runs after class-from-title.sql. One word of a title can be a name of the wrong chapter ("Applications of X" holds X).
-- Another chapter is taken only when both agree: the number in the title is its number in the book, and the title
-- has a word of its name that the first chapter does not have. All of it is read from chapters and chapter_names.

-- 1. The better chapter, or null when the first one stays.
create function public.chapter_by_number(p_norm text, p_chapter smallint, p_playlist text) returns smallint
language sql stable set search_path = '' as $$
  with t as (select ' ' || p_norm || ' ' as n, ' ' || public.learn_sound(p_norm) || ' ' as s, public.learn_number(p_norm) as num),
  found as (
    select o.id from t join public.chapters a on a.id = p_chapter
      join public.chapters o on o.class_level = a.class_level and o.subject = a.subject and o.id <> a.id and t.num = any (o.covers)
    where t.num is not null and not t.num = any (a.covers)
      -- The first chapter's own full name stands in the title, or its playlist counts this way: leave it.
      and not exists (select 1 from public.chapter_names m where m.chapter_id = a.id and m.main
        and (position(' ' || m.norm || ' ' in t.n) > 0 or position(' ' || m.sound || ' ' in t.s) > 0))
      and not exists (select 1 from public.chapter_numbers k where k.place = p_playlist and k.number = t.num and k.chapter_id = a.id)
      and exists (select 1 from public.chapter_names m cross join lateral unnest(string_to_array(m.norm, ' ')) w
        where m.chapter_id = o.id and length(w) >= 5 and position(' ' || w || ' ' in t.n) > 0 and cardinality(public.learn_subjects(w)) = 0
          and not exists (select 1 from public.chapter_names x where x.chapter_id = a.id and position(' ' || w || ' ' in ' ' || x.norm || ' ') > 0)))
  select min(id) from found having count(*) = 1
$$;
revoke all on function public.chapter_by_number(text, smallint, text) from public, anon, authenticated;

-- 2. Reading a video. New videos go through this too.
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
  -- The title's words fit two chapters: its number together with a word of its own decides.
  if g.chapter_id is not null and v.class_level is not null then
    num := public.chapter_by_number(public.learn_norm(v.title), g.chapter_id, v.playlist_id);
    if num is not null then
      select c.id, c.chapter_name_en into g.chapter_id, g.chapter_name_en from public.chapters c where c.id = num;
      g.found_by := 'number';
    end if;
  end if;
  return g;
end $$;

-- 3. The videos that are here already
create table public.chapter_by_number_done (video_id text primary key, old_id smallint, old_name text, new_id smallint); -- for the undo file
alter table public.chapter_by_number_done enable row level security;
revoke all on public.chapter_by_number_done from anon, authenticated;
insert into public.chapter_by_number_done
  select v.video_id, v.chapter_id, v.chapter_name_en, b.id from public.youtube_videos v
    cross join lateral (select public.chapter_by_number(public.learn_norm(v.title), v.chapter_id::smallint, v.playlist_id) id) b
  where v.chapter_id is not null and v.title ~* '(ch|अध्याय|पाठ)' and b.id is not null;
update public.youtube_videos v set chapter_id = c.id, chapter_name_en = c.chapter_name_en
from public.chapter_by_number_done d join public.chapters c on c.id = d.new_id where d.video_id = v.video_id;
