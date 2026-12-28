-- 1. CHAPTER LIST -------------------------------------------------------------
create table public.chapters (
  id smallint primary key,
  class_level text not null check (class_level in ('9', '10', '11', '12')),
  subject text not null,            -- small letters: physics, history, home science ...
  book text,                        -- only where one subject has several books
  chapter_number smallint not null, -- place in the book; decides which chapter comes next
  covers smallint[] not null,       -- Optics covers book chapters 9 and 10
  chapter_name_en text not null,    -- class 12 science and maths: same spelling as class_12_questions
  chapter_name_hi text not null,
  aliases text[] not null default '{}',
  unique (class_level, subject, chapter_name_en)
);
alter table public.chapters enable row level security;
create policy "chapters: read" on public.chapters for select to anon, authenticated using (true);
revoke all on public.chapters from anon, authenticated;
grant select on public.chapters to anon, authenticated;

-- 2. SPELLING -----------------------------------------------------------------
-- One spelling for one word: small letters, no nukta, long and short vowels the same, no "and / of / ka / ki".
create function public.learn_norm(p text) returns text
language plpgsql immutable parallel safe set search_path = '' as $$
declare t text := replace(replace(lower(normalize(coalesce(p, ''), NFKC)), '(ap)', 'a.p'), 'a.p', ' arithmetic progression ');
begin
  t := regexp_replace(t, '[''’`]s?(?![a-z])|[़‌‍ः]', '', 'g');
  t := regexp_replace(t, '[ङञणनम]्(?=[क-ह])', 'ं', 'g');
  t := translate(t, 'ँीूईऊशषण०१२३४५६७८९', 'ंिुइउससन0123456789');
  t := regexp_replace(t, '[^a-z0-9ऀ-ॣॲ-ॿ]+', ' ', 'g');
  t := regexp_replace(t, '([0-9])([^0-9 ])', '\1 \2', 'g');
  t := regexp_replace(t, '([^0-9 ])([0-9])', '\1 \2', 'g');
  t := regexp_replace(t, '([a-z]{2}[abcdefghjklmnopqrtvwxyz])s(?![a-zऀ-ॿ])', '\1', 'g');
  t := ' ' || replace(t, ' ', '  ') || ' ';
  t := regexp_replace(t, ' (evam|evm|avn|avam|aivam|ewam|aur|or|tatha|tha|and|va|of|the|in|ke|ka|ki|me|mein|mai|main|to|a|an|it|its|their|uske|unke|iske|hai|for|एवं|तथा|और|व|के|का|कि|में|मे|उनके|उसके|इसके|है|हैं|को) ', ' ', 'g');
  return btrim(regexp_replace(t, ' +', ' ', 'g'));
end $$;

-- The sound of a word without its vowels, the same for Hindi and English letters:
-- विद्युत धारा, vidyut dhara and vidhyut dhaara all give "vdyt dr".
create function public.learn_sound(p_norm text) returns text
language plpgsql immutable parallel safe set search_path = '' as $$
declare t text := p_norm;
begin
  t := translate(t, 'कखगघचछजझटठतथडढदधनपफबभमयरलळवसहऋृंऑऒऍऎऐएऔओअआइउािुेैोौॉॅॆॊ्ॐ',
                    'kkggççjjttttddddnppbbnyrllvshrrn');
  t := regexp_replace(t, 'ch+', 'ç', 'g');
  t := replace(replace(replace(t, 'x', 'ks'), 'gy', 'jn'), 'ph', 'p');
  t := regexp_replace(t, '([kgjtdbs])h', '\1', 'g');
  t := translate(t, 'wfqzcmaeiou', 'vpkjkn');
  t := regexp_replace(t, '([a-zç])\1+', '\1', 'g');
  return btrim(regexp_replace(t, ' +', ' ', 'g'));
end $$;

-- 3. EVERY NAME OF EVERY CHAPTER, READY TO COMPARE ------------------------------
create table public.chapter_names (
  chapter_id smallint not null references public.chapters(id) on delete cascade,
  class_level text not null,
  subject text not null,
  norm text not null,
  sound text,                       -- null when too short to be safe
  main boolean not null,            -- true: the chapter's own name, false: another name or a topic
  primary key (class_level, subject, norm, chapter_id)
);
alter table public.chapter_names enable row level security;
revoke all on public.chapter_names from anon, authenticated;

create function public.fill_chapter_names() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.chapter_names where chapter_id = new.id;
  insert into public.chapter_names (chapter_id, class_level, subject, norm, sound, main)
  select new.id, new.class_level, new.subject, n,
         case when length(replace(s, ' ', '')) >= 5 then s end, bool_or(m)
  from (select public.learn_norm(a) n, m from
          (select new.chapter_name_en a, true m union all select new.chapter_name_hi, true
           union all select unnest(new.aliases), false) x) y
  cross join lateral (select public.learn_sound(n) s) z
  where length(n) >= 3
  group by n, s;
  return null;
end $$;
create trigger chapters_names after insert or update on public.chapters
  for each row execute function public.fill_chapter_names();

-- 4. READING A TITLE ----------------------------------------------------------
-- Which subjects does the text name? Empty when it names none.
create function public.learn_subjects(p_norm text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  with t as (select ' ' || regexp_replace(p_norm, '(hindi|english|हिंदि|इंग्लिस) (medium|meadium|मिडियम|माध्यम)', '', 'g') || ' ' s)
  select coalesce(array_agg(v.name), '{}') from t, (values
    ('physics', '{physic,physics,phy,भौतिकि,भौतिक विज्ञान,bhautiki}'::text[]),
    ('chemistry', '{chemistry,chem,che,रसायन विज्ञान,रसायन सास्त्र,रसायनसास्त्र}'::text[]),
    ('biology', '{biology,bio,bology,जिव विज्ञान,जिवविज्ञान,jiv vigyan}'::text[]),
    ('maths', '{math,mathematic,गनित,ganit}'::text[]),
    ('history', '{history,histroy,इतिहास,itihas}'::text[]),
    ('political science', '{political science,poltical science,political,pol sc,pol sci,pol,polity,civic,राजनिति सास्त्र,राजनितिक सास्त्र,राजनितिसास्त्र,राजनितिक विज्ञान}'::text[]),
    ('geography', '{geography,geograpy,geo,भुगोल,bhugol}'::text[]),
    ('economics', '{economic,eco,अर्थसास्त्र,arthshastra,arthashastra}'::text[]),
    ('home science', '{home science,home sc,home,गृहविज्ञान,गृह विज्ञान}'::text[]),
    ('sociology', '{sociology,समाजसास्त्र,समाज सास्त्र}'::text[]),
    ('psychology', '{psychology,मनोविज्ञान}'::text[]),
    ('accountancy', '{accountancy,account,accounting,लेखासास्त्र,लेखांकन}'::text[]),
    ('business studies', '{business studie,business study,bst,व्यवसाय अध्ययन,व्यावसायिक अध्ययन}'::text[]),
    ('entrepreneurship', '{entrepreneurship,ep,उद्यमिता}'::text[]),
    ('disaster management', '{disaster management,आपदा प्रबंधन}'::text[]),
    ('hindi', '{godhuli,varnika,गोधुलि,वर्निका,गद्यखंड,काव्यखंड,गद्य खंड,काव्य खंड,हिंदि,hindi}'::text[]),
    ('sanskrit', '{sanskrit,sanskrt,संस्कृत}'::text[]),
    ('english', '{english,अंग्रेजि,prose,poetry,panorama,rainbow}'::text[])
  ) v(name, words) where exists (select 1 from unnest(v.words) w where position(' ' || w || ' ' in t.s) > 0)
$$;

-- p_found: a chapter was recognised. Then "objective" or "PYQ" in the title still means a lesson of that chapter.
create function public.learn_video_type(p_norm text, p_found boolean) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case
    when not p_found and s ~ ' (interview|topper|tooper|result|routine|admit card|time table|timetable|date sheet|launch|launching|batch|orientation|offer|scholarship|registration|news|update|strategy|roadmap|motivation|announcement|consignment|fee|giveaway|vlog|trailer|teaser|surprise|celebration|podcast|रिजल्ट|रूटिन|रुटिन|टॉपर|इंटरव्यु|बैच|एडमिट कार्ड|छात्रवृत्ति|admission|faculty|dummy|sangram|olympiad|stream|unboxing|exam date|date out|starting date|must watch) '
      and s !~ ' (chapter|अध्याय|objective|subjective|ncert question|one shot|line by line|line line|revision) ' then 'other'
    when not p_found and s ~ ' (संक्षेपन|sankshepan|modal|concord|grammar|vyakaran|vyakran|व्याकरन|tense|preposition|narration|voice|verb|noun|pronoun|adjective|adverb|article|determiner|reported speech|direct indirect speech|sandhi|samas|संधि|समास|कारक|उपसर्ग|प्रत्यय|वर्न विचार|सब्द विचार|लकार|anuvad|अनुवाद|निबंध|nibandh|patra lekhan|पत्र लेखन|letter writing|essay|spoken english|मुहावरे|पर्यायवाचि|विलोम|varnamala|वर्नमाला) ' then 'grammar'
    when s ~ ' (revision|model paper|modal paper|model set|sample paper|test|quiz|marathon|crash course|sent up|sentup|half yearly|quarterly|monthly|terminal|trimasik|trimahi|ramban|rambaan|रामबान|antim prahar|अंतिम प्रहार|tandav|तांडव|question bank|last minute|mock|अर्धवार्सिक|त्रिमासिक|त्रैमासिक|mind map) ' then 'revision'
    when not p_found and s ~ ' (answer key|key|bank|objective|vvi|v v i|guess|gues|important|expected question|pyq|previou year|question paper|questionpaper|paper|formula|question|syllabus|all subject|full syllabus|वस्तुनिस्ठ|प्रस्न|series|complete|full book) ' then 'revision'
    when p_found then 'chapter'
  end
  from (select ' ' || p_norm || ' ' s) x
$$;

create type public.chapter_guess as (chapter_id smallint, chapter_name_en text, video_type text, found_by text);

-- p_part: names inside p_text. Longest name first; a name inside a longer one is not counted
-- ("विद्युत धारा" inside "विद्युत धारा के चुंबकीय प्रभाव").
create function public.find_chapter(p_norm text, p_class text, p_subjects text[]) returns smallint
language plpgsql stable set search_path = '' as $$
declare r record; t text; ids smallint[]; mains smallint[];
begin
  foreach t in array array[' ' || p_norm || ' ', ' ' || public.learn_sound(p_norm) || ' '] loop
    ids := '{}'; mains := '{}';
    for r in
      select k, array_agg(distinct chapter_id) as c, coalesce(array_agg(distinct chapter_id) filter (where main), '{}') as m
      from (select case when t = ' ' || p_norm || ' ' then norm else sound end k, chapter_id, main
            from public.chapter_names
            where class_level = p_class and (p_subjects is null or subject = any (p_subjects))) n
      where position(' ' || k || ' ' in t) > 0
      group by k order by length(k) desc, k
    loop
      if position(' ' || r.k || ' ' in t) > 0 then
        ids := ids || r.c; mains := mains || r.m;
        t := replace(t, ' ' || r.k || ' ', ' # ');
      end if;
    end loop;
    ids := array(select distinct unnest(ids)); mains := array(select distinct unnest(mains));
    if cardinality(ids) = 1 then return ids[1]; end if;
    if cardinality(mains) = 1 then return mains[1]; end if;
    if cardinality(ids) > 1 then return -1; end if; -- two chapters: leave empty
  end loop;
  return null;
end $$;

create function public.guess_chapter(p_title text, p_class text, p_subject text, p_playlist text default null)
returns public.chapter_guess
language plpgsql stable set search_path = '' as $$
declare
  -- "Model Paper Solution" is not the chapter Solutions.
  n text := regexp_replace(public.learn_norm(p_title), '(paper|set|question|ncert|exercise|ex|key|bank|book|exam|math|नोट्स) solution|solution (model|paper|set|question|key)', '\1 \2', 'g');
  pn text := public.learn_norm(p_playlist);
  own text[] := case p_subject when 'science' then '{physics,chemistry,biology,home science}'::text[]
    when 'social science' then '{history,political science,geography,economics,sociology,psychology,disaster management}'::text[]
    else array[p_subject] end;
  named text[] := public.learn_subjects(n);
  subs text[];
  hit smallint; g public.chapter_guess;
begin
  if p_class is not null then
    -- The subject written in the title wins, then the playlist, then the video's own subject.
    subs := case when cardinality(named) > 0 and (p_subject is null or named && own or not named <@ '{hindi,english}') then named
                 when p_subject is not null then own
                 when cardinality(public.learn_subjects(pn)) > 0 then public.learn_subjects(pn) end;
    hit := public.find_chapter(n, p_class, subs);
    -- "Full Chapter Summary in Hindi" is often an English or history lesson.
    if hit is null and subs = '{hindi}' then hit := public.find_chapter(n, p_class, null); end if;
    if hit > 0 then g.found_by := 'title';
    elsif hit is null and pn <> '' then
      hit := public.find_chapter(pn, p_class, coalesce(subs, public.learn_subjects(pn)));
      if hit > 0 then g.found_by := 'playlist'; end if;
    end if;
  end if;
  if hit > 0 then
    select c.id, c.chapter_name_en into g.chapter_id, g.chapter_name_en from public.chapters c where c.id = hit;
  end if;
  g.video_type := public.learn_video_type(n, coalesce(hit > 0, false));
  return g;
end $$;
