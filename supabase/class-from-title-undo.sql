-- Takes class-from-title.sql back: only what it filled is emptied again.
update public.youtube_videos v set chapter_id = null, chapter_name_en = null, video_type = d.video_type
from public.class_from_title_done d where d.video_id = v.video_id and v.class_level is null;
drop table public.class_from_title_done;

create or replace function public.tag_video(v public.youtube_videos) returns public.chapter_guess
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
drop function public.learn_class(text);
