-- Made by supabase/chapters/build.mjs. Change the lists there, not here.
-- Adds only: no old column, row, policy or trigger is changed.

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

-- 5. THE LIST -----------------------------------------------------------------
insert into public.chapters (id, class_level, subject, book, chapter_number, covers, chapter_name_en, chapter_name_hi, aliases) values
(1, '12', 'physics', null, 1, '{1,2}', 'ELECTROSTATICS', 'स्थिर वैद्युतिकी', array['electrostatic', 'electric charge and field', 'electric charges and electric field', 'electric charge', 'electric field', 'electric potential and capacitance', 'electrostatic potential and capacitance', 'electric potential', 'capacitance', 'capacitor', 'coulomb law', 'gauss law', 'gauss theorem', 'electric dipole', 'electric flux', 'वैद्युत आवेश तथा क्षेत्र', 'विद्युत आवेश तथा क्षेत्र', 'वैधुत आवेश तथा क्षेत्र', 'विद्युत आवेश', 'वैद्युत आवेश', 'विद्युत क्षेत्र', 'वैद्युत क्षेत्र', 'स्थिर वैद्युत विभव तथा धारिता', 'वैद्युत विभव तथा धारिता', 'विद्युत विभव एवं धारिता', 'विद्युत विभव', 'वैद्युत विभव', 'धारिता', 'संधारित्र', 'कूलाम का नियम', 'गाउस का नियम', 'गॉस का प्रमेय', 'स्थिर विद्युत', 'vidyut aavesh', 'vidhut avesh', 'sandharitra', 'dharita']::text[]),
(2, '12', 'physics', null, 3, '{3}', 'CURRENT ELECTRICITY', 'विद्युत धारा', array['electric current', 'current electricity', 'kirchhoff law', 'ohm law', 'wheatstone bridge', 'potentiometer', 'meter bridge', 'विधुत धारा', 'वैद्युत धारा', 'किरचॉफ का नियम', 'ओम का नियम', 'व्हीटस्टोन ब्रिज', 'विभवमापी', 'धारा विद्युत']::text[]),
(3, '12', 'physics', null, 4, '{4,5}', 'Magnetic Effect of Current and magnetism', 'विद्युत धारा का चुंबकीय प्रभाव एवं चुंबकत्व', array['moving charges and magnetism', 'moving charge and magnetism', 'magnetism and matter', 'magnetic effect of current', 'magnetic effect of electric current', 'magnetism', 'magnetic field', 'biot savart law', 'ampere circuital law', 'cyclotron', 'galvanometer', 'गतिमान आवेश और चुंबकत्व', 'चुंबकत्व एवं द्रव्य', 'चुंबकत्व', 'चुम्बकत्व', 'विद्युत धारा के चुंबकीय प्रभाव', 'धारा का चुंबकीय प्रभाव', 'चुंबकीय प्रभाव', 'चुंबकीय क्षेत्र', 'बायो सावर्ट नियम', 'साइक्लोट्रॉन', 'गैल्वेनोमीटर', 'chumbakatva']::text[]),
(4, '12', 'physics', null, 6, '{6,7}', 'Electromagnetic Induction and Alternating Current', 'वैद्युतचुंबकीय प्रेरण तथा प्रत्यावर्ती धारा', array['electromagnetic induction', 'electro magnetic induction', 'emi', 'alternating current', 'transformer', 'faraday law', 'lenz law', 'ac generator', 'विद्युत चुंबकीय प्रेरण', 'वैद्युत चुंबकीय प्रेरण', 'विद्युतचुंबकीय प्रेरण', 'प्रत्यावर्ती धारा', 'ट्रांसफार्मर', 'लेंज का नियम', 'pratyavarti dhara']::text[]),
(5, '12', 'physics', null, 8, '{8}', 'Electromagnetic Waves', 'वैद्युतचुंबकीय तरंगें', array['electromagnetic wave', 'electro magnetic wave', 'em wave', 'विद्युत चुंबकीय तरंगे', 'वैद्युत चुंबकीय तरंग', 'विद्युत चुंबकीय तरंग', 'विद्युतचुंबकीय तरंगें', 'displacement current']::text[]),
(6, '12', 'physics', null, 9, '{9,10}', 'Optics', 'प्रकाशिकी', array['ray optics', 'ray optics and optical instruments', 'wave optics', 'optical instrument', 'optics', 'lens maker formula', 'prism', 'total internal reflection', 'interference of light', 'diffraction', 'polarisation', 'polarization', 'young double slit', 'huygens principle', 'किरण प्रकाशिकी', 'किरण प्रकाशिकी एवं प्रकाशिक यंत्र', 'तरंग प्रकाशिकी', 'प्रकाशिक यंत्र', 'प्रकाश का व्यतिकरण', 'प्रकाश का विवर्तन', 'प्रिज्म', 'सूक्ष्मदर्शी', 'दूरबीन', 'prakashiki', 'kiran prakashiki', 'tarang prakashiki', 'प्रकाश का अपवर्तन', 'प्रकाश का परावर्तन']::text[]),
(7, '12', 'physics', null, 11, '{11}', 'Dual Nature of Matter and Radiation', 'द्रव्य तथा विकिरण की द्वैत प्रकृति', array['dual nature of radiation and matter', 'dual nature', 'photoelectric effect', 'photo electric effect', 'विकिरण तथा द्रव्य की द्वैत प्रकृति', 'द्वैत प्रकृति', 'प्रकाश विद्युत प्रभाव', 'dvait prakriti']::text[]),
(8, '12', 'physics', null, 12, '{12,13}', 'Atoms and Nuclei', 'परमाणु तथा नाभिक', array['atom', 'nuclei', 'nucleus', 'bohr model', 'radioactivity', 'परमाणु', 'नाभिक', 'रेडियोसक्रियता', 'रेडियोएक्टिविटी', 'बोर मॉडल', 'nabhik', 'parmanu']::text[]),
(9, '12', 'physics', null, 14, '{14}', 'Semiconductor Electronics', 'अर्धचालक इलेक्ट्रॉनिकी', array['semiconductor', 'semi conductor', 'semiconductor electronics material device and simple circuit', 'logic gate', 'transistor', 'pn junction', 'p n junction', 'अर्धचालक', 'अर्द्धचालक', 'अर्धचालक इलेक्ट्रॉनिकी पदार्थ युक्तियाँ तथा सरल परिपथ', 'लॉजिक गेट', 'ट्रांजिस्टर', 'ardhchalak']::text[]),
(10, '12', 'physics', null, 15, '{15}', 'Communication Systems', 'संचार व्यवस्था', array['communication system', 'communication', 'sanchar vyavastha', 'संचार प्रणाली', 'संचार तंत्र']::text[]),
(11, '12', 'chemistry', null, 1, '{1}', 'Solid State', 'ठोस अवस्था', array['the solid state', 'solid state', 'thos avastha', 'unit cell']::text[]),
(12, '12', 'chemistry', null, 2, '{2}', 'Solutions', 'विलयन', array['solution', 'colligative property', 'raoult law', 'henry law', 'vilyan', 'vilayan', 'राउल्ट का नियम', 'अणुसंख्य गुणधर्म', 'हेनरी का नियम']::text[]),
(13, '12', 'chemistry', null, 3, '{3}', 'Electrochemistry', 'वैद्युत रसायन', array['electro chemistry', 'विद्युत रसायन', 'वैधुत रसायन', 'nernst equation', 'kohlrausch law', 'नर्नस्ट समीकरण', 'vaidyut rasayan']::text[]),
(14, '12', 'chemistry', null, 4, '{4}', 'Chemical Kinetics', 'रासायनिक बलगतिकी', array['chemical kinetic', 'रसायनिक बलगतिकी', 'रासायनिक बल गतिकी', 'rate of reaction', 'अभिक्रिया का वेग', 'rasayanik balgatiki']::text[]),
(15, '12', 'chemistry', null, 5, '{5}', 'Surface Chemistry', 'पृष्ठ रसायन', array['adsorption', 'colloid', 'अधिशोषण', 'कोलॉइड', 'prishth rasayan']::text[]),
(16, '12', 'chemistry', null, 6, '{6}', 'General Principles and Processes of Isolation of Elements', 'तत्वों के निष्कर्षण के सिद्धांत एवं प्रक्रम', array['isolation of element', 'metallurgy', 'तत्वों के निष्कर्षण', 'तत्वों का निष्कर्षण', 'धातुकर्म', 'tatvon ke nishkarshan']::text[]),
(17, '12', 'chemistry', null, 7, '{7}', 'p-Block Elements', 'p-ब्लॉक के तत्व', array['p block element', 'p block', 'p ब्लॉक', 'पी ब्लॉक', 'p block ke tatva']::text[]),
(18, '12', 'chemistry', null, 8, '{8}', 'd- and f-Block Elements', 'd- एवं f-ब्लॉक के तत्व', array['d and f block element', 'd f block', 'd block', 'f block', 'd aur f block', 'd ब्लॉक', 'd व f ब्लॉक के तत्व', 'डी एवं एफ ब्लॉक']::text[]),
(19, '12', 'chemistry', null, 9, '{9}', 'Coordination Compounds', 'उपसहसंयोजन यौगिक', array['coordination compound', 'co ordination compound', 'coordinate compound', 'उप सहसंयोजन यौगिक', 'उपसहसंयोजक यौगिक', 'werner theory', 'upsahsanyojan yaugik']::text[]),
(20, '12', 'chemistry', null, 10, '{10}', 'Haloalkanes and Haloarenes', 'हैलोऐल्केन तथा हैलोऐरीन', array['haloalkane and haloarene', 'haloalkane', 'haloarene', 'हैलोएल्केन तथा हैलोएरीन', 'हैलोएल्केन', 'हैलो एल्केन']::text[]),
(21, '12', 'chemistry', null, 11, '{11}', 'Alcohols, Phenols and Ethers', 'ऐल्कोहॉल, फीनॉल एवं ईथर', array['alcohol phenol and ether', 'alcohol', 'phenol', 'ether', 'ऐल्कोहॉल फिनॉल एवं ईथर', 'एल्कोहल फिनोल', 'एल्कोहॉल', 'अल्कोहल', 'फीनॉल', 'फिनॉल', 'ईथर']::text[]),
(22, '12', 'chemistry', null, 12, '{12}', 'Aldehydes, Ketones and Carboxylic Acids', 'ऐल्डिहाइड, कीटोन एवं कार्बोक्सिलिक अम्ल', array['aldehyde ketone and carboxylic acid', 'aldehyde', 'ketone', 'carboxylic acid', 'एल्डिहाइड', 'कीटोन', 'कार्बोक्सिलिक अम्ल', 'एल्डिहाइड कीटोन', 'aldehyde ketone']::text[]),
(23, '12', 'chemistry', null, 13, '{13}', 'Amines', 'ऐमीन', array['amine', 'एमीन', 'एमिन', 'diazonium salt']::text[]),
(24, '12', 'chemistry', null, 14, '{14}', 'Biomolecules', 'जैव-अणु', array['biomolecule', 'bio molecule', 'जैव अणु', 'जैवअणु', 'jaiv anu', 'कार्बोहाइड्रेट', 'carbohydrate']::text[]),
(25, '12', 'chemistry', null, 15, '{15}', 'Polymers', 'बहुलक', array['polymer', 'bahulak', 'पॉलीमर']::text[]),
(26, '12', 'chemistry', null, 16, '{16}', 'Chemistry in Everyday Life', 'दैनिक जीवन में रसायन', array['everyday life', 'chemistry in every day life', 'दैनिक जीवन मे रसायन']::text[]),
(27, '12', 'maths', null, 1, '{1}', 'Relations and Functions', 'संबंध एवं फलन', array['relation and function', 'relation', 'function', 'relation function', 'सम्बन्ध एवं फलन', 'sambandh falan', 'फलन', 'sambandh evam falan']::text[]),
(28, '12', 'maths', null, 2, '{2}', 'Inverse Trigonometric Functions', 'प्रतिलोम त्रिकोणमितीय फलन', array['inverse trigonometric function', 'inverse trigonometry', 'inverse trigonometric', 'itf', 'प्रतिलोम त्रिकोणमितीय', 'प्रतिलोम त्रिकोणमिति', 'pratilom trikonmitiya falan']::text[]),
(29, '12', 'maths', null, 3, '{3}', 'Matrices', 'आव्यूह', array['matrix', 'aavyuh', 'avyuh', 'मैट्रिक्स']::text[]),
(30, '12', 'maths', null, 4, '{4}', 'Determinants', 'सारणिक', array['determinant', 'sarnik', 'saarnik', 'adjoint and inverse']::text[]),
(31, '12', 'maths', null, 5, '{5}', 'Continuity and Differentiability', 'सांतत्य तथा अवकलनीयता', array['continuity', 'differentiability', 'differentiation', 'derivative', 'सांतत्य', 'संतत्य', 'अवकलनीयता', 'अवकलन', 'सतत्य तथा अवकलनीयता', 'santatya', 'avkalan', 'second order derivative']::text[]),
(32, '12', 'maths', null, 6, '{6}', 'Application of Derivatives', 'अवकलज के अनुप्रयोग', array['application of derivative', 'application of differentiation', 'aod', 'अवकलज का अनुप्रयोग', 'अवकलज', 'maxima and minima', 'maxima minima', 'increasing and decreasing function', 'rate of change', 'tangent and normal', 'उच्चिष्ठ एवं निम्निष्ठ', 'avkalaj ke anuprayog']::text[]),
(33, '12', 'maths', null, 7, '{7,8}', 'Integrals', 'समाकलन', array['integral', 'integration', 'definite integral', 'indefinite integral', 'definite integration', 'application of integral', 'application of integration', 'area under curve', 'integration by part', 'समाकलनों के अनुप्रयोग', 'समाकलन के अनुप्रयोग', 'निश्चित समाकलन', 'अनिश्चित समाकलन', 'समाकल', 'samakalan']::text[]),
(34, '12', 'maths', null, 9, '{9}', 'Differential Equations', 'अवकल समीकरण', array['differential equation', 'avkal samikaran']::text[]),
(35, '12', 'maths', null, 10, '{10}', 'Vector Algebra', 'सदिश बीजगणित', array['vector', 'सदिश', 'sadish', 'sadish bijganit', 'dot product', 'cross product']::text[]),
(36, '12', 'maths', null, 11, '{11}', 'Three Dimensional Geometry', 'त्रि-विमीय ज्यामिति', array['three dimensional geometry', 'three dimension geometry', '3 dimensional geometry', '3 d geometry', '3d', '3 d', 'त्रिविमीय ज्यामिति', 'त्रिविमीय', 'त्रि विमीय', 'trivimiya jyamiti']::text[]),
(37, '12', 'maths', null, 12, '{12}', 'Linear Programming', 'रैखिक प्रोग्रामन', array['linear programming problem', 'lpp', 'linear programing', 'रैखिक प्रोग्रामिंग', 'raikhik programan']::text[]),
(38, '12', 'maths', null, 13, '{13}', 'Probability', 'प्रायिकता', array['prayikta', 'bayes theorem', 'बेज प्रमेय']::text[]),
(39, '12', 'biology', null, 1, '{1}', 'Reproduction in Organisms', 'जीवों में जनन', array['reproduction in organism', 'reproduction organism', 'jivo me janan', 'jivon mein janan', 'asexual reproduction', 'अलैंगिक जनन', 'जीवो में प्रजनन', 'जीवों में प्रजनन']::text[]),
(40, '12', 'biology', null, 2, '{2}', 'Sexual Reproduction in Flowering Plants', 'पुष्पी पादपों में लैंगिक जनन', array['sexual reproduction in flowering plant', 'sexual reproduction', 'पुष्पी पादप में लैंगिक जनन', 'पुष्पी पादपों में लैंगिक प्रजनन', 'लैंगिक जनन', 'pushpi padapon mein laingik janan', 'परागण', 'pollination', 'double fertilization']::text[]),
(41, '12', 'biology', null, 3, '{3}', 'Human Reproduction', 'मानव जनन', array['मानव प्रजनन', 'manav janan', 'menstrual cycle', 'gametogenesis', 'spermatogenesis', 'oogenesis']::text[]),
(42, '12', 'biology', null, 4, '{4}', 'Reproductive Health', 'जनन स्वास्थ्य', array['जनन स्वास्थ', 'प्रजनन स्वास्थ्य', 'janan swasthya']::text[]),
(43, '12', 'biology', null, 5, '{5}', 'Principles of Inheritance and Variation', 'वंशागति तथा विविधता के सिद्धांत', array['principle of inheritance variation', 'inheritance and variation', 'वंशागति', 'वंशागति एवं विविधता', 'वंशानुगति तथा विविधता', 'mendel law', 'मेंडल के नियम', 'vanshagati']::text[]),
(44, '12', 'biology', null, 6, '{6}', 'Molecular Basis of Inheritance', 'वंशागति का आणविक आधार', array['molecular basis', 'molecular basis inheritance', 'वंशानुगति का आण्विक आधार', 'वंशागति के आणविक आधार', 'आणविक आधार', 'आण्विक आधार', 'dna replication', 'transcription', 'lac operon']::text[]),
(45, '12', 'biology', null, 7, '{7}', 'Evolution', 'विकास', array['क्रम विकास', 'क्रमविकास', 'जैव विकास', 'विकास क्रमविकास', 'vikas kram vikas', 'जैव विकास evolution']::text[]),
(46, '12', 'biology', null, 8, '{8}', 'Human Health and Diseases', 'मानव स्वास्थ्य तथा रोग', array['human health and disease', 'human health', 'मानव स्वास्थ्य एवं रोग', 'मानव स्वास्थ्य और बीमारियां', 'मानव स्वास्थ्य', 'immunity', 'aids', 'cancer', 'manav swasthya']::text[]),
(47, '12', 'biology', null, 9, '{9}', 'Strategies for Enhancement in Food Production', 'खाद्य उत्पादन में वृद्धि की कार्यनीति', array['strategy for enhancement in food production', 'food production', 'खाद्य उत्पादन में वृद्धि', 'खाद्य उत्पादन', 'khadya utpadan']::text[]),
(48, '12', 'biology', null, 10, '{10}', 'Microbes in Human Welfare', 'मानव कल्याण में सूक्ष्मजीव', array['microbe in human welfare', 'microbe', 'मानव कल्याण में सूक्ष्म जीव', 'सूक्ष्मजीव', 'manav kalyan mein sukshmjiv']::text[]),
(49, '12', 'biology', null, 11, '{11}', 'Biotechnology: Principles and Processes', 'जैव प्रौद्योगिकी: सिद्धांत व प्रक्रम', array['biotechnology principle and process', 'principle and process', 'जैव प्रौद्योगिकी सिद्धांत और प्रक्रम', 'जैव प्रौद्योगिकी के सिद्धांत', 'जैव प्रौद्योगिकी', 'biotechnology', 'bio technology', 'जैव प्रोद्योगिकी सिद्धांत', 'recombinant dna']::text[]),
(50, '12', 'biology', null, 12, '{12}', 'Biotechnology and its Applications', 'जैव प्रौद्योगिकी एवं उसके उपयोग', array['biotechnology and its application', 'biotechnology application', 'application of biotechnology', 'जैव प्रौद्योगिकी के उपयोग', 'जैव प्रौद्योगिकी के अनुप्रयोग', 'जैव प्रौद्योगिकी एवं इसके उपयोग']::text[]),
(51, '12', 'biology', null, 13, '{13}', 'Organisms and Populations', 'जीव और समष्टियाँ', array['organism and population', 'जीव एवं समष्टि', 'जीव तथा समष्टियां', 'समष्टियाँ', 'jeev aur samashtiyan', 'population interaction']::text[]),
(52, '12', 'biology', null, 14, '{14}', 'Ecosystem', 'पारितंत्र', array['eco system', 'पारिस्थितिकी तंत्र', 'paritantra']::text[]),
(53, '12', 'biology', null, 15, '{15}', 'Biodiversity and Conservation', 'जैव विविधता एवं संरक्षण', array['biodiversity and its conservation', 'biodiversity', 'bio diversity', 'जैव विविधता', 'जैवविविधता', 'jaiv vividhata']::text[]),
(54, '12', 'biology', null, 16, '{16}', 'Environmental Issues', 'पर्यावरण के मुद्दे', array['environmental issue', 'पर्यावरणीय मुद्दे', 'पर्यावरण मुद्दे', 'paryavaran ke mudde']::text[]),
(55, '12', 'hindi', 'गद्यखंड', 1, '{1}', 'Baatchit', 'बातचीत', array['batchit', 'baatcheet', 'balkrishna bhatt', 'बालकृष्ण भट्ट']::text[]),
(56, '12', 'hindi', 'गद्यखंड', 2, '{2}', 'Usne Kaha Tha', 'उसने कहा था', array['usne kha tha', 'chandradhar sharma guleri', 'चंद्रधर शर्मा गुलेरी']::text[]),
(57, '12', 'hindi', 'गद्यखंड', 3, '{3}', 'Sampurna Kranti', 'संपूर्ण क्रांति', array['सम्पूर्ण क्रांति', 'sampurn kranti', 'jayprakash narayan', 'जयप्रकाश नारायण']::text[]),
(58, '12', 'hindi', 'गद्यखंड', 4, '{4}', 'Ardhanarishwar', 'अर्धनारीश्वर', array['अर्द्धनारीश्वर', 'ardhnarishwar', 'ardhnarishvar']::text[]),
(59, '12', 'hindi', 'गद्यखंड', 5, '{5}', 'Roz', 'रोज', array['रोज़', 'roj kahani', 'रोज कहानी', 'रोज अज्ञेय']::text[]),
(60, '12', 'hindi', 'गद्यखंड', 6, '{6}', 'Ek Lekh Aur Ek Patra', 'एक लेख और एक पत्र', array['भगत सिंह का पत्र', 'bhagat singh', 'भगत सिंह', 'एक पत्र और एक लेख']::text[]),
(61, '12', 'hindi', 'गद्यखंड', 7, '{7}', 'O Sadanira', 'ओ सदानीरा', array['ओ सदानीर', 'जगदीशचंद्र माथुर', 'सदानीरा', 'sadanira']::text[]),
(62, '12', 'hindi', 'गद्यखंड', 8, '{8}', 'Sipahi Ki Maa', 'सिपाही की माँ', array['sipahi ki ma', 'सिपाही की मां', 'मोहन राकेश']::text[]),
(63, '12', 'hindi', 'गद्यखंड', 9, '{9}', 'Pragit Aur Samaj', 'प्रगीत और समाज', array['प्रगति और समाज', 'प्रगीत समाज', 'नामवर सिंह']::text[]),
(64, '12', 'hindi', 'गद्यखंड', 10, '{10}', 'Juthan', 'जूठन', array['joothan', 'जुठन', 'ओमप्रकाश वाल्मीकि']::text[]),
(65, '12', 'hindi', 'गद्यखंड', 11, '{11}', 'Hanste Hue Mera Akelapan', 'हँसते हुए मेरा अकेलापन', array['हसते हुए मेरा अकेलापन', 'मेरा अकेलापन', 'मलयज']::text[]),
(66, '12', 'hindi', 'गद्यखंड', 12, '{12}', 'Tirichh', 'तिरिछ', array['trichh', 'tirich', 'तिरिच्छ', 'उदय प्रकाश']::text[]),
(67, '12', 'hindi', 'गद्यखंड', 13, '{13}', 'Shiksha', 'शिक्षा', array['shiksha hindi', 'शिक्षा जे कृष्णमूर्ति', 'जे कृष्णमूर्ति']::text[]),
(68, '12', 'hindi', 'काव्यखंड', 1, '{1}', 'Kadbak', 'कड़बक', array['karbak', 'kadabak', 'मलिक मुहम्मद जायसी', 'मालिक मोहम्मद जायसी']::text[]),
(69, '12', 'hindi', 'काव्यखंड', 2, '{2}', 'Surdas Ke Pad', 'सूरदास के पद', array['सूरदास', 'surdas']::text[]),
(70, '12', 'hindi', 'काव्यखंड', 3, '{3}', 'Tulsidas Ke Pad', 'तुलसीदास के पद', array['तुलसीदास', 'tulsidas', 'tulsi das']::text[]),
(71, '12', 'hindi', 'काव्यखंड', 4, '{4}', 'Chhappay', 'छप्पय', array['chappay', 'chhapay', 'नाभादास', 'nabhadas']::text[]),
(72, '12', 'hindi', 'काव्यखंड', 5, '{5}', 'Kavitt', 'कवित्त', array['कवित', 'kavit', 'भूषण']::text[]),
(73, '12', 'hindi', 'काव्यखंड', 6, '{6}', 'Tumul Kolahal Kalah Mein', 'तुमुल कोलाहल कलह में', array['तुमुल कोलाहल', 'tumul kolahal', 'जयशंकर प्रसाद']::text[]),
(74, '12', 'hindi', 'काव्यखंड', 7, '{7}', 'Putra Viyog', 'पुत्र वियोग', array['सुभद्रा कुमारी चौहान']::text[]),
(75, '12', 'hindi', 'काव्यखंड', 8, '{8}', 'Usha', 'उषा', array['ऊषा', 'शमशेर बहादुर सिंह']::text[]),
(76, '12', 'hindi', 'काव्यखंड', 9, '{9}', 'Jan Jan Ka Chehra Ek', 'जन जन का चेहरा एक', array['जन जन का चेहरे एक', 'जन जन का चेहरा', 'मुक्तिबोध']::text[]),
(77, '12', 'hindi', 'काव्यखंड', 10, '{10}', 'Adhinayak', 'अधिनायक', array['रघुवीर सहाय']::text[]),
(78, '12', 'hindi', 'काव्यखंड', 11, '{11}', 'Pyare Nanhe Bete Ko', 'प्यारे नन्हें बेटे को', array['प्यारे नन्हे बेटे', 'विनोद कुमार शुक्ल']::text[]),
(79, '12', 'hindi', 'काव्यखंड', 12, '{12}', 'Haar Jeet', 'हार-जीत', array['हार जीत', 'har jeet', 'har jit', 'अशोक वाजपेयी']::text[]),
(80, '12', 'hindi', 'काव्यखंड', 13, '{13}', 'Gaon Ka Ghar', 'गाँव का घर', array['गांव का घर', 'gaanv ka ghar', 'ज्ञानेंद्रपति']::text[]),
(81, '12', 'english', 'Prose', 1, '{1}', 'Indian Civilization and Culture', 'भारतीय सभ्यता और संस्कृति', array['indian civilisation and culture', 'indian civilization']::text[]),
(82, '12', 'english', 'Prose', 2, '{2}', 'Bharat Is My Home', 'भारत मेरा घर है', array['bharat is my home']::text[]),
(83, '12', 'english', 'Prose', 3, '{3}', 'A Pinch of Snuff', 'चुटकी भर नसवार', array['pinch of snuff']::text[]),
(84, '12', 'english', 'Prose', 4, '{4}', 'I Have a Dream', 'मेरा एक सपना है', array['i have a dream', 'have a dream']::text[]),
(85, '12', 'english', 'Prose', 5, '{5}', 'Ideas That Have Helped Mankind', 'विचार जिन्होंने मानव की मदद की', array['idea that have helped mankind', 'helped mankind']::text[]),
(86, '12', 'english', 'Prose', 6, '{6}', 'The Artist', 'कलाकार', array['artist', 'the artist']::text[]),
(87, '12', 'english', 'Prose', 7, '{7}', 'A Child Is Born', 'एक बच्चे का जन्म', array['child is born']::text[]),
(88, '12', 'english', 'Prose', 8, '{8}', 'How Free Is the Press', 'प्रेस कितना स्वतंत्र है', array['how free is press', 'how free press']::text[]),
(89, '12', 'english', 'Prose', 9, '{9}', 'The Earth', 'पृथ्वी', array['earth', 'the earth']::text[]),
(90, '12', 'english', 'Prose', 10, '{10}', 'India Through a Traveller''s Eyes', 'यात्री की नजर से भारत', array['india through a traveller eye', 'india through traveller', 'india through the traveller']::text[]),
(91, '12', 'english', 'Prose', 11, '{11}', 'A Marriage Proposal', 'विवाह प्रस्ताव', array['marriage proposal', 'the marriage proposal']::text[]),
(92, '12', 'english', 'Poetry', 1, '{1}', 'Sweetest Love I Do Not Goe', 'प्रियतमे मैं नहीं जाता', array['sweetest love i do not go', 'sweetest love']::text[]),
(93, '12', 'english', 'Poetry', 2, '{2}', 'Song of Myself', 'स्वयं का गीत', array['song of my self', 'song of myself']::text[]),
(94, '12', 'english', 'Poetry', 3, '{3}', 'Now the Leaves Are Falling Fast', 'पत्ते तेजी से गिर रहे हैं', array['now leaves are falling fast', 'leaves are falling', 'now the leaves']::text[]),
(95, '12', 'english', 'Poetry', 4, '{4}', 'Ode to Autumn', 'शरद ऋतु की स्तुति', array['ode to autumn', 'ode autumn', 'to autumn']::text[]),
(96, '12', 'english', 'Poetry', 5, '{5}', 'An Epitaph', 'समाधि लेख', array['epitaph']::text[]),
(97, '12', 'english', 'Poetry', 6, '{6}', 'The Soldier', 'सैनिक', array['soldier']::text[]),
(98, '12', 'english', 'Poetry', 7, '{7}', 'Macavity: The Mystery Cat', 'मैकाविटी रहस्यमयी बिल्ली', array['macavity', 'mystery cat', 'macavity mystery cat']::text[]),
(99, '12', 'english', 'Poetry', 8, '{8}', 'Fire-Hymn', 'अग्नि स्तुति', array['fire hymn', 'firehymn']::text[]),
(100, '12', 'english', 'Poetry', 9, '{9}', 'Snake', 'साँप', array['snake poem']::text[]),
(101, '12', 'english', 'Poetry', 10, '{10}', 'My Grandmother''s House', 'मेरी दादी का घर', array['my grandmother house', 'my grand mother house', 'grandmother house']::text[]),
(102, '12', 'history', null, 1, '{1}', 'Bricks, Beads and Bones', 'ईंटें, मनके तथा अस्थियाँ', array['ईंटे मनके तथा अस्थियां', 'हड़प्पा सभ्यता', 'हड़प्पा', 'सिंधु घाटी सभ्यता', 'hadappa sabhyata', 'harappan civilization', 'harappa', 'bricks bead bone', 'indus valley']::text[]),
(103, '12', 'history', null, 2, '{2}', 'Kings, Farmers and Towns', 'राजा, किसान और नगर', array['king farmer and city', 'king farmer and town', 'raja kisan aur nagar']::text[]),
(104, '12', 'history', null, 3, '{3}', 'Kinship, Caste and Class', 'बंधुत्व, जाति तथा वर्ग', array['kinship caste', 'बंधुत्व जाति', 'bandhutva jati']::text[]),
(105, '12', 'history', null, 4, '{4}', 'Thinkers, Beliefs and Buildings', 'विचारक, विश्वास और इमारतें', array['thinker belief and building', 'विचारक विश्वास', 'vicharak vishwas']::text[]),
(106, '12', 'history', null, 5, '{5}', 'Through the Eyes of Travellers', 'यात्रियों के नजरिए', array['यात्रियों के नज़रिये से', 'eye of traveller', 'yatriyon ke najariye']::text[]),
(107, '12', 'history', null, 6, '{6}', 'Bhakti-Sufi Traditions', 'भक्ति-सूफी परंपराएँ', array['भक्ति सूफी', 'भक्ति सूफी परंपरा', 'सूफी परम्पराएँ', 'bhakti sufi', 'bhakti sufi parampara', 'bhakti sufi tradition']::text[]),
(108, '12', 'history', null, 7, '{7}', 'An Imperial Capital: Vijayanagara', 'एक साम्राज्य की राजधानी: विजयनगर', array['एक साम्राज्य की राजधानी', 'विजयनगर', 'vijayanagar', 'vijaynagar', 'imperial capital']::text[]),
(109, '12', 'history', null, 8, '{8}', 'Peasants, Zamindars and the State', 'किसान, जमींदार और राज्य', array['peasant zamindar', 'किसान जमींदार', 'kisan jamindar']::text[]),
(110, '12', 'history', null, 9, '{9}', 'Kings and Chronicles: The Mughal Courts', 'शासक और इतिवृत्त: मुगल दरबार', array['शासक और इतिवृत', 'मुगल दरबार', 'king and chronicle', 'mughal court', 'shasak aur itivrit']::text[]),
(111, '12', 'history', null, 10, '{10}', 'Colonialism and the Countryside', 'उपनिवेशवाद और देहात', array['colonialism and countryside', 'colonialism', 'upniveshvad aur dehat']::text[]),
(112, '12', 'history', null, 11, '{11}', 'Rebels and the Raj', 'विद्रोही और राज', array['rebel and raj', 'rebel raj', '1857 का विद्रोह', '1857 का आंदोलन', '1857 की क्रांति', '1857 revolt', 'vidrohi aur raj']::text[]),
(113, '12', 'history', null, 12, '{12}', 'Colonial Cities', 'औपनिवेशिक शहर', array['colonial city', 'औपनिवेशिक नगर', 'aupniveshik shahar']::text[]),
(114, '12', 'history', null, 13, '{13}', 'Mahatma Gandhi and the Nationalist Movement', 'महात्मा गांधी और राष्ट्रीय आंदोलन', array['mahatma gandhi', 'महात्मा गाँधी', 'गांधी और राष्ट्रीय आंदोलन', 'nationalist movement']::text[]),
(115, '12', 'history', null, 14, '{14}', 'Understanding Partition', 'विभाजन को समझना', array['partition of india', 'भारत विभाजन', 'भारत का विभाजन', 'partition', 'vibhajan ko samajhna']::text[]),
(116, '12', 'history', null, 15, '{15}', 'Framing the Constitution', 'संविधान का निर्माण', array['framing of constitution', 'संविधान निर्माण', 'samvidhan ka nirman', 'making of constitution']::text[]),
(117, '12', 'political science', null, 1, '{1}', 'The Cold War Era', 'शीत युद्ध का दौर', array['cold war', 'शीतयुद्ध का दौर', 'शीतयुद्ध', 'शीत युद्ध', 'sheet yudh']::text[]),
(118, '12', 'political science', null, 2, '{2}', 'The End of Bipolarity', 'दो ध्रुवीयता का अंत', array['end of bipolarity', 'bipolarity', 'दो घुर्वीयता का अंत', 'द्विध्रुवीयता का अंत', 'dhruviyata ka ant']::text[]),
(119, '12', 'political science', null, 3, '{3}', 'US Hegemony in World Politics', 'समकालीन विश्व में अमेरिकी वर्चस्व', array['us hegemony', 'अमेरिकी वर्चस्व', 'अमरीकी वर्चस्व', 'american hegemony', 'ameriki varchasva']::text[]),
(120, '12', 'political science', null, 4, '{4}', 'Alternative Centres of Power', 'सत्ता के वैकल्पिक केंद्र', array['alternative center of power', 'alternative centre', 'सत्ता का वैकल्पिक केंद्र', 'वैकल्पिक केंद्र', 'satta ke vaikalpik kendra']::text[]),
(121, '12', 'political science', null, 5, '{5}', 'Contemporary South Asia', 'समकालीन दक्षिण एशिया', array['दक्षिण एशिया', 'south asia', 'dakshin asia']::text[]),
(122, '12', 'political science', null, 6, '{6}', 'International Organisations', 'अंतर्राष्ट्रीय संगठन', array['international organisation', 'international organization', 'अंतरराष्ट्रीय संगठन', 'antarrashtriya sangathan']::text[]),
(123, '12', 'political science', null, 7, '{7}', 'Security in the Contemporary World', 'समकालीन विश्व में सुरक्षा', array['security in contemporary world', 'विश्व में सुरक्षा', 'samkalin vishwa mein suraksha']::text[]),
(124, '12', 'political science', null, 8, '{8}', 'Environment and Natural Resources', 'पर्यावरण और प्राकृतिक संसाधन', array['environment and natural resource', 'पर्यावरण एवं प्राकृतिक संसाधन', 'paryavaran aur prakritik sansadhan']::text[]),
(125, '12', 'political science', null, 9, '{9}', 'Globalisation', 'वैश्वीकरण', array['globalization', 'vaishvikaran']::text[]),
(126, '12', 'political science', null, 10, '{10}', 'Challenges of Nation Building', 'राष्ट्र निर्माण की चुनौतियाँ', array['challenge of nation building', 'nation building', 'राष्ट्र निर्माण', 'rashtra nirman']::text[]),
(127, '12', 'political science', null, 11, '{11}', 'Era of One-Party Dominance', 'एक दल के प्रभुत्व का दौर', array['one party dominance', 'era of one party', 'एक दल का प्रभुत्व', 'ek dal ke prabhutva']::text[]),
(128, '12', 'political science', null, 12, '{12}', 'Politics of Planned Development', 'नियोजित विकास की राजनीति', array['planned development', 'नियोजित विकास', 'niyojit vikas']::text[]),
(129, '12', 'political science', null, 13, '{13}', 'India''s External Relations', 'भारत के विदेश संबंध', array['india foreign relation', 'india external relation', 'भारत के विदेश सम्बन्ध', 'bharat ke videsh sambandh', 'विदेश संबंध']::text[]),
(130, '12', 'political science', null, 14, '{14}', 'Challenges to and Restoration of the Congress System', 'कांग्रेस प्रणाली: चुनौतियाँ और पुनर्स्थापना', array['कांग्रेस प्रणाली', 'congress system', 'congress pranali', 'चुनौतियाँ और पुनर्स्थापना']::text[]),
(131, '12', 'political science', null, 15, '{15}', 'The Crisis of Democratic Order', 'लोकतांत्रिक व्यवस्था का संकट', array['crisis of democratic order', 'democratic order', 'loktantrik vyavastha']::text[]),
(132, '12', 'political science', null, 16, '{16}', 'Rise of Popular Movements', 'जन आंदोलनों का उदय', array['popular movement', 'जन आन्दोलन का उदय', 'जन आंदोलन', 'jan andolan']::text[]),
(133, '12', 'political science', null, 17, '{17}', 'Regional Aspirations', 'क्षेत्रीय आकांक्षाएँ', array['regional aspiration', 'क्षेत्रीय आकांक्षा', 'kshetriya akanksha']::text[]),
(134, '12', 'political science', null, 18, '{18}', 'Recent Developments in Indian Politics', 'भारतीय राजनीति में नए बदलाव', array['recent development in indian politics', 'भारतीय राजनीति में बदलाव', 'भारतीय राजनीति नए बदलाव']::text[]),
(135, '12', 'geography', null, 1, '{1}', 'Human Geography: Nature and Scope', 'मानव भूगोल: प्रकृति एवं विषय क्षेत्र', array['human geography nature and scope', 'मानव भूगोल प्रकृति', 'मानव भूगोल', 'manav bhugol', 'human geography']::text[]),
(136, '12', 'geography', null, 2, '{2}', 'The World Population', 'विश्व जनसंख्या: वितरण, घनत्व और वृद्धि', array['world population', 'विश्व जनसंख्या', 'vishwa jansankhya']::text[]),
(137, '12', 'geography', null, 3, '{3}', 'Population Composition', 'जनसंख्या संघटन', array['population composition', 'जनसंख्या संगठन', 'jansankhya sangathan', 'jansankhya sanghatan']::text[]),
(138, '12', 'geography', null, 4, '{4}', 'Human Development', 'मानव विकास', array['manav vikas']::text[]),
(139, '12', 'geography', null, 5, '{5}', 'Primary Activities', 'प्राथमिक क्रियाएँ', array['primary activity', 'प्राथमिक क्रियाएं', 'prathmik kriyaen', 'प्राथमिक क्रिया']::text[]),
(140, '12', 'geography', null, 6, '{6}', 'Secondary Activities', 'द्वितीयक क्रियाएँ', array['secondary activity', 'secondary action', 'द्वितीयक क्रिया', 'dvitiyak kriyaye']::text[]),
(141, '12', 'geography', null, 7, '{7}', 'Tertiary and Quaternary Activities', 'तृतीयक और चतुर्थ क्रियाकलाप', array['tertiary and quaternary', 'तृतीयक एवं चतुर्थक क्रियाएँ', 'तृतीयक और चतुर्थ', 'तृतीयक क्रिया', 'tertiary activity', 'tritiyak']::text[]),
(142, '12', 'geography', null, 8, '{8}', 'Transport and Communication', 'परिवहन एवं संचार', array['transport and communication', 'परिवहन तथा संचार', 'parivahan evam sanchar']::text[]),
(143, '12', 'geography', null, 9, '{9}', 'International Trade', 'अंतर्राष्ट्रीय व्यापार', array['अंतरराष्ट्रीय व्यापार', 'antarrashtriya vyapar']::text[]),
(144, '12', 'geography', null, 10, '{10}', 'Human Settlements', 'मानव बस्तियाँ', array['human settlement', 'मानव बस्ती', 'manav basti', 'manav bastiyan']::text[]),
(145, '12', 'geography', null, 11, '{11}', 'Population of India: Distribution, Density and Growth', 'जनसंख्या: वितरण, घनत्व, वृद्धि और संघटन', array['population distribution density', 'जनसंख्या', 'jansankhya', 'population', 'जनसंख्या वितरण घनत्व', 'भारत की जनसंख्या']::text[]),
(146, '12', 'geography', null, 12, '{12}', 'Migration', 'प्रवास', array['pravas', 'prawas', 'प्रवास प्रकार कारण और परिणाम']::text[]),
(147, '12', 'geography', null, 13, '{13}', 'Land Resources and Agriculture', 'भू-संसाधन तथा कृषि', array['land resource and agriculture', 'land resource', 'भू संसाधन', 'भूसंसाधन', 'भूमि संसाधन एवं कृषि', 'bhu sansadhan']::text[]),
(148, '12', 'geography', null, 14, '{14}', 'Water Resources', 'जल संसाधन', array['water resource', 'jal sansadhan']::text[]),
(149, '12', 'geography', null, 15, '{15}', 'Mineral and Energy Resources', 'खनिज तथा ऊर्जा संसाधन', array['mineral and energy resource', 'खनिज एवं ऊर्जा संसाधन', 'khanij urja sansadhan', 'खनिज संसाधन']::text[]),
(150, '12', 'geography', null, 16, '{16}', 'Manufacturing Industries', 'निर्माण उद्योग', array['manufacturing industry', 'विनिर्माण उद्योग', 'nirman udyog']::text[]),
(151, '12', 'geography', null, 17, '{17}', 'Planning and Sustainable Development in Indian Context', 'भारत के संदर्भ में नियोजन और सततपोषणीय विकास', array['planning and sustainable development', 'sustainable development', 'नियोजन और सतत पोषणीय विकास', 'भारत के संदर्भ में नियोजन', 'सततपोषणीय', 'सतत पोषणीय']::text[]),
(152, '12', 'geography', null, 18, '{18}', 'Geographical Perspective on Selected Issues and Problems', 'भौगोलिक परिप्रेक्ष्य में चयनित कुछ मुद्दे एवं समस्याएँ', array['geographical perspective', 'भौगोलिक परिप्रेक्ष्य', 'bhaugolik pariprekshya']::text[]),
(153, '12', 'economics', null, 1, '{1}', 'Introduction to Microeconomics', 'व्यष्टि अर्थशास्त्र का परिचय', array['व्यष्टि अर्थशास्त्र एक परिचय', 'व्यष्टि अर्थशास्त्र', 'micro economics', 'microeconomics', 'vyasti arthashastra', 'micro economic']::text[]),
(154, '12', 'economics', null, 2, '{2}', 'Theory of Consumer Behaviour', 'उपभोक्ता के व्यवहार का सिद्धांत', array['consumer behaviour', 'consumer behavior', 'उपभोक्ता व्यवहार', 'उपभोक्ता के व्यव्हार', 'upbhokta ke vyavahar', 'demand', 'मांग की लोच', 'माँग', 'मांग']::text[]),
(155, '12', 'economics', null, 3, '{3}', 'Production and Costs', 'उत्पादन तथा लागत', array['production and cost', 'उत्पादन एवं लागत', 'उत्पादन फलन', 'utpadan lagat']::text[]),
(156, '12', 'economics', null, 4, '{4}', 'Theory of the Firm under Perfect Competition', 'पूर्ण प्रतिस्पर्धा की स्थिति में फर्म का सिद्धांत', array['firm under perfect competition', 'perfect competition', 'प्रतिस्पर्धा की दशा में फर्म का सिद्धांत', 'फर्म का सिद्धांत', 'पूर्ण प्रतिस्पर्धा', 'पूर्ण प्रतियोगिता']::text[]),
(157, '12', 'economics', null, 5, '{5}', 'Market Equilibrium', 'बाजार संतुलन', array['market equilibrium', 'bajar santulan', 'bazar santulan', 'बाज़ार संतुलन']::text[]),
(158, '12', 'economics', null, 6, '{6}', 'Non-Competitive Markets', 'प्रतिस्पर्धारहित बाजार', array['non competitive market', 'प्रतिस्पर्धा रहित बाजार', 'pratispardha rahit bazar', 'monopoly']::text[]),
(159, '12', 'economics', null, 7, '{7}', 'Introduction to Macroeconomics', 'समष्टि अर्थशास्त्र का परिचय', array['समष्टि अर्थशास्त्र एक परिचय', 'समष्टि अर्थशास्त्र', 'macro economics', 'macroeconomics', 'samashti arthashastra', 'macro economic']::text[]),
(160, '12', 'economics', null, 8, '{8}', 'National Income Accounting', 'राष्ट्रीय आय का लेखांकन', array['national income', 'राष्ट्रीय आय', 'rashtriya aay']::text[]),
(161, '12', 'economics', null, 9, '{9}', 'Money and Banking', 'मुद्रा एवं बैंकिंग', array['money banking', 'मुद्रा और बैंकिंग', 'mudra aur banking', 'मुद्रा बैंकिंग']::text[]),
(162, '12', 'economics', null, 10, '{10}', 'Determination of Income and Employment', 'आय एवं रोजगार का निर्धारण', array['income and employment', 'आय तथा रोजगार का निर्धारण', 'आय और रोजगार', 'aay rojgar']::text[]),
(163, '12', 'economics', null, 11, '{11}', 'Government Budget and the Economy', 'सरकारी बजट एवं अर्थव्यवस्था', array['government budget', 'सरकारी बजट', 'sarkari bajat', 'सरकार बजट एवं अर्थव्यवस्था']::text[]),
(164, '12', 'economics', null, 12, '{12}', 'Open Economy Macroeconomics', 'खुली अर्थव्यवस्था', array['open economy', 'खुली अर्थव्यवस्था समष्टि अर्थशास्त्र', 'khuli arthvyavastha']::text[]),
(165, '12', 'home science', null, 1, '{1}', 'Human Physiology', 'शरीर क्रिया विज्ञान', array['sharir kriya vigyan', 'physiology']::text[]),
(166, '12', 'home science', null, 2, '{2}', 'Food and Nutrition', 'खाद्य एवं पोषण', array['food and nutrition', 'भोजन एवं पोषण', 'आहार एवं पोषण', 'khadya poshan']::text[]),
(167, '12', 'home science', null, 3, '{3}', 'Mothercraft and Child Development', 'मातृशिल्प एवं बाल विकास', array['mother craft and child development', 'मातृ शिल्प', 'मातृशिल्प', 'बाल विकास', 'बालविकास', 'child development']::text[]),
(168, '12', 'home science', null, 4, '{4}', 'Home Management', 'गृह प्रबंधन', array['गृह प्रबंध', 'गृह व्यवस्था', 'grih prabandhan']::text[]),
(169, '12', 'home science', null, 5, '{5}', 'Textiles and Clothing', 'वस्त्र और परिधान', array['textile and clothing', 'वस्त्र विज्ञान', 'वस्त्र एवं परिधान', 'vastra paridhan']::text[]),
(170, '12', 'home science', null, 6, '{6}', 'Hygiene', 'स्वच्छता', array['hygiene', 'swachhta']::text[]),
(171, '12', 'sociology', null, 1, '{1}', 'Introducing Indian Society', 'भारतीय समाज: एक परिचय', array['भारतीय समाज एक परिचय', 'indian society', 'भारतीय समाज का परिचय']::text[]),
(172, '12', 'sociology', null, 2, '{2}', 'The Demographic Structure of Indian Society', 'भारतीय समाज की जनसांख्यिकीय संरचना', array['demographic structure', 'जनसांख्यिकीय संरचना', 'जनसंख्यिकीय संरचना']::text[]),
(173, '12', 'sociology', null, 3, '{3}', 'Social Institutions: Continuity and Change', 'सामाजिक संस्थाएँ: निरंतरता एवं परिवर्तन', array['social institution', 'सामाजिक संस्थाएँ', 'निरंतरता एवं परिवर्तन', 'samajik sansthayen']::text[]),
(174, '12', 'sociology', null, 4, '{4}', 'The Market as a Social Institution', 'बाजार एक सामाजिक संस्था के रूप में', array['market as social institution', 'बाजार एक सामाजिक संस्था']::text[]),
(175, '12', 'sociology', null, 5, '{5}', 'Patterns of Social Inequality and Exclusion', 'सामाजिक विषमता एवं बहिष्कार के स्वरूप', array['social inequality', 'सामाजिक विषमता', 'सामाजिक असमानता', 'samajik vishamta']::text[]),
(176, '12', 'sociology', null, 6, '{6}', 'The Challenges of Cultural Diversity', 'सांस्कृतिक विविधता की चुनौतियाँ', array['cultural diversity', 'सांस्कृतिक विविधता']::text[]),
(177, '12', 'sociology', null, 7, '{7}', 'Structural Change', 'संरचनात्मक परिवर्तन', array['structural change']::text[]),
(178, '12', 'sociology', null, 8, '{8}', 'Cultural Change', 'सांस्कृतिक परिवर्तन', array['cultural change']::text[]),
(179, '12', 'sociology', null, 9, '{9}', 'The Story of Indian Democracy', 'भारतीय लोकतंत्र की कहानी', array['indian democracy', 'भारतीय लोकतंत्र की कहानियाँ']::text[]),
(180, '12', 'sociology', null, 10, '{10}', 'Change and Development in Rural Society', 'ग्रामीण समाज में विकास एवं परिवर्तन', array['rural society', 'ग्रामीण समाज']::text[]),
(181, '12', 'sociology', null, 11, '{11}', 'Change and Development in Industrial Society', 'औद्योगिक समाज में परिवर्तन और विकास', array['industrial society', 'औद्योगिक समाज']::text[]),
(182, '12', 'sociology', null, 12, '{12}', 'Globalisation and Social Change', 'भूमंडलीकरण और सामाजिक परिवर्तन', array['globalisation and social change', 'भूमंडलीकरण']::text[]),
(183, '12', 'sociology', null, 13, '{13}', 'Mass Media and Communications', 'जनसंपर्क साधन और जनसंचार', array['mass media', 'जनसंचार', 'जनसंपर्क साधन']::text[]),
(184, '12', 'sociology', null, 14, '{14}', 'Social Movements', 'सामाजिक आंदोलन', array['social movement', 'सामाजिक आन्दोलन']::text[]),
(185, '12', 'psychology', null, 1, '{1}', 'Variations in Psychological Attributes', 'मनोवैज्ञानिक गुणों में विभिन्नताएँ', array['psychological attribute', 'मनोवैज्ञानिक गुणों में विभिन्नता', 'मनोवैज्ञानिक गुण', 'बुद्धि', 'intelligence']::text[]),
(186, '12', 'psychology', null, 2, '{2}', 'Self and Personality', 'आत्म एवं व्यक्तित्व', array['self and personality', 'व्यक्तित्व', 'personality']::text[]),
(187, '12', 'psychology', null, 3, '{3}', 'Meeting Life Challenges', 'जीवन की चुनौतियों का सामना', array['life challenge', 'jivan ki chunautiyon', 'जीवन की चुनौतियाँ', 'प्रतिबल', 'stress']::text[]),
(188, '12', 'psychology', null, 4, '{4}', 'Psychological Disorders', 'मनोवैज्ञानिक विकार', array['psychological disorder', 'मनोविकार']::text[]),
(189, '12', 'psychology', null, 5, '{5}', 'Therapeutic Approaches', 'चिकित्सा उपागम', array['therapeutic approach', 'मनोचिकित्सा']::text[]),
(190, '12', 'psychology', null, 6, '{6}', 'Attitude and Social Cognition', 'अभिवृत्ति एवं सामाजिक संज्ञान', array['attitude and social cognition', 'अभिवृति एवं सामाजिक संज्ञान', 'सामाजिक संज्ञान', 'attitude', 'अभिवृत्ति']::text[]),
(191, '12', 'psychology', null, 7, '{7}', 'Social Influence and Group Processes', 'सामाजिक प्रभाव एवं समूह प्रक्रम', array['social influence', 'सामाजिक प्रभाव', 'समूह प्रक्रम', 'group process']::text[]),
(192, '12', 'psychology', null, 8, '{8}', 'Psychology and Life', 'मनोविज्ञान एवं जीवन', array['psychology and life']::text[]),
(193, '12', 'psychology', null, 9, '{9}', 'Developing Psychological Skills', 'मनोवैज्ञानिक कौशलों का विकास', array['psychological skill', 'मनोवैज्ञानिक कौशल']::text[]),
(194, '12', 'accountancy', null, 1, '{1}', 'Accounting for Partnership: Basic Concepts', 'साझेदारी लेखांकन: आधारभूत अवधारणाएँ', array['partnership basic concept', 'partner drawing', 'interest on drawing', 'past adjustment', 'भूतकालीन समायोजनाये', 'साझेदारी लेखांकन', 'आधारभूत अवधारणाएँ', 'accounting for partnership', 'sajhedari lekhankan', 'fundamental of partnership']::text[]),
(195, '12', 'accountancy', null, 2, '{2}', 'Reconstitution of a Partnership Firm: Admission of a Partner', 'साझेदार का प्रवेश', array['admission of partner', 'admission of new partner', 'revaluation account', 'reconstitution of partnership', 'साझेदारी फर्म का पुनर्गठन', 'पुनर्गठन', 'admission of a partner', 'साझेदारी का प्रवेश', 'नये साझेदार का प्रवेश', 'sajhedar ka pravesh', 'ख्याति', 'goodwill', 'change in profit sharing ratio']::text[]),
(196, '12', 'accountancy', null, 3, '{3}', 'Retirement and Death of a Partner', 'साझेदार की सेवानिवृत्ति एवं मृत्यु', array['retirement of partner', 'death of partner', 'retirement and death', 'सेवानिवृत्ति', 'अवकाश ग्रहण']::text[]),
(197, '12', 'accountancy', null, 4, '{4}', 'Dissolution of a Partnership Firm', 'साझेदारी फर्म का विघटन', array['dissolution of partnership', 'dissolution', 'फर्म का विघटन', 'साझेदारी का विघटन']::text[]),
(198, '12', 'accountancy', null, 5, '{5}', 'Accounting for Share Capital', 'अंश पूँजी का लेखांकन', array['share capital', 'issue of share', 'अंश पूंजी', 'अंशों का निर्गमन', 'forfeiture of share']::text[]),
(199, '12', 'accountancy', null, 6, '{6}', 'Issue and Redemption of Debentures', 'ऋणपत्रों का निर्गमन एवं मोचन', array['debenture', 'ऋणपत्र', 'ऋण पत्र']::text[]),
(200, '12', 'accountancy', null, 7, '{7}', 'Financial Statements of a Company', 'कंपनी के वित्तीय विवरण', array['financial statement of company', 'कम्पनी के वित्तीय विवरण', 'वित्तीय विवरण']::text[]),
(201, '12', 'accountancy', null, 8, '{8}', 'Analysis of Financial Statements', 'वित्तीय विवरणों का विश्लेषण', array['analysis of financial statement', 'वित्तीय विवरण का विश्लेषण']::text[]),
(202, '12', 'accountancy', null, 9, '{9}', 'Accounting Ratios', 'लेखांकन अनुपात', array['accounting ratio', 'ratio analysis', 'अनुपात विश्लेषण']::text[]),
(203, '12', 'accountancy', null, 10, '{10}', 'Cash Flow Statement', 'रोकड़ प्रवाह विवरण', array['cash flow', 'रोकड़ प्रवाह']::text[]),
(204, '12', 'accountancy', null, 11, '{11}', 'Accounting for Not-for-Profit Organisation', 'अलाभकारी संस्थाओं के लिए लेखांकन', array['not for profit organisation', 'not for profit organization', 'npo', 'गैर लाभकारी संस्था', 'अलाभकारी संगठन', 'अलाभकारी संस्था']::text[]),
(205, '12', 'business studies', null, 1, '{1}', 'Nature and Significance of Management', 'प्रबंध की प्रकृति एवं महत्व', array['nature and significance of management', 'प्रबंध की प्रकृति', 'प्रबंधन की प्रकृति']::text[]),
(206, '12', 'business studies', null, 2, '{2}', 'Principles of Management', 'प्रबंध के सिद्धांत', array['principle of management', 'scientific management', 'वैज्ञानिक प्रबंध', 'प्रबंधन के सिद्धांत']::text[]),
(207, '12', 'business studies', null, 3, '{3}', 'Business Environment', 'व्यावसायिक पर्यावरण', array['business environment', 'व्यावसायिक वातावरण', 'व्यवसायिक पर्यावरण']::text[]),
(208, '12', 'business studies', null, 4, '{4}', 'Planning', 'नियोजन', array['planning']::text[]),
(209, '12', 'business studies', null, 5, '{5}', 'Organising', 'संगठन', array['organising', 'organizing']::text[]),
(210, '12', 'business studies', null, 6, '{6}', 'Staffing', 'नियुक्तिकरण', array['staffing', 'कर्मचारी नियुक्ति']::text[]),
(211, '12', 'business studies', null, 7, '{7}', 'Directing', 'निर्देशन', array['directing', 'निदेशन']::text[]),
(212, '12', 'business studies', null, 8, '{8}', 'Controlling', 'नियंत्रण', array['controlling']::text[]),
(213, '12', 'business studies', null, 9, '{9}', 'Financial Management', 'वित्तीय प्रबंध', array['financial management', 'वित्तीय प्रबंधन']::text[]),
(214, '12', 'business studies', null, 10, '{10}', 'Financial Markets', 'वित्तीय बाजार', array['financial market']::text[]),
(215, '12', 'business studies', null, 11, '{11}', 'Marketing Management', 'विपणन प्रबंध', array['marketing management', 'marketing', 'विपणन']::text[]),
(216, '12', 'business studies', null, 12, '{12}', 'Consumer Protection', 'उपभोक्ता संरक्षण', array['consumer protection']::text[]),
(217, '12', 'entrepreneurship', null, 1, '{1}', 'Entrepreneurial Opportunities', 'उद्यमिता के अवसर', array['sensing entrepreneurial opportunity', 'sahsik avsar', 'साहसी अवसर', 'entrepreneurial opportunity', 'उद्यमिता अवसर', 'साहसिक अवसर', 'अवसरों की पहचान']::text[]),
(218, '12', 'entrepreneurship', null, 2, '{2}', 'Environmental Scanning', 'वातावरण का अवलोकन', array['environmental scanning', 'पर्यावरण अवलोकन']::text[]),
(219, '12', 'entrepreneurship', null, 3, '{3}', 'Market Assessment', 'बाजार मूल्यांकन', array['market assessment', 'बाजार आकलन']::text[]),
(220, '12', 'entrepreneurship', null, 4, '{4}', 'Selection of an Enterprise', 'उपक्रम का चयन', array['selection of enterprise', 'उद्यम का चयन']::text[]),
(221, '12', 'entrepreneurship', null, 5, '{5}', 'Project Identification and Formulation', 'परियोजना की पहचान एवं निर्माण', array['project formulation', 'project identification', 'परियोजना']::text[]),
(222, '12', 'entrepreneurship', null, 6, '{6}', 'Working Capital Management', 'कार्यशील पूँजी प्रबंध', array['working capital', 'कार्यशील पूंजी', 'fund flow', 'कोष प्रवाह']::text[]),
(223, '12', 'entrepreneurship', null, 7, '{7}', 'Break-Even Analysis', 'सम-विच्छेद विश्लेषण', array['break even', 'सम विच्छेद', 'लागत लाभ विश्लेषण']::text[]),
(224, '10', 'physics', null, 1, '{1}', 'Light: Reflection and Refraction', 'प्रकाश: परावर्तन तथा अपवर्तन', array['light reflection and refraction', 'reflection and refraction', 'reflection of light', 'refraction of light', 'reflection refraction', 'refraction', 'light', 'spherical mirror', 'spherical lens', 'lens', 'लेंस', 'गोलीय दर्पण', 'गोलीय लेंस', 'प्रकाश का परावर्तन', 'प्रकाश का अपवर्तन', 'प्रकाश के परावर्तन तथा अपवर्तन', 'prakash ka pravartan', 'prakash ka paravartan', 'prakash ka apvartan', 'प्रकाश परावर्तन']::text[]),
(225, '10', 'physics', null, 2, '{2}', 'Human Eye and the Colourful World', 'मानव नेत्र तथा रंगबिरंगा संसार', array['human eye and colourful world', 'human eye and colorful world', 'human eye', 'मानव नेत्र', 'मानव नेत्र एवं रंग बिरंगा संसार', 'manav netra', 'prism', 'प्रिज्म', 'दृष्टि दोष']::text[]),
(226, '10', 'physics', null, 3, '{3}', 'Electricity', 'विद्युत धारा', array['electric current', 'current electricity', 'विधुत धारा', 'वैद्युत धारा', 'विद्युत', 'ohm law', 'ओम का नियम', 'resistance', 'प्रतिरोध', 'vidyut dhara']::text[]),
(227, '10', 'physics', null, 4, '{4}', 'Magnetic Effects of Electric Current', 'विद्युत धारा के चुंबकीय प्रभाव', array['magnetic effect of electric current', 'magnetic effect of current', 'magnetic effect', 'magnetism', 'विद्युत धारा का चुम्बकीय प्रभाव', 'चुंबकीय प्रभाव', 'चुम्बकीय प्रभाव', 'electric motor', 'विद्युत मोटर', 'vidyut dhara ka chumbakiya prabhav']::text[]),
(228, '10', 'physics', null, 5, '{5}', 'Sources of Energy', 'ऊर्जा के स्रोत', array['source of energy', 'urja ke srot', 'ऊर्जा के स्त्रोत', 'उर्जा के स्रोत']::text[]),
(229, '10', 'chemistry', null, 1, '{1}', 'Chemical Reactions and Equations', 'रासायनिक अभिक्रिया एवं समीकरण', array['chemical reaction and equation', 'रसायनिक अभिक्रिया एवं समीकरण', 'chemical reaction equation', 'chemical reaction', 'रासायनिक अभिक्रियाएं एवं समीकरण', 'रासायनिक अभिक्रिया', 'रसायनिक अभिक्रिया', 'रासायनिक समीकरण', 'rasayanik abhikriya', 'balancing chemical equation', 'redox reaction']::text[]),
(230, '10', 'chemistry', null, 2, '{2}', 'Acids, Bases and Salts', 'अम्ल, क्षारक एवं लवण', array['acid base and salt', 'अम्ल भस्म और लवण', 'acid base salt', 'अम्ल क्षार और लवण', 'अम्ल क्षार एवं लवण', 'अम्ल क्षारक', 'अम्ल क्षार', 'aml kshar', 'amla kshar', 'ph value', 'ph scale']::text[]),
(231, '10', 'chemistry', null, 3, '{3}', 'Metals and Non-metals', 'धातु एवं अधातु', array['metal and non metal', 'metal and nonmetal', 'metal non metal', 'धातु और अधातु', 'dhatu aur adhatu', 'dhatu evam adhatu']::text[]),
(232, '10', 'chemistry', null, 4, '{4}', 'Carbon and its Compounds', 'कार्बन एवं उसके यौगिक', array['carbon and its compound', 'carbon compound', 'carbon and it compound', 'कार्बन तथा उनके यौगिक', 'कार्बन और उसके यौगिक', 'carbon evam uske yaugik', 'hydrocarbon', 'हाइड्रोकार्बन']::text[]),
(233, '10', 'chemistry', null, 5, '{5}', 'Periodic Classification of Elements', 'तत्वों का आवर्त वर्गीकरण', array['periodic classification of element', 'periodic classification', 'periodic table', 'तत्वों का आवर्ती वर्गीकरण', 'तत्वों के आवर्त वर्गीकरण', 'आवर्त वर्गीकरण', 'आवर्त सारणी', 'tatvon ka avart vargikaran']::text[]),
(234, '10', 'biology', null, 1, '{1}', 'Life Processes', 'जैव प्रक्रम', array['life process', 'jaiv prakram', 'nutrition', 'respiration', 'respiratory system', 'transportation', 'excretion', 'digestive system', 'पोषण', 'श्वसन', 'श्वसन तंत्र', 'परिवहन', 'उत्सर्जन', 'उत्सर्जन तंत्र', 'पाचन तंत्र', 'परिसंचरण तंत्र', 'वृक्क', 'मानव हृदय', 'human heart', 'shawsan tantra', 'sawsan tantra', 'shwasan', 'parivahan', 'utsarjan', 'photosynthesis', 'प्रकाश संश्लेषण']::text[]),
(235, '10', 'biology', null, 2, '{2}', 'Control and Coordination', 'नियंत्रण एवं समन्वय', array['control coordination', 'control and co ordination', 'नियंत्रण और समन्वय', 'niyantran evam samanvay', 'तंत्रिका तंत्र', 'nervous system', 'हार्मोन', 'मस्तिष्क', 'मानव मस्तिष्क', 'human brain', 'neuron', 'reflex action']::text[]),
(236, '10', 'biology', null, 3, '{3}', 'How do Organisms Reproduce?', 'जीव जनन कैसे करते हैं', array['how do organism reproduce', 'how organism reproduce', 'reproduction', 'जनन', 'janan', 'प्रजनन', 'जीव जनन कैसे करता है', 'लैंगिक जनन', 'अलैंगिक जनन']::text[]),
(237, '10', 'biology', null, 4, '{4}', 'Heredity and Evolution', 'आनुवंशिकता एवं जैव विकास', array['heredity', 'heredity evolution', 'आनुवंशिकता तथा जैव विकास', 'आनुवांशिकता', 'आनुवंशिकता', 'अनुवांशिकता', 'anuvanshikta', 'जैव विकास']::text[]),
(238, '10', 'biology', null, 5, '{5}', 'Our Environment', 'हमारा पर्यावरण', array['our environment', 'hamara paryavaran', 'पारिस्थितिक तंत्र', 'food chain', 'आहार श्रृंखला']::text[]),
(239, '10', 'biology', null, 6, '{6}', 'Management of Natural Resources', 'प्राकृतिक संसाधनों का प्रबंधन', array['management of natural resource', 'sustainable management of natural resource', 'प्राकृतिक संसाधन का प्रबंधन', 'प्राकृतिक संसाधनों का संपोषित प्रबंधन', 'prakritik sansadhan ka prabandhan']::text[]),
(240, '10', 'maths', null, 1, '{1}', 'Real Numbers', 'वास्तविक संख्याएँ', array['real number', 'वास्तविक संख्या', 'vastavik sankhya', 'vastvik sankhya', 'euclid division', 'hcf lcm', 'यूक्लिड विभाजन']::text[]),
(241, '10', 'maths', null, 2, '{2}', 'Polynomials', 'बहुपद', array['polynomial', 'bahupad']::text[]),
(242, '10', 'maths', null, 3, '{3}', 'Pair of Linear Equations in Two Variables', 'दो चर वाले रैखिक समीकरण युग्म', array['pair of linear equation in two variable', 'pair of linear equation', 'linear equation in two variable', 'linear equation', 'दो चर वाले रैखिक समीकरण', 'दो चरों वाले रैखिक समीकरण', 'रैखिक समीकरण', 'raikhik samikaran', 'ग्राफविधि', 'ग्राफ विधि', 'प्रतिस्थापन विधि', 'विलोपन विधि', 'संगत या असंगत']::text[]),
(243, '10', 'maths', null, 4, '{4}', 'Quadratic Equations', 'द्विघात समीकरण', array['quadratic equation', 'quadratic', 'द्विधात समीकरण', 'dvighat samikaran', 'dwighat samikaran', 'पूर्ण वर्ग विधि']::text[]),
(244, '10', 'maths', null, 5, '{5}', 'Arithmetic Progressions', 'समांतर श्रेणी', array['arithmetic progression', 'समांतर श्रेढ़ी', 'समान्तर श्रेणी', 'समांतर श्रेढ़ियाँ', 'a p', 'samantar shreni', 'samantar shredhi']::text[]),
(245, '10', 'maths', null, 6, '{6}', 'Triangles', 'त्रिभुज', array['triangle', 'tribhuj', 'similar triangle', 'समरूप त्रिभुज', 'पाइथागोरस प्रमेय', 'pythagoras theorem', 'bpt theorem', 'thales theorem']::text[]),
(246, '10', 'maths', null, 7, '{7}', 'Coordinate Geometry', 'निर्देशांक ज्यामिति', array['coordinate geometry', 'co ordinate geometry', 'cordinate geometry', 'nirdeshank jyamiti', 'section formula', 'distance formula']::text[]),
(247, '10', 'maths', null, 8, '{8}', 'Introduction to Trigonometry', 'त्रिकोणमिति का परिचय', array['introduction to trigonometry', 'trigonometry', 'त्रिकोणमिति', 'trikonmiti', 'trikonamiti', 'trigonometric identity', 'trigonometric ratio']::text[]),
(248, '10', 'maths', null, 9, '{9}', 'Some Applications of Trigonometry', 'त्रिकोणमिति के अनुप्रयोग', array['some application of trigonometry', 'application of trigonometry', 'height and distance', 'ऊँचाई और दूरी', 'ऊँचाई एवं दूरी', 'ऊंचाई और दूरी', 'त्रिकोणमिति के कुछ अनुप्रयोग', 'unchai aur duri']::text[]),
(249, '10', 'maths', null, 10, '{10}', 'Circles', 'वृत्त', array['circle', 'vrit', 'vritt', 'स्पर्श रेखा', 'tangent to circle']::text[]),
(250, '10', 'maths', null, 11, '{11}', 'Constructions', 'रचनाएँ', array['construction', 'रचना', 'rachna', 'rachnayen']::text[]),
(251, '10', 'maths', null, 12, '{12}', 'Areas Related to Circles', 'वृत्तों से संबंधित क्षेत्रफल', array['area related to circle', 'areas related circle', 'वृत्त से संबंधित क्षेत्रफल', 'वृत्तों से सम्बंधित क्षेत्रफल', 'वृतों से संबंधित क्षेत्रफल', 'vriton se sambandhit kshetrafal']::text[]),
(252, '10', 'maths', null, 13, '{13}', 'Surface Areas and Volumes', 'पृष्ठीय क्षेत्रफल और आयतन', array['surface area and volume', 'surface area volume', 'पृष्ठीय क्षेत्रफल एवं आयतन', 'prishthiya kshetrafal aur aayatan', 'पृष्ठीय क्षेत्रफल']::text[]),
(253, '10', 'maths', null, 14, '{14}', 'Statistics', 'सांख्यिकी', array['statistic', 'statatics', 'sankhyiki', 'माध्य माध्यक बहुलक', 'mean median mode']::text[]),
(254, '10', 'maths', null, 15, '{15}', 'Probability', 'प्रायिकता', array['prayikta']::text[]),
(255, '10', 'history', null, 1, '{1}', 'Rise of Nationalism in Europe', 'यूरोप में राष्ट्रवाद', array['the rise of nationalism in europe', 'nationalism in europe', 'rise of nationalism', 'यूरोप में राष्ट्रवाद का उदय', 'europe me rashtravad', 'europe me rastrvad', 'yurop me rashtravad', 'जर्मनी का एकीकरण', 'इटली का एकीकरण', 'unification of germany']::text[]),
(256, '10', 'history', null, 2, '{2}', 'Socialism and Communism', 'समाजवाद एवं साम्यवाद', array['समाजवाद और साम्यवाद', 'समाज़वाद एवं साम्यवाद', 'samajwad evam samyavad', 'रूसी क्रांति', 'socialism communism']::text[]),
(257, '10', 'history', null, 3, '{3}', 'Nationalist Movement in Indo-China', 'हिंद-चीन में राष्ट्रवादी आंदोलन', array['हिन्द चीन में राष्ट्रवादी आंदोलन', 'हिंद चीन', 'hind chin', 'nationalist movement in indo china', 'indo china']::text[]),
(258, '10', 'history', null, 4, '{4}', 'Nationalism in India', 'भारत में राष्ट्रवाद', array['nationalism in india', 'bharat me rashtravad', 'bharat mein rashtravaad', 'civil disobedience movement', 'non cooperation movement', 'असहयोग आंदोलन', 'सविनय अवज्ञा आंदोलन']::text[]),
(259, '10', 'history', null, 5, '{5}', 'Economy and Livelihood', 'अर्थव्यवस्था और आजीविका', array['अर्थव्यवस्था एवं आजीविका', 'अर्थ व्यवस्था और आजीविका', 'arthvyavastha aur aajivika', 'the age of industrialisation', 'age of industrialisation', 'age of industrialization']::text[]),
(260, '10', 'history', null, 6, '{6}', 'Urbanisation and Urban Life', 'शहरीकरण एवं शहरी जीवन', array['शहरीकरण', 'shaharikaran', 'urbanization and urban life']::text[]),
(261, '10', 'history', null, 7, '{7}', 'Trade and Globalisation', 'व्यापार और भूमंडलीकरण', array['व्यापार एवं भूमंडलीकरण', 'भूमंडलीकरण', 'vyapar aur bhumandalikaran', 'making of global world', 'the making of a global world']::text[]),
(262, '10', 'history', null, 8, '{8}', 'Press Culture and Nationalism', 'प्रेस संस्कृति एवं राष्ट्रवाद', array['प्रेस संस्कृति', 'प्रेस एवं सांस्कृतिक राष्ट्रवाद', 'press sanskriti', 'print culture and modern world', 'print culture and the modern world', 'print culture']::text[]),
(263, '10', 'geography', null, 1, '{1}', 'India: Resources and Utilisation', 'भारत: संसाधन एवं उपयोग', array['भारत संसाधन और उपयोग', 'संसाधन एवं उपयोग', 'bharat sansadhan evam upyog', 'bharat sansaadhan evam upyog', 'resource and development', 'resources and development']::text[]),
(264, '10', 'geography', null, 2, '{2}', 'Natural Resources', 'प्राकृतिक संसाधन', array['natural resource', 'prakritik sansadhan', 'भूमि संसाधन', 'bhumi sansadhan', 'मृदा संसाधन']::text[]),
(265, '10', 'geography', null, 3, '{3}', 'Water Resources', 'जल संसाधन', array['water resource', 'jal sansadhan']::text[]),
(266, '10', 'geography', null, 4, '{4}', 'Forest and Wildlife Resources', 'वन एवं वन्य प्राणी संसाधन', array['forest and wildlife resource', 'forest and wildlife', 'वन एवं वन्य जीव संसाधन', 'वन एवं वन्य प्राणी', 'van evam vanya prani sansadhan', 'वन संसाधन']::text[]),
(267, '10', 'geography', null, 5, '{5}', 'Mineral Resources', 'खनिज संसाधन', array['mineral resource', 'khanij sansadhan', 'minerals and energy resources', 'mineral and energy resource']::text[]),
(268, '10', 'geography', null, 6, '{6}', 'Power (Energy) Resources', 'शक्ति (ऊर्जा) संसाधन', array['power resource', 'energy resource', 'power energy resource', 'शक्ति संसाधन', 'ऊर्जा संसाधन', 'शक्ति ऊर्जा संसाधन', 'shakti sansadhan', 'shakti urja sansadhan']::text[]),
(269, '10', 'geography', null, 7, '{7}', 'Agriculture', 'कृषि', array['krishi', 'agriculture']::text[]),
(270, '10', 'geography', null, 8, '{8}', 'Manufacturing Industries', 'निर्माण उद्योग', array['manufacturing industry', 'विनिर्माण उद्योग', 'nirman udyog']::text[]),
(271, '10', 'geography', null, 9, '{9}', 'Transport, Communication and Trade', 'परिवहन, संचार एवं व्यापार', array['transport communication and trade', 'परिवहन संचार और व्यापार', 'परिवहन संचार', 'parivahan sanchar evam vyapar', 'lifeline of national economy', 'life line of national economy', 'lifelines of national economy']::text[]),
(272, '10', 'geography', null, 10, '{10}', 'Bihar: Agriculture and Forest Resources', 'बिहार: कृषि एवं वन संसाधन', array['बिहार कृषि एवं वन संसाधन', 'कृषि एवं वन संसाधन', 'bihar krishi evam van sansadhan']::text[]),
(273, '10', 'geography', null, 11, '{11}', 'Map Study', 'मानचित्र अध्ययन', array['map study', 'map work', 'मानचित्र', 'manchitra adhyayan']::text[]),
(274, '10', 'political science', null, 1, '{1}', 'Power Sharing in Democracy', 'लोकतंत्र में सत्ता की साझेदारी', array['power sharing', 'सत्ता की साझेदारी', 'loktantra me satta ki sajhedari', 'satta ki sajhedari']::text[]),
(275, '10', 'political science', null, 2, '{2}', 'Working of Power Sharing', 'सत्ता में साझेदारी की कार्यप्रणाली', array['सत्ता में साझेदारी', 'satta me sajhedari ki karyapranali', 'federalism', 'संघवाद']::text[]),
(276, '10', 'political science', null, 3, '{3}', 'Competition and Struggle in Democracy', 'लोकतंत्र में प्रतिस्पर्धा एवं संघर्ष', array['लोकतंत्र में प्रतिस्पर्धा', 'loktantra me pratispardha', 'political party', 'political parties', 'राजनीतिक दल', 'popular struggle and movement']::text[]),
(277, '10', 'political science', null, 4, '{4}', 'Achievements of Democracy', 'लोकतंत्र की उपलब्धियाँ', array['outcome of democracy', 'outcomes of democracy', 'लोकतंत्र के परिणाम', 'loktantra ki uplabdhiyan']::text[]),
(278, '10', 'political science', null, 5, '{5}', 'Challenges of Democracy', 'लोकतंत्र की चुनौतियाँ', array['challenge of democracy', 'challenge to democracy', 'loktantra ki chunautiyan']::text[]),
(279, '10', 'political science', null, 6, '{6}', 'Gender, Religion and Caste', 'जाति, धर्म और लैंगिक मसले', array['gender religion and caste', 'gender religion caste']::text[]),
(280, '10', 'economics', null, 1, '{1}', 'History of Economy and its Development', 'अर्थव्यवस्था एवं इसके विकास का इतिहास', array['अर्थव्यवस्था और विकास का इतिहास', 'अर्थव्यवस्था एवं इसके विकास', 'विकास का इतिहास', 'arthvyavastha evam iske vikas', 'development', 'sectors of indian economy', 'sector of indian economy']::text[]),
(281, '10', 'economics', null, 2, '{2}', 'Income of State and Nation', 'राज्य एवं राष्ट्र की आय', array['राज्य और राष्ट्र की आय', 'rajya evam rashtra ki aay', 'rajy evam rashtra ki aay']::text[]),
(282, '10', 'economics', null, 3, '{3}', 'Currency, Savings and Credit', 'मुद्रा, बचत एवं साख', array['मुद्रा बचत और साख', 'currency saving and credit', 'mudra bachat', 'money and credit']::text[]),
(283, '10', 'economics', null, 4, '{4}', 'Our Financial Institutions', 'हमारी वित्तीय संस्थाएँ', array['our financial institution', 'वित्तीय संस्थाएँ', 'hamari vittiya sansthayen']::text[]),
(284, '10', 'economics', null, 5, '{5}', 'Employment and Services', 'रोजगार एवं सेवाएँ', array['रोजगार और सेवाएं', 'rojgar evam sevaye', 'employment and service']::text[]),
(285, '10', 'economics', null, 6, '{6}', 'Globalisation', 'वैश्वीकरण', array['globalization', 'vaishvikaran', 'globalisation and indian economy', 'globalization and indian economy', 'globalization and the indian economy']::text[]),
(286, '10', 'economics', null, 7, '{7}', 'Consumer Awareness and Protection', 'उपभोक्ता जागरण एवं संरक्षण', array['उपभोक्ता जागरण', 'consumer awareness', 'consumer right', 'upbhokta jagran', 'उपभोक्ता संरक्षण']::text[]),
(287, '10', 'disaster management', null, 1, '{1}', 'Natural Disaster: An Introduction', 'प्राकृतिक आपदा: एक परिचय', array['प्राकृतिक आपदा', 'आपदा प्रबंधन', 'aapda prabandhan', 'disaster management']::text[]),
(288, '10', 'hindi', 'गोधूलि गद्यखंड', 1, '{1}', 'Shram Vibhajan Aur Jati Pratha', 'श्रम विभाजन और जाति प्रथा', array['श्रम विभाजन', 'shram vibhajan']::text[]),
(289, '10', 'hindi', 'गोधूलि गद्यखंड', 2, '{2}', 'Vish Ke Dant', 'विष के दाँत', array['विष के दांत']::text[]),
(290, '10', 'hindi', 'गोधूलि गद्यखंड', 3, '{3}', 'Bharat Se Hum Kya Seekhen', 'भारत से हम क्या सीखें', array['भारत में हम क्या सीखें', 'bharat me ham kya sikhe', 'bharat se ham kya sikhe']::text[]),
(291, '10', 'hindi', 'गोधूलि गद्यखंड', 4, '{4}', 'Nakhun Kyon Badhte Hain', 'नाखून क्यों बढ़ते हैं', array['नाखून क्यों', 'nakhun kyu badhte hai', 'nakhun kyon']::text[]),
(292, '10', 'hindi', 'गोधूलि गद्यखंड', 5, '{5}', 'Nagari Lipi', 'नागरी लिपि', array['nagri lipi']::text[]),
(293, '10', 'hindi', 'गोधूलि गद्यखंड', 6, '{6}', 'Bahadur', 'बहादुर', array['bahadur hindi kahani', 'हिंदी कहानी बहादुर']::text[]),
(294, '10', 'hindi', 'गोधूलि गद्यखंड', 7, '{7}', 'Parampara Ka Mulyankan', 'परंपरा का मूल्यांकन', array['परम्परा का मूल्यांकन', 'parampra ka mulyankan']::text[]),
(295, '10', 'hindi', 'गोधूलि गद्यखंड', 8, '{8}', 'Jit Jit Main Nirkhat Hun', 'जित-जित मैं निरखत हूँ', array['जित जित मैं निरखत', 'पंडित बिरजू महाराज', 'birju maharaj', 'बिरजू महाराज']::text[]),
(296, '10', 'hindi', 'गोधूलि गद्यखंड', 9, '{9}', 'Aavinyon', 'आविन्यों', array['aavinyo', 'avinyon', 'आविन्यो']::text[]),
(297, '10', 'hindi', 'गोधूलि गद्यखंड', 10, '{10}', 'Machhli', 'मछली', array['machhli kahani', 'machli kahani']::text[]),
(298, '10', 'hindi', 'गोधूलि गद्यखंड', 11, '{11}', 'Naubatkhane Mein Ibadat', 'नौबतखाने में इबादत', array['नौबत खाने में इबादत', 'bismillah khan']::text[]),
(299, '10', 'hindi', 'गोधूलि गद्यखंड', 12, '{12}', 'Shiksha Aur Sanskriti', 'शिक्षा और संस्कृति', array['शिक्षा एवं संस्कृति']::text[]),
(300, '10', 'hindi', 'गोधूलि काव्यखंड', 1, '{1}', 'Ram Nam Binu Birthe Jagi Janma', 'राम नाम बिनु बिरथे जगि जनमा', array['राम नाम बिनु बिरथे जगि जन्मा', 'राम नाम बिनु', 'ram naam binu', 'गुरु नानक', 'guru nanak', 'जो नर दुख में दुख नहिं मानै']::text[]),
(301, '10', 'hindi', 'गोधूलि काव्यखंड', 2, '{2}', 'Prem Ayani Shri Radhika', 'प्रेम-अयनि श्री राधिका', array['प्रेम अयनी श्री राधिका', 'रसखान', 'करील के कुंजन', 'raskhan']::text[]),
(302, '10', 'hindi', 'गोधूलि काव्यखंड', 3, '{3}', 'Ati Sudho Sneh Ko Marag Hai', 'अति सूधो सनेह को मारग है', array['अति सूधो स्नेह को मार्ग है', 'अति सूधो', 'ati sudho', 'घनानंद', 'मो अंसुवानिहिं लै बरसौ']::text[]),
(303, '10', 'hindi', 'गोधूलि काव्यखंड', 4, '{4}', 'Swadeshi', 'स्वदेशी', array['swadeshi kavita']::text[]),
(304, '10', 'hindi', 'गोधूलि काव्यखंड', 5, '{5}', 'Bharatmata', 'भारतमाता', array['भारत माता', 'भारतमाता ग्रामवासिनी', 'bharat mata', 'bhatatmata', 'bharatmata kavita']::text[]),
(305, '10', 'hindi', 'गोधूलि काव्यखंड', 6, '{6}', 'Jantantra Ka Janm', 'जनतंत्र का जन्म', array['jantantra ka janam']::text[]),
(306, '10', 'hindi', 'गोधूलि काव्यखंड', 7, '{7}', 'Hiroshima', 'हिरोशिमा', array['heroshima']::text[]),
(307, '10', 'hindi', 'गोधूलि काव्यखंड', 8, '{8}', 'Ek Vriksh Ki Hatya', 'एक वृक्ष की हत्या', array['vriksh ki hatya']::text[]),
(308, '10', 'hindi', 'गोधूलि काव्यखंड', 9, '{9}', 'Hamari Neend', 'हमारी नींद', array['hamari nind']::text[]),
(309, '10', 'hindi', 'गोधूलि काव्यखंड', 10, '{10}', 'Akshar Gyan', 'अक्षर-ज्ञान', array['अक्षर ज्ञान', 'akshar gyan']::text[]),
(310, '10', 'hindi', 'गोधूलि काव्यखंड', 11, '{11}', 'Lautkar Aaunga Phir', 'लौटकर आऊँगा फिर', array['लौटकर आउंगा फिर', 'laut kar aaunga phir']::text[]),
(311, '10', 'hindi', 'गोधूलि काव्यखंड', 12, '{12}', 'Mere Bina Tum Prabhu', 'मेरे बिना तुम प्रभु', array['मेरे बिना तुम']::text[]),
(312, '10', 'hindi', 'वर्णिका', 1, '{1}', 'Dahi Wali Mangamma', 'दही वाली मंगम्मा', array['dahi wali mangamma story']::text[]),
(313, '10', 'hindi', 'वर्णिका', 2, '{2}', 'Dhahte Vishwas', 'ढहते विश्वास', array['dhahte vishvash']::text[]),
(314, '10', 'hindi', 'वर्णिका', 3, '{3}', 'Maa', 'माँ (वर्णिका)', array['माँ वर्णिका कहानी', 'माँ कहानी वर्णिका', 'maa story hindi', 'माँ कहानी', 'maa kahani', 'माँ हिंदी कहानी']::text[]),
(315, '10', 'hindi', 'वर्णिका', 4, '{4}', 'Nagar', 'नगर (वर्णिका)', array['नगर कहानी', 'नगर वर्णिका', 'nagar kahani', 'nagar story']::text[]),
(316, '10', 'hindi', 'वर्णिका', 5, '{5}', 'Dharti Kab Tak Ghumegi', 'धरती कब तक घूमेगी', array['घरती कब तक घूमेगी', 'dharti kab tak']::text[]),
(317, '10', 'sanskrit', 'पीयूषम्', 1, '{1}', 'Mangalam', 'मङ्गलम्', array['मंगलम', 'मंगलम पाठ', 'manglam', 'mangalam paath']::text[]),
(318, '10', 'sanskrit', 'पीयूषम्', 2, '{2}', 'Pataliputra Vaibhavam', 'पाटलिपुत्रवैभवम्', array['पाटलिपुत्र वैभवम', 'पाटलिपुत्रवैभवं', 'pataliputr', 'paatliputra vaibhavam', 'patliputra vaibhvam', 'पाटलिपुत्र']::text[]),
(319, '10', 'sanskrit', 'पीयूषम्', 3, '{3}', 'Alas Katha', 'अलसकथा', array['अलस कथा', 'alaskatha']::text[]),
(320, '10', 'sanskrit', 'पीयूषम्', 4, '{4}', 'Sanskrit Sahitye Lekhikah', 'संस्कृतसाहित्ये लेखिकाः', array['संस्कृत साहित्य लेखिका', 'संस्कृतसाहित्ये लेखिका', 'sanskrit sahitye lekhika', 'संस्कृत साहित्ये']::text[]),
(321, '10', 'sanskrit', 'पीयूषम्', 5, '{5}', 'Bharat Mahima', 'भारतमहिमा', array['भारत महिमा', 'bharatmahima']::text[]),
(322, '10', 'sanskrit', 'पीयूषम्', 6, '{6}', 'Bharatiya Sanskarah', 'भारतीयसंस्काराः', array['भारतीय संस्कारा', 'भारतीयसंस्कारा', 'bhartiya sanskar', 'भारतीय संस्कार']::text[]),
(323, '10', 'sanskrit', 'पीयूषम्', 7, '{7}', 'Niti Shlokah', 'नीतिश्लोकाः', array['नीति श्लोक', 'नीतिश्लोका', 'niti shloka', 'niti sloka', 'nitishloka']::text[]),
(324, '10', 'sanskrit', 'पीयूषम्', 8, '{8}', 'Karmaveer Katha', 'कर्मवीर कथा', array['कर्मवीरकथा', 'karmveer katha']::text[]),
(325, '10', 'sanskrit', 'पीयूषम्', 9, '{9}', 'Swami Dayanandah', 'स्वामी दयानन्दः', array['स्वामी दयानंद', 'स्वामी दयानन्द', 'swami dayanand']::text[]),
(326, '10', 'sanskrit', 'पीयूषम्', 10, '{10}', 'Mandakini Varnanam', 'मन्दाकिनीवर्णनम्', array['मंदाकिनी वर्णनम', 'मन्दाकिनी', 'mandakini varnam', 'mandakini varnan']::text[]),
(327, '10', 'sanskrit', 'पीयूषम्', 11, '{11}', 'Vyaghra Pathik Katha', 'व्याघ्रपथिककथा', array['व्याघ्रपथिक कथा', 'व्याघ्र पथिक कथा', 'vyagra pathik katha']::text[]),
(328, '10', 'sanskrit', 'पीयूषम्', 12, '{12}', 'Karnasya Danveerata', 'कर्णस्य दानवीरता', array['karnasya danvirta']::text[]),
(329, '10', 'sanskrit', 'पीयूषम्', 13, '{13}', 'Vishwa Shanti', 'विश्वशांतिः', array['विश्वशांति', 'विश्व शांति', 'vishwa shanti', 'vishvshanti']::text[]),
(330, '10', 'sanskrit', 'पीयूषम्', 14, '{14}', 'Shastrakarah', 'शास्त्रकाराः', array['शास्त्रकारा', 'shastrakara']::text[]),
(331, '10', 'english', 'Panorama (Prose)', 1, '{1}', 'The Pace for Living', 'जीवन की गति', array['pace for living', 'pace of living']::text[]),
(332, '10', 'english', 'Panorama (Prose)', 2, '{2}', 'Me and the Ecology Bit', 'मैं और पारिस्थितिकी', array['ecology bit']::text[]),
(333, '10', 'english', 'Panorama (Prose)', 3, '{3}', 'Gillu', 'गिल्लू', array['gillu']::text[]),
(334, '10', 'english', 'Panorama (Prose)', 4, '{4}', 'What Is Wrong with Indian Films', 'भारतीय फिल्मों में क्या कमी है', array['wrong with indian film', 'what is wrong with indian film']::text[]),
(335, '10', 'english', 'Panorama (Prose)', 5, '{5}', 'Acceptance Speech', 'स्वीकृति भाषण', array['acceptance speech']::text[]),
(336, '10', 'english', 'Panorama (Prose)', 6, '{6}', 'Once Upon a Time', 'एक समय की बात', array['once upon a time']::text[]),
(337, '10', 'english', 'Panorama (Prose)', 7, '{7}', 'The Unity of Indian Culture', 'भारतीय संस्कृति की एकता', array['unity of indian culture']::text[]),
(338, '10', 'english', 'Panorama (Prose)', 8, '{8}', 'Little Girls Wiser than Men', 'छोटी लड़कियाँ पुरुषों से समझदार', array['little girl wiser than men', 'little girls wiser']::text[]),
(339, '10', 'english', 'Panorama (Poetry)', 1, '{1}', 'God Made the Country', 'ईश्वर ने देश बनाया', array['god made country', 'god made the country']::text[]),
(340, '10', 'english', 'Panorama (Poetry)', 2, '{2}', 'Ode on Solitude', 'एकांत पर स्तुति', array['ode on solitude', 'ode solitude']::text[]),
(341, '10', 'english', 'Panorama (Poetry)', 3, '{3}', 'Polythene Bag', 'पॉलिथीन बैग', array['polythene bag']::text[]),
(342, '10', 'english', 'Panorama (Poetry)', 4, '{4}', 'Thinner Than a Crescent', 'नवचंद्र से भी पतली', array['thinner than a crescent', 'thinner than crescent']::text[]),
(343, '10', 'english', 'Panorama (Poetry)', 5, '{5}', 'The Empty Heart', 'खाली दिल', array['empty heart']::text[]),
(344, '10', 'english', 'Panorama (Poetry)', 6, '{6}', 'Koel (The Black Cuckoo)', 'कोयल', array['the black cuckoo', 'black cuckoo']::text[]),
(345, '10', 'english', 'Panorama (Poetry)', 7, '{7}', 'The Sleeping Porter', 'सोता हुआ कुली', array['sleeping porter']::text[]),
(346, '10', 'english', 'Panorama (Poetry)', 8, '{8}', 'Martha', 'मार्था', array['martha poem']::text[]),
(347, '10', 'english', 'First Flight', 1, '{1}', 'A Letter to God', 'ईश्वर को पत्र', array['letter to god']::text[]),
(348, '10', 'english', 'First Flight', 2, '{2}', 'Nelson Mandela: Long Walk to Freedom', 'नेल्सन मंडेला', array['long walk to freedom', 'nelson mandela']::text[]),
(349, '10', 'english', 'First Flight', 3, '{3}', 'Two Stories about Flying', 'उड़ान की दो कहानियाँ', array['two story about flying', 'his first flight', 'black aeroplane']::text[]),
(350, '10', 'english', 'First Flight', 4, '{4}', 'From the Diary of Anne Frank', 'ऐन फ्रैंक की डायरी', array['diary of anne frank', 'anne frank']::text[]),
(351, '10', 'english', 'First Flight', 5, '{5}', 'Glimpses of India', 'भारत की झलकियाँ', array['glimpse of india']::text[]),
(352, '10', 'english', 'First Flight', 6, '{6}', 'Mijbil the Otter', 'मिज्बिल ऊदबिलाव', array['mijbil otter', 'mijbil']::text[]),
(353, '10', 'english', 'First Flight', 7, '{7}', 'Madam Rides the Bus', 'मैडम की बस यात्रा', array['madam ride bus', 'madam rides the bus']::text[]),
(354, '10', 'english', 'First Flight', 8, '{8}', 'The Sermon at Benares', 'बनारस का उपदेश', array['sermon at benares']::text[]),
(355, '10', 'english', 'First Flight', 9, '{9}', 'The Proposal', 'प्रस्ताव', array['the proposal']::text[]),
(356, '10', 'english', 'First Flight', 10, '{10}', 'Dust of Snow and Fire and Ice', 'डस्ट ऑफ स्नो', array['dust of snow', 'fire and ice']::text[]),
(357, '10', 'english', 'First Flight', 11, '{11}', 'A Tiger in the Zoo', 'चिड़ियाघर में बाघ', array['tiger in the zoo', 'tiger zoo']::text[]),
(358, '10', 'english', 'First Flight', 12, '{12}', 'The Ball Poem', 'गेंद की कविता', array['ball poem']::text[]),
(359, '10', 'english', 'First Flight', 13, '{13}', 'Amanda!', 'अमांडा', array['amanda']::text[]),
(360, '10', 'english', 'First Flight', 14, '{14}', 'The Tale of Custard the Dragon', 'कस्टर्ड ड्रैगन', array['custard the dragon']::text[]),
(361, '10', 'english', 'Footprints without Feet', 1, '{1}', 'A Triumph of Surgery', 'शल्य चिकित्सा की विजय', array['triumph of surgery']::text[]),
(362, '10', 'english', 'Footprints without Feet', 2, '{2}', 'The Thief''s Story', 'चोर की कहानी', array['thief story', 'the thief story']::text[]),
(363, '10', 'english', 'Footprints without Feet', 3, '{3}', 'The Midnight Visitor', 'आधी रात का मेहमान', array['midnight visitor']::text[]),
(364, '10', 'english', 'Footprints without Feet', 4, '{4}', 'A Question of Trust', 'भरोसे का सवाल', array['question of trust']::text[]),
(365, '10', 'english', 'Footprints without Feet', 5, '{5}', 'Footprints without Feet', 'बिना पैरों के पदचिह्न', array['footprint without foot', 'footprints without feet']::text[]),
(366, '10', 'english', 'Footprints without Feet', 6, '{6}', 'The Making of a Scientist', 'एक वैज्ञानिक का निर्माण', array['making of a scientist', 'making of scientist']::text[]),
(367, '10', 'english', 'Footprints without Feet', 7, '{7}', 'The Necklace', 'हार', array['the necklace']::text[]),
(368, '10', 'english', 'Footprints without Feet', 8, '{8}', 'Bholi', 'भोली', array['bholi']::text[]),
(369, '10', 'english', 'Footprints without Feet', 9, '{9}', 'The Book That Saved the Earth', 'पुस्तक जिसने पृथ्वी को बचाया', array['book that saved earth', 'book that saved the earth']::text[]),
(370, '9', 'physics', null, 1, '{1}', 'Motion', 'गति', array['motion', 'uniform circular motion', 'equation of motion', 'गति के समीकरण']::text[]),
(371, '9', 'physics', null, 2, '{2}', 'Force and Laws of Motion', 'बल तथा गति के नियम', array['force and law of motion', 'law of motion', 'force and laws of motion', 'बल और गति के नियम', 'गति के नियम', 'conservation of momentum', 'bal tatha gati ke niyam']::text[]),
(372, '9', 'physics', null, 3, '{3}', 'Gravitation', 'गुरुत्वाकर्षण', array['gravitation', 'gurutvakarshan', 'thrust and pressure', 'archimedes principle', 'उत्प्लावन']::text[]),
(373, '9', 'physics', null, 4, '{4}', 'Work and Energy', 'कार्य, ऊर्जा और शक्ति', array['work and energy', 'work energy and power', 'work energy power', 'कार्य ऊर्जा', 'कार्य तथा ऊर्जा', 'karya urja']::text[]),
(374, '9', 'physics', null, 5, '{5}', 'Sound', 'ध्वनि', array['sound', 'dhvani', 'dhwani']::text[]),
(375, '9', 'physics', null, 6, '{6}', 'Science and Measurement', 'विज्ञान और मापन', array['विज्ञान एवं मापन', 'measurement', 'science and measurement', 'vigyan aur mapan']::text[]),
(376, '9', 'chemistry', null, 1, '{1}', 'Matter in Our Surroundings', 'हमारे आस-पास के पदार्थ', array['matter in our surrounding', 'matter our surrounding', 'हमारे आस पास के पदार्थ', 'हमारे परिवेश के पदार्थ', 'hamare aas pas ke padarth']::text[]),
(377, '9', 'chemistry', null, 2, '{2}', 'Is Matter Around Us Pure', 'पदार्थ का वर्गीकरण', array['is matter around us pure', 'matter around us pure', 'क्या हमारे आस पास के पदार्थ शुद्ध हैं', 'classification of matter', 'padarth ka vargikaran']::text[]),
(378, '9', 'chemistry', null, 3, '{3}', 'Atoms and Molecules', 'परमाणु, अणु और आयन', array['atom and molecule', 'atom molecule and ion', 'परमाणु एवं अणु', 'अणु और परमाणु', 'mole concept']::text[]),
(379, '9', 'chemistry', null, 4, '{4}', 'Structure of the Atom', 'परमाणु की संरचना', array['structure of atom', 'atomic structure', 'परमाणु संरचना', 'parmanu ki sanrachna']::text[]),
(380, '9', 'chemistry', null, 5, '{5}', 'Natural Resources', 'प्राकृतिक संसाधन', array['natural resource', 'prakritik sansadhan']::text[]),
(381, '9', 'biology', null, 1, '{1}', 'The Fundamental Unit of Life', 'कोशिका: जीवन की मौलिक इकाई', array['fundamental unit of life', 'cell', 'कोशिका', 'koshika', 'जीवन की मौलिक इकाई']::text[]),
(382, '9', 'biology', null, 2, '{2}', 'Tissues', 'ऊतक', array['tissue', 'उत्तक', 'उतक', 'utak', 'uttak']::text[]),
(383, '9', 'biology', null, 3, '{3}', 'Diversity in Living Organisms', 'जीवों में विविधता', array['diversity in living organism', 'diversity living organism', 'jivon mein vividhata', 'kingdom animalia']::text[]),
(384, '9', 'biology', null, 4, '{4}', 'Why Do We Fall Ill', 'स्वास्थ्य एवं रोग', array['health and disease', 'why do we fall ill', 'हम बीमार क्यों होते हैं', 'स्वास्थ्य और रोग', 'swasthya evam rog']::text[]),
(385, '9', 'biology', null, 5, '{5}', 'Improvement in Food Resources', 'खाद्य संसाधन', array['improvement in food resource', 'food resource', 'खाद्य संसाधनों में सुधार', 'khadya sansadhan']::text[]),
(386, '9', 'maths', null, 1, '{1}', 'Number Systems', 'संख्या पद्धति', array['number system', 'संख्या प्रणाली', 'sankhya paddhati']::text[]),
(387, '9', 'maths', null, 2, '{2}', 'Polynomials', 'बहुपद', array['polynomial', 'bahupad']::text[]),
(388, '9', 'maths', null, 3, '{3}', 'Coordinate Geometry', 'निर्देशांक ज्यामिति', array['coordinate geometry', 'co ordinate geometry', 'nirdeshank jyamiti']::text[]),
(389, '9', 'maths', null, 4, '{4}', 'Linear Equations in Two Variables', 'दो चरों वाले रैखिक समीकरण', array['linear equation in two variable', 'linear equation in 2 variable', 'linear equation', 'दो चर वाले रैखिक समीकरण', 'दो चरों वाला रैखिक समीकरण', 'रैखिक समीकरण']::text[]),
(390, '9', 'maths', null, 5, '{5}', 'Introduction to Euclid''s Geometry', 'यूक्लिड की ज्यामिति का परिचय', array['euclid geometry', 'यूक्लिड की ज्यामिति', 'यूक्लिड ज्यामिति']::text[]),
(391, '9', 'maths', null, 6, '{6}', 'Lines and Angles', 'रेखाएँ और कोण', array['line and angle', 'रेखा और कोण', 'rekha aur kon']::text[]),
(392, '9', 'maths', null, 7, '{7}', 'Triangles', 'त्रिभुज', array['triangle', 'tribhuj']::text[]),
(393, '9', 'maths', null, 8, '{8}', 'Quadrilaterals', 'चतुर्भुज', array['quadrilateral', 'chaturbhuj']::text[]),
(394, '9', 'maths', null, 9, '{9}', 'Areas of Parallelograms and Triangles', 'समांतर चतुर्भुज और त्रिभुजों के क्षेत्रफल', array['area of parallelogram and triangle', 'area of parallelogram', 'समांतर चतुर्भुज एवं त्रिभुज के क्षेत्रफल']::text[]),
(395, '9', 'maths', null, 10, '{10}', 'Circles', 'वृत्त', array['circle', 'vrit', 'vritt']::text[]),
(396, '9', 'maths', null, 11, '{11}', 'Constructions', 'रचनाएँ', array['construction', 'रचना']::text[]),
(397, '9', 'maths', null, 12, '{12}', 'Heron''s Formula', 'हीरोन का सूत्र', array['heron formula', 'हीरोन सूत्र', 'हेरोन का सूत्र', 'heron ka sutra']::text[]),
(398, '9', 'maths', null, 13, '{13}', 'Surface Areas and Volumes', 'पृष्ठीय क्षेत्रफल और आयतन', array['surface area and volume', 'पृष्ठीय क्षेत्रफल एवं आयतन']::text[]),
(399, '9', 'maths', null, 14, '{14}', 'Statistics', 'सांख्यिकी', array['statistic', 'sankhyiki']::text[]),
(400, '9', 'maths', null, 15, '{15}', 'Probability', 'प्रायिकता', array['prayikta']::text[]),
(401, '9', 'history', null, 1, '{1}', 'Geographical Discoveries', 'भौगोलिक खोजें', array['भौगोलिक खोज', 'bhaugolik khoj']::text[]),
(402, '9', 'history', null, 2, '{2}', 'American War of Independence', 'अमेरिकी स्वतंत्रता संग्राम', array['अमेरिकी स्वतंत्रता', 'american war of independence']::text[]),
(403, '9', 'history', null, 3, '{3}', 'The French Revolution', 'फ्रांस की क्रांति', array['french revolution', 'फ्रांसीसी क्रांति', 'france ki kranti']::text[]),
(404, '9', 'history', null, 4, '{4}', 'History of World Wars', 'विश्वयुद्धों का इतिहास', array['विश्व युद्ध का इतिहास', 'विश्वयुद्ध', 'world war']::text[]),
(405, '9', 'history', null, 5, '{5}', 'Nazism and the Rise of Hitler', 'नाजीवाद', array['nazism and rise of hitler', 'nazism', 'नाजीवाद और हिटलर', 'हिटलर का उदय']::text[]),
(406, '9', 'history', null, 6, '{6}', 'Forest Society and Colonialism', 'वन्य समाज और उपनिवेशवाद', array['forest society and colonialism', 'forest society', 'वन समाज', 'वन्य समाज']::text[]),
(407, '9', 'history', null, 7, '{7}', 'Efforts for Peace', 'शांति के प्रयास', array['shanti ke prayas']::text[]),
(408, '9', 'history', null, 8, '{8}', 'Agriculture and Farming Society', 'कृषि और खेतिहर समाज', array['कृषक समाज', 'खेतिहर समाज']::text[]),
(409, '9', 'history', null, 9, '{9}', 'Socialism in Europe and the Russian Revolution', 'यूरोप में समाजवाद और रूसी क्रांति', array['socialism in europe', 'russian revolution', 'रूसी क्रांति']::text[]),
(410, '9', 'history', null, 10, '{10}', 'Pastoralists in the Modern World', 'आधुनिक विश्व में चरवाहे', array['pastoralist']::text[]),
(411, '9', 'geography', null, 1, '{1}', 'India: Size and Location', 'भारत: स्थिति एवं विस्तार', array['स्थिति एवं विस्तार', 'india size and location', 'भारत की स्थिति एवं विस्तार', 'sthiti evam vistar']::text[]),
(412, '9', 'geography', null, 2, '{2}', 'Physical Features of India', 'भौतिक स्वरूप: संरचना एवं उच्चावच', array['physical feature of india', 'भौतिक स्वरूप', 'संरचना एवं उच्चावच', 'भारत का भौतिक स्वरूप']::text[]),
(413, '9', 'geography', null, 3, '{3}', 'Drainage', 'अपवाह स्वरूप', array['drainage', 'अपवाह', 'अपवाह तंत्र']::text[]),
(414, '9', 'geography', null, 4, '{4}', 'Climate', 'जलवायु', array['climate', 'jalvayu', 'atmosphere and climate']::text[]),
(415, '9', 'geography', null, 5, '{5}', 'Natural Vegetation and Wildlife', 'प्राकृतिक वनस्पति एवं वन्य प्राणी', array['natural vegetation', 'प्राकृतिक वनस्पति', 'natural vegetation and wild life']::text[]),
(416, '9', 'geography', null, 6, '{6}', 'Population', 'जनसंख्या', array['population', 'jansankhya']::text[]),
(417, '9', 'political science', null, 1, '{1}', 'Evolution of Democracy', 'लोकतंत्र का क्रमिक विकास', array['लोकतंत्र का क्रमिक', 'loktantra ka kramik vikas']::text[]),
(418, '9', 'political science', null, 2, '{2}', 'What Is Democracy? Why Democracy?', 'लोकतंत्र क्या और क्यों', array['what is democracy', 'why democracy', 'democracy', 'लोकतंत्र क्या', 'loktantra kya aur kyon']::text[]),
(419, '9', 'political science', null, 3, '{3}', 'Constitutional Design', 'संविधान निर्माण', array['constitutional design', 'संविधान का निर्माण']::text[]),
(420, '9', 'political science', null, 4, '{4}', 'Electoral Politics', 'चुनावी राजनीति', array['electoral politics', 'election', 'चुनाव']::text[]),
(421, '9', 'political science', null, 5, '{5}', 'Working of Institutions', 'संसदीय लोकतंत्र की संस्थाएँ', array['working of institution', 'संसदीय लोकतंत्र', 'संस्थाओं का कामकाज']::text[]),
(422, '9', 'political science', null, 6, '{6}', 'Democratic Rights', 'लोकतांत्रिक अधिकार', array['democratic right']::text[]),
(423, '9', 'economics', null, 1, '{1}', 'The Story of Village Palampur', 'बिहार के एक गाँव की कहानी', array['village palampur', 'पालमपुर', 'बिहार के एक गांव', 'bihar ke ek gaon ki kahani']::text[]),
(424, '9', 'economics', null, 2, '{2}', 'People as Resource', 'मानव एक संसाधन', array['people as resource', 'people as a resource', 'मानव संसाधन', 'संसाधन के रूप में लोग']::text[]),
(425, '9', 'economics', null, 3, '{3}', 'Poverty as a Challenge', 'गरीबी', array['poverty as challenge', 'poverty', 'गरीबी एक चुनौती', 'निर्धनता']::text[]),
(426, '9', 'economics', null, 4, '{4}', 'Unemployment', 'बेकारी', array['unemployment', 'बेरोजगारी']::text[]),
(427, '9', 'economics', null, 5, '{5}', 'Food Security in India', 'कृषि, खाद्यान्न सुरक्षा एवं गुणवत्ता', array['food security', 'खाद्यान्न सुरक्षा', 'खाद्य सुरक्षा']::text[]),
(428, '9', 'economics', null, 6, '{6}', 'Agricultural Labourers', 'कृषक मजदूर', array['कृषक मजदूरों की समस्याएँ']::text[]),
(429, '9', 'hindi', 'गोधूलि', 1, '{1}', 'Kahani Ka Plot', 'कहानी का प्लॉट', array['कहानी का प्लाट']::text[]),
(430, '9', 'hindi', 'गोधूलि', 2, '{2}', 'Bharat Ka Puratan Vidyapeeth Nalanda', 'भारत का पुरातन विद्यापीठ: नालंदा', array['नालंदा', 'nalanda']::text[]),
(431, '9', 'hindi', 'गोधूलि', 3, '{3}', 'Gram Geet Ka Marm', 'ग्राम-गीत का मर्म', array['ग्राम गीत का मर्म', 'ग्राम गीत']::text[]),
(432, '9', 'hindi', 'गोधूलि', 4, '{4}', 'Lal Paan Ki Begum', 'लाल पान की बेगम', array['लालपान की बेगम']::text[]),
(433, '9', 'hindi', 'गोधूलि', 5, '{5}', 'Raidas Ke Pad', 'रैदास के पद', array['रैदास', 'raidas']::text[]),
(434, '9', 'hindi', 'गोधूलि', 6, '{6}', 'Manjhan Ke Pad', 'मंझन के पद', array['मंझन']::text[]),
(435, '9', 'hindi', 'गोधूलि', 7, '{7}', 'Guru Govind Singh Ke Pad', 'गुरु गोविंद सिंह के पद', array['गुरु गोविंद सिंह']::text[]),
(436, '9', 'sanskrit', 'पीयूषम्', 1, '{1}', 'Ish Stuti', 'ईशस्तुतिः', array['ईशस्तुति', 'ईश स्तुति']::text[]),
(437, '9', 'sanskrit', 'पीयूषम्', 2, '{2}', 'Lobhavishtah Chakradharah', 'लोभाविष्टः चक्रधरः', array['लोभाविष्ट चक्रधर', 'लोभाविष्ट']::text[]),
(438, '9', 'sanskrit', 'पीयूषम्', 3, '{3}', 'Yaksh Yudhishthir Samvadah', 'यक्षयुधिष्ठिर संवादः', array['यक्ष युधिष्ठिर संवाद']::text[]),
(439, '9', 'english', 'Panorama', 1, '{1}', 'Dharam Juddha', 'धरम युद्ध', array['dharam juddha', 'dharam yudh']::text[]),
(440, '9', 'english', 'Panorama', 2, '{2}', 'Yayati', 'ययाति', array['yayati']::text[]),
(441, '9', 'english', 'Panorama', 3, '{3}', 'The Grandmother', 'दादी माँ', array['grandmother']::text[]),
(442, '9', 'english', 'Beehive', 1, '{1}', 'The Fun They Had', 'द फन दे हैड', array['fun they had']::text[]),
(443, '9', 'english', 'Beehive', 2, '{2}', 'The Sound of Music', 'संगीत की ध्वनि', array['sound of music']::text[]),
(444, '9', 'english', 'Beehive', 3, '{3}', 'The Little Girl', 'छोटी लड़की', array['little girl']::text[]),
(445, '9', 'english', 'Beehive', 4, '{4}', 'A Truly Beautiful Mind', 'सचमुच सुंदर मन', array['truly beautiful mind']::text[]),
(446, '9', 'english', 'Beehive', 5, '{5}', 'The Snake and the Mirror', 'साँप और आईना', array['snake and mirror', 'snake and the mirror']::text[]),
(447, '9', 'english', 'Beehive', 6, '{6}', 'My Childhood', 'मेरा बचपन', array['my childhood']::text[]),
(448, '9', 'english', 'Beehive', 7, '{7}', 'Reach for the Top', 'शिखर तक', array['reach for top', 'reach for the top']::text[]),
(449, '9', 'english', 'Beehive', 8, '{8}', 'Kathmandu', 'काठमांडू', array['kathmandu']::text[]),
(450, '9', 'english', 'Beehive', 10, '{10}', 'A Slumber Did My Spirit Seal', 'मेरी आत्मा की निद्रा', array['slumber did my spirit seal']::text[]),
(451, '9', 'english', 'Beehive', 11, '{11}', 'The Road Not Taken', 'न चुनी गई राह', array['road not taken']::text[]),
(452, '9', 'english', 'Beehive', 12, '{12}', 'The Lake Isle of Innisfree', 'इनिसफ्री द्वीप', array['lake isle of innisfree']::text[]),
(453, '9', 'english', 'Beehive', 13, '{13}', 'A Legend of the Northland', 'उत्तरी प्रदेश की कथा', array['legend of northland']::text[]),
(454, '9', 'english', 'Beehive', 14, '{14}', 'No Men Are Foreign', 'कोई पराया नहीं', array['no men are foreign', 'no man are foreign']::text[]),
(455, '9', 'english', 'Beehive', 9, '{9}', 'If I Were You', 'अगर मैं तुम होता', array['if i were you']::text[]),
(456, '9', 'english', 'Moments', 1, '{1}', 'The Lost Child', 'खोया हुआ बच्चा', array['lost child']::text[]),
(457, '9', 'english', 'Moments', 2, '{2}', 'The Adventures of Toto', 'टोटो के कारनामे', array['adventure of toto']::text[]),
(458, '9', 'english', 'Moments', 3, '{3}', 'In the Kingdom of Fools', 'मूर्खों का राज्य', array['kingdom of fool']::text[]),
(459, '9', 'english', 'Moments', 4, '{4}', 'The Happy Prince', 'सुखी राजकुमार', array['happy prince']::text[]),
(460, '9', 'english', 'Moments', 5, '{5}', 'The Last Leaf', 'आखिरी पत्ता', array['last leaf']::text[]),
(461, '9', 'english', 'Moments', 6, '{6}', 'A House Is Not a Home', 'मकान घर नहीं है', array['house is not home', 'house is not a home']::text[]),
(462, '9', 'english', 'Moments', 7, '{7}', 'The Beggar', 'भिखारी', array['beggar']::text[]),
(463, '11', 'physics', null, 0, '{0}', 'Mathematical Tools', 'भौतिकी के लिए आधारभूत गणित', array['mathematical tool', 'आधारभूत गणित', 'basic mathematics for physics', 'basic math for physics']::text[]),
(464, '11', 'physics', null, 1, '{1}', 'Physical World', 'भौतिक जगत', array['physical world', 'bhautik jagat']::text[]),
(465, '11', 'physics', null, 2, '{2}', 'Units and Measurements', 'मात्रक एवं मापन', array['unit and measurement', 'मात्रक और मापन', 'matrak evam mapan', 'dimensional analysis', 'विमीय विश्लेषण']::text[]),
(466, '11', 'physics', null, 3, '{3}', 'Motion in a Straight Line', 'सरल रेखा में गति', array['motion in straight line', 'motion straight line', 'saral rekha me gati']::text[]),
(467, '11', 'physics', null, 4, '{4}', 'Motion in a Plane', 'समतल में गति', array['motion in plane', 'motion plane', 'samtal me gati', 'projectile motion', 'प्रक्षेप्य गति']::text[]),
(468, '11', 'physics', null, 5, '{5}', 'Laws of Motion', 'गति के नियम', array['law of motion', 'gati ke niyam', 'newton law of motion']::text[]),
(469, '11', 'physics', null, 6, '{6}', 'Work, Energy and Power', 'कार्य, ऊर्जा और शक्ति', array['work energy and power', 'work energy power', 'कार्य ऊर्जा', 'karya urja']::text[]),
(470, '11', 'physics', null, 7, '{7}', 'System of Particles and Rotational Motion', 'कणों के निकाय तथा घूर्णी गति', array['system of particle and rotational motion', 'system of particle', 'rotational motion', 'घूर्णी गति', 'कणों के निकाय', 'घूर्णन गति']::text[]),
(471, '11', 'physics', null, 8, '{8}', 'Gravitation', 'गुरुत्वाकर्षण', array['gravitation', 'gurutvakarshan']::text[]),
(472, '11', 'physics', null, 9, '{9}', 'Mechanical Properties of Solids', 'ठोसों के यांत्रिक गुण', array['mechanical property of solid', 'ठोस के यांत्रिक गुण', 'elasticity', 'प्रत्यास्थता']::text[]),
(473, '11', 'physics', null, 10, '{10}', 'Mechanical Properties of Fluids', 'तरलों के यांत्रिक गुण', array['mechanical property of fluid', 'तरल के यांत्रिक गुण']::text[]),
(474, '11', 'physics', null, 11, '{11}', 'Thermal Properties of Matter', 'द्रव्य के तापीय गुण', array['thermal property of matter', 'द्रव्य के तापीय']::text[]),
(475, '11', 'physics', null, 12, '{12}', 'Thermodynamics', 'ऊष्मागतिकी', array['thermodynamic', 'उष्मागतिकी', 'ushmagatiki']::text[]),
(476, '11', 'physics', null, 13, '{13}', 'Kinetic Theory', 'अणुगति सिद्धांत', array['kinetic theory', 'kinetic theory of gas']::text[]),
(477, '11', 'physics', null, 14, '{14}', 'Oscillations', 'दोलन', array['oscillation', 'dolan', 'simple harmonic motion']::text[]),
(478, '11', 'physics', null, 15, '{15}', 'Waves', 'तरंगें', array['wave', 'तरंग']::text[]),
(479, '11', 'chemistry', null, 1, '{1}', 'Some Basic Concepts of Chemistry', 'रसायन विज्ञान की कुछ मूल अवधारणाएँ', array['some basic concept of chemistry', 'some basic concept', 'basic concept of chemistry', 'रसायन की मूल अवधारणाएँ', 'मूल अवधारणाएँ', 'mole concept']::text[]),
(480, '11', 'chemistry', null, 2, '{2}', 'Structure of Atom', 'परमाणु संरचना', array['structure of atom', 'aufbau principle', 'quantum number', 'electronic configuration', 'atomic structure', 'परमाणु की संरचना', 'parmanu sanrachna']::text[]),
(481, '11', 'chemistry', null, 3, '{3}', 'Classification of Elements and Periodicity in Properties', 'तत्वों का वर्गीकरण एवं गुणधर्मों में आवर्तिता', array['classification of element and periodicity', 'classification of element', 'periodic table', 'periodicity', 'तत्वों का आवर्ती वर्गीकरण', 'तत्वों का वर्गीकरण', 'आवर्त सारणी', 'आवर्त वर्गीकरण']::text[]),
(482, '11', 'chemistry', null, 4, '{4}', 'Chemical Bonding and Molecular Structure', 'रासायनिक आबंधन तथा आण्विक संरचना', array['chemical bonding', 'रासायनिक आबंध तथा आण्विक संरचना', 'रासायनिक आबंध', 'rasayanik aabandh']::text[]),
(483, '11', 'chemistry', null, 5, '{5}', 'States of Matter', 'द्रव्य की अवस्थाएँ', array['state of matter', 'द्रव्य की अवस्था']::text[]),
(484, '11', 'chemistry', null, 6, '{6}', 'Thermodynamics', 'ऊष्मागतिकी', array['thermodynamic', 'उष्मागतिकी', 'ushmagatiki']::text[]),
(485, '11', 'chemistry', null, 7, '{7}', 'Equilibrium', 'साम्यावस्था', array['equilibrium', 'samyavastha']::text[]),
(486, '11', 'chemistry', null, 8, '{8}', 'Redox Reactions', 'अपचयोपचय अभिक्रियाएँ', array['redox reaction', 'redox', 'रेडॉक्स']::text[]),
(487, '11', 'chemistry', null, 9, '{9}', 'Hydrogen', 'हाइड्रोजन', array['hydrogen']::text[]),
(488, '11', 'chemistry', null, 10, '{10}', 's-Block Elements', 's-ब्लॉक तत्व', array['s block element', 's block']::text[]),
(489, '11', 'chemistry', null, 11, '{11}', 'p-Block Elements', 'p-ब्लॉक तत्व', array['p block element', 'p block', 'p ब्लॉक के तत्व']::text[]),
(490, '11', 'chemistry', null, 12, '{12}', 'Organic Chemistry: Basic Principles and Techniques', 'कार्बनिक रसायन: कुछ आधारभूत सिद्धांत तथा तकनीकें', array['organic chemistry some basic principle', 'organic chemistry basic principle', 'general organic chemistry', 'goc', 'कार्बनिक रसायन', 'iupac nomenclature']::text[]),
(491, '11', 'chemistry', null, 13, '{13}', 'Hydrocarbons', 'हाइड्रोकार्बन', array['hydrocarbon']::text[]),
(492, '11', 'chemistry', null, 14, '{14}', 'Environmental Chemistry', 'पर्यावरणीय रसायन', array['environmental chemistry']::text[]),
(493, '11', 'maths', null, 1, '{1}', 'Sets', 'समुच्चय', array['set introduction', 'set theory', 'set ex', 'set exercise', 'set class 11', 'class 11 set', 'set miscellaneous', 'set lec', 'samuchay', 'samuchchay', 'venn diagram']::text[]),
(494, '11', 'maths', null, 2, '{2}', 'Relations and Functions', 'संबंध एवं फलन', array['relation and function', 'relation', 'सम्बन्ध एवं फलन', 'sambandh evam falan']::text[]),
(495, '11', 'maths', null, 3, '{3}', 'Trigonometric Functions', 'त्रिकोणमितीय फलन', array['trigonometric function', 'trikonmiti falan', 'trikonmitiya falan', 'त्रिकोणमिति फलन', 'trigonometry']::text[]),
(496, '11', 'maths', null, 4, '{4}', 'Principle of Mathematical Induction', 'गणितीय आगमन का सिद्धांत', array['principle of mathematical induction', 'mathematical induction', 'गणितीय आगमन']::text[]),
(497, '11', 'maths', null, 5, '{5}', 'Complex Numbers and Quadratic Equations', 'सम्मिश्र संख्याएँ और द्विघात समीकरण', array['complex number', 'complex number and quadratic equation', 'सम्मिश्र संख्या', 'सम्मिश्र संख्याएँ', 'quadratic equation', 'द्विघात समीकरण']::text[]),
(498, '11', 'maths', null, 6, '{6}', 'Linear Inequalities', 'रैखिक असमिकाएँ', array['linear inequality', 'रैखिक असमिका', 'raikhik asamika']::text[]),
(499, '11', 'maths', null, 7, '{7}', 'Permutations and Combinations', 'क्रमचय और संचय', array['permutation and combination', 'permutation combination', 'permutation', 'combination', 'क्रमचय एवं संचय', 'क्रमचय संचय', 'kramchay sanchay']::text[]),
(500, '11', 'maths', null, 8, '{8}', 'Binomial Theorem', 'द्विपद प्रमेय', array['binomial theorem', 'binomial', 'dvipad pramey']::text[]),
(501, '11', 'maths', null, 9, '{9}', 'Sequences and Series', 'अनुक्रम तथा श्रेणी', array['sequence and series', 'squence and series', 'sequence', 'अनुक्रम एवं शृंखला', 'अनुक्रम और श्रेणी', 'अनुक्रम', 'anukram']::text[]),
(502, '11', 'maths', null, 10, '{10}', 'Straight Lines', 'सरल रेखाएँ', array['straight line', 'सरल रेखा', 'saral rekha']::text[]),
(503, '11', 'maths', null, 11, '{11}', 'Conic Sections', 'शंकु परिच्छेद', array['conic section', 'शंकु परिच्छेद', 'parabola', 'ellipse', 'hyperbola', 'परवलय']::text[]),
(504, '11', 'maths', null, 12, '{12}', 'Introduction to Three Dimensional Geometry', 'त्रिविमीय ज्यामिति का परिचय', array['three dimensional geometry', 'त्रिविमीय ज्यामिति', '3 d geometry']::text[]),
(505, '11', 'maths', null, 13, '{13}', 'Limits and Derivatives', 'सीमा और अवकलज', array['limit and derivative', 'limit', 'derivative', 'सीमा एवं अवकलज', 'अवकलज']::text[]),
(506, '11', 'maths', null, 14, '{14}', 'Mathematical Reasoning', 'गणितीय विवेचन', array['mathematical reasoning']::text[]),
(507, '11', 'maths', null, 15, '{15}', 'Statistics', 'सांख्यिकी', array['statistic', 'sankhyiki']::text[]),
(508, '11', 'maths', null, 16, '{16}', 'Probability', 'प्रायिकता', array['prayikta']::text[]),
(509, '11', 'biology', null, 1, '{1}', 'The Living World', 'जीव जगत', array['living world', 'jiv jagat', 'jeev jagat', 'sajiv nirjiv']::text[]),
(510, '11', 'biology', null, 2, '{2}', 'Biological Classification', 'जीव जगत का वर्गीकरण', array['biological classification', 'jiv jagat ka vargikaran', 'जीव जगत वर्गीकरण']::text[]),
(511, '11', 'biology', null, 3, '{3}', 'Plant Kingdom', 'वनस्पति जगत', array['plant kingdom', 'पादप जगत', 'vanaspati jagat']::text[]),
(512, '11', 'biology', null, 4, '{4}', 'Animal Kingdom', 'प्राणी जगत', array['animal kingdom', 'जंतु जगत', 'जन्तु जगत', 'jantu jagat', 'prani jagat']::text[]),
(513, '11', 'biology', null, 5, '{5}', 'Morphology of Flowering Plants', 'पुष्पी पादपों की आकारिकी', array['morphology of flowering plant', 'morphology', 'पुष्पी पादपों की आकृति', 'पुष्पीय पादपों की आकारिकी', 'आकारिकी']::text[]),
(514, '11', 'biology', null, 6, '{6}', 'Anatomy of Flowering Plants', 'पुष्पी पादपों का शारीर', array['anatomy of flowering plant', 'anatomy', 'पुष्पीय पादपों का शारीर']::text[]),
(515, '11', 'biology', null, 7, '{7}', 'Structural Organisation in Animals', 'प्राणियों में संरचनात्मक संगठन', array['structural organisation in animal', 'structural organization in animal', 'structural organisation', 'जंतुओं में संरचनात्मक संगठन', 'प्राणियों में संरचनात्मक']::text[]),
(516, '11', 'biology', null, 8, '{8}', 'Cell: The Unit of Life', 'कोशिका: जीवन की इकाई', array['cell unit of life', 'unit of life', 'cell', 'कोशिका जीवन की इकाई', 'कोशिका', 'koshika']::text[]),
(517, '11', 'biology', null, 9, '{9}', 'Biomolecules', 'जैव अणु', array['biomolecule', 'bio molecule', 'जैवअणु', 'jaiv anu']::text[]),
(518, '11', 'biology', null, 10, '{10}', 'Cell Cycle and Cell Division', 'कोशिका चक्र और कोशिका विभाजन', array['cell cycle and cell division', 'cell cycle', 'cell division', 'कोशिका चक्र', 'कोशिका विभाजन', 'mitosis', 'meiosis']::text[]),
(519, '11', 'biology', null, 11, '{11}', 'Transport in Plants', 'पौधों में परिवहन', array['transport in plant', 'पौधों में परिवहन', 'पादपों में परिवहन']::text[]),
(520, '11', 'biology', null, 12, '{12}', 'Mineral Nutrition', 'खनिज पोषण', array['mineral nutrition']::text[]),
(521, '11', 'biology', null, 13, '{13}', 'Photosynthesis in Higher Plants', 'उच्च पादपों में प्रकाश संश्लेषण', array['photosynthesis', 'प्रकाश संश्लेषण']::text[]),
(522, '11', 'biology', null, 14, '{14}', 'Respiration in Plants', 'पादप में श्वसन', array['respiration in plant', 'पादपों में श्वसन']::text[]),
(523, '11', 'biology', null, 15, '{15}', 'Plant Growth and Development', 'पादप वृद्धि एवं परिवर्धन', array['plant growth and development', 'plant growth', 'पादप वृद्धि']::text[]),
(524, '11', 'biology', null, 16, '{16}', 'Digestion and Absorption', 'पाचन एवं अवशोषण', array['digestion and absorption', 'पाचन एवं अवशोषण']::text[]),
(525, '11', 'biology', null, 17, '{17}', 'Breathing and Exchange of Gases', 'श्वसन और गैसों का विनिमय', array['breathing and exchange of gas', 'गैसों का विनिमय']::text[]),
(526, '11', 'biology', null, 18, '{18}', 'Body Fluids and Circulation', 'शरीर द्रव तथा परिसंचरण', array['body fluid and circulation', 'body fluid', 'शरीर द्रव']::text[]),
(527, '11', 'biology', null, 19, '{19}', 'Excretory Products and their Elimination', 'उत्सर्जी उत्पाद एवं उनका निष्कासन', array['excretory product', 'उत्सर्जी उत्पाद']::text[]),
(528, '11', 'biology', null, 20, '{20}', 'Locomotion and Movement', 'गमन एवं संचलन', array['locomotion and movement', 'locomotion', 'गमन एवं संचलन']::text[]),
(529, '11', 'biology', null, 21, '{21}', 'Neural Control and Coordination', 'तंत्रिकीय नियंत्रण एवं समन्वय', array['neural control and coordination', 'neural control', 'तंत्रिकीय नियंत्रण']::text[]),
(530, '11', 'biology', null, 22, '{22}', 'Chemical Coordination and Integration', 'रासायनिक समन्वय तथा एकीकरण', array['chemical coordination and integration', 'chemical coordination', 'रासायनिक समन्वय']::text[]),
(531, '11', 'history', null, 1, '{1}', 'From the Beginning of Time', 'समय की शुरुआत से', array['samay ki shuruaat se', 'from the beginning of time', 'beginning of time', 'समय की शुरूआत']::text[]),
(532, '11', 'history', null, 2, '{2}', 'Writing and City Life', 'लेखन कला और शहरी जीवन', array['writing and city life', 'मेसोपोटामिया', 'mesopotamia', 'lekhan kala', 'लेखन कला']::text[]),
(533, '11', 'history', null, 3, '{3}', 'An Empire Across Three Continents', 'तीन महाद्वीपों में फैला हुआ साम्राज्य', array['empire across three continent', 'तीन महाद्वीपों में फैला', 'तीन महाद्वीप', 'teen mahadwip']::text[]),
(534, '11', 'history', null, 4, '{4}', 'The Central Islamic Lands', 'इस्लाम का उदय और विस्तार', array['central islamic land', 'इस्लाम का उदय']::text[]),
(535, '11', 'history', null, 5, '{5}', 'Nomadic Empires', 'यायावर साम्राज्य', array['nomadic empire']::text[]),
(536, '11', 'history', null, 6, '{6}', 'The Three Orders', 'तीन वर्ग', array['three order']::text[]),
(537, '11', 'history', null, 7, '{7}', 'Changing Cultural Traditions', 'बदलती हुई सांस्कृतिक परंपराएँ', array['changing cultural tradition', 'बदलती हुई सांस्कृतिक']::text[]),
(538, '11', 'history', null, 8, '{8}', 'Confrontation of Cultures', 'संस्कृतियों का टकराव', array['confrontation of culture']::text[]),
(539, '11', 'history', null, 9, '{9}', 'The Industrial Revolution', 'औद्योगिक क्रांति', array['industrial revolution', 'audyogik kranti']::text[]),
(540, '11', 'history', null, 10, '{10}', 'Displacing Indigenous Peoples', 'मूल निवासियों का विस्थापन', array['displacing indigenous people']::text[]),
(541, '11', 'history', null, 11, '{11}', 'Paths to Modernisation', 'आधुनिकीकरण के रास्ते', array['path to modernisation', 'path to modernization']::text[]),
(542, '11', 'political science', 'संविधान', 1, '{1}', 'Constitution: Why and How?', 'संविधान: क्यों और कैसे?', array['संविधान क्यों और कैसे', 'constitution why and how', 'samvidhan kyon aur kaise']::text[]),
(543, '11', 'political science', 'संविधान', 2, '{2}', 'Rights in the Indian Constitution', 'भारतीय संविधान में अधिकार', array['right in indian constitution', 'bhartiya samvidhan me adhikar', 'संविधान में अधिकार']::text[]),
(544, '11', 'political science', 'संविधान', 3, '{3}', 'Election and Representation', 'चुनाव और प्रतिनिधित्व', array['election and representation', 'चुनाव और प्रतिनधित्व', 'chunav aur pratinidhitv']::text[]),
(545, '11', 'political science', 'संविधान', 4, '{4}', 'Executive', 'कार्यपालिका', array['executive', 'karyapalika']::text[]),
(546, '11', 'political science', 'संविधान', 5, '{5}', 'Legislature', 'विधायिका', array['legislature', 'vidhayika']::text[]),
(547, '11', 'political science', 'संविधान', 6, '{6}', 'Judiciary', 'न्यायपालिका', array['judiciary', 'nyaypalika']::text[]),
(548, '11', 'political science', 'संविधान', 7, '{7}', 'Federalism', 'संघवाद', array['federalism', 'sanghvad']::text[]),
(549, '11', 'political science', 'संविधान', 8, '{8}', 'Local Governments', 'स्थानीय शासन', array['local government', 'sthaniya shasan']::text[]),
(550, '11', 'political science', 'संविधान', 9, '{9}', 'Constitution as a Living Document', 'संविधान: एक जीवंत दस्तावेज', array['संविधान एक जीवन दस्तावेज़', 'constitution as living document', 'living document']::text[]),
(551, '11', 'political science', 'संविधान', 10, '{10}', 'The Philosophy of the Constitution', 'संविधान का राजनीतिक दर्शन', array['philosophy of constitution', 'राजनीतिक दर्शन']::text[]),
(552, '11', 'political science', 'राजनीतिक सिद्धांत', 1, '{1}', 'Political Theory: An Introduction', 'राजनीतिक सिद्धांत: एक परिचय', array['political theory', 'rajniti siddhant', 'राजनीति सिद्धांत', 'राजनीतिक सिद्धांत']::text[]),
(553, '11', 'political science', 'राजनीतिक सिद्धांत', 2, '{2}', 'Freedom', 'स्वतंत्रता', array['freedom', 'swatantrata']::text[]),
(554, '11', 'political science', 'राजनीतिक सिद्धांत', 3, '{3}', 'Equality', 'समानता', array['equality', 'samanta']::text[]),
(555, '11', 'political science', 'राजनीतिक सिद्धांत', 4, '{4}', 'Social Justice', 'सामाजिक न्याय', array['social justice']::text[]),
(556, '11', 'political science', 'राजनीतिक सिद्धांत', 5, '{5}', 'Rights', 'अधिकार', array['right']::text[]),
(557, '11', 'political science', 'राजनीतिक सिद्धांत', 6, '{6}', 'Citizenship', 'नागरिकता', array['citizenship', 'nagrikta']::text[]),
(558, '11', 'political science', 'राजनीतिक सिद्धांत', 7, '{7}', 'Nationalism', 'राष्ट्रवाद', array['nationalism', 'rashtravad']::text[]),
(559, '11', 'political science', 'राजनीतिक सिद्धांत', 8, '{8}', 'Secularism', 'धर्मनिरपेक्षता', array['secularism']::text[]),
(560, '11', 'political science', 'राजनीतिक सिद्धांत', 9, '{9}', 'Peace', 'शांति', array['peace']::text[]),
(561, '11', 'political science', 'राजनीतिक सिद्धांत', 10, '{10}', 'Development', 'विकास', array['development']::text[]),
(562, '11', 'geography', 'भौतिक भूगोल', 1, '{1}', 'Geography as a Discipline', 'भूगोल: एक विषय के रूप में', array['geography as discipline', 'भूगोल एक विषय के रूप', 'bhugol ek vishay']::text[]),
(563, '11', 'geography', 'भौतिक भूगोल', 2, '{2}', 'The Origin and Evolution of the Earth', 'पृथ्वी की उत्पत्ति एवं विकास', array['origin and evolution of earth', 'पृथ्वी की उत्पत्ति']::text[]),
(564, '11', 'geography', 'भौतिक भूगोल', 3, '{3}', 'Interior of the Earth', 'पृथ्वी की आंतरिक संरचना', array['interior of earth', 'prithvi ki aantarik sanrachna']::text[]),
(565, '11', 'geography', 'भौतिक भूगोल', 4, '{4}', 'Distribution of Oceans and Continents', 'महासागरों और महाद्वीपों का वितरण', array['distribution of ocean and continent', 'महाद्वीपों का वितरण']::text[]),
(566, '11', 'geography', 'भौतिक भूगोल', 5, '{5}', 'Minerals and Rocks', 'खनिज एवं शैल', array['mineral and rock']::text[]),
(567, '11', 'geography', 'भौतिक भूगोल', 6, '{6}', 'Geomorphic Processes', 'भू-आकृतिक प्रक्रियाएँ', array['geomorphic process', 'भू आकृतिक']::text[]),
(568, '11', 'geography', 'भौतिक भूगोल', 7, '{7}', 'Landforms and their Evolution', 'भू-आकृतियाँ तथा उनका विकास', array['landform and their evolution', 'landform']::text[]),
(569, '11', 'geography', 'भौतिक भूगोल', 8, '{8}', 'Composition and Structure of Atmosphere', 'वायुमंडल का संघटन तथा संरचना', array['structure of atmosphere', 'वायुमंडल का संघटन']::text[]),
(570, '11', 'geography', 'भारत: भौतिक पर्यावरण', 1, '{1}', 'India: Location', 'भारत: स्थिति', array['india location', 'bharat sthiti', 'bharat stithi', 'भारत स्तिथि', 'भारत स्थिति']::text[]),
(571, '11', 'geography', 'भारत: भौतिक पर्यावरण', 2, '{2}', 'Structure and Physiography', 'संरचना तथा भू-आकृति विज्ञान', array['structure and physiography', 'physiography', 'भू आकृति विज्ञान', 'bhu akriti vigyan']::text[]),
(572, '11', 'geography', 'भारत: भौतिक पर्यावरण', 3, '{3}', 'Drainage System', 'अपवाह तंत्र', array['drainage system', 'drainage', 'apwah tantra']::text[]),
(573, '11', 'geography', 'भारत: भौतिक पर्यावरण', 4, '{4}', 'Climate', 'जलवायु', array['climate', 'jalvayu']::text[]),
(574, '11', 'geography', 'भारत: भौतिक पर्यावरण', 5, '{5}', 'Natural Vegetation', 'प्राकृतिक वनस्पति', array['natural vegetation', 'prakritik vanaspati']::text[]),
(575, '11', 'geography', 'भारत: भौतिक पर्यावरण', 6, '{6}', 'Soils', 'मृदा', array['soil', 'mrida']::text[]),
(576, '11', 'geography', 'भारत: भौतिक पर्यावरण', 7, '{7}', 'Natural Hazards and Disasters', 'प्राकृतिक संकट तथा आपदाएँ', array['natural hazard and disaster', 'natural hazard', 'प्राकृतिक संकट', 'प्राकृतिक आपदा']::text[]),
(577, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 1, '{1}', 'Indian Economy on the Eve of Independence', 'स्वतंत्रता की पूर्व संध्या पर भारतीय अर्थव्यवस्था', array['indian economy on eve of independence', 'eve of independence', 'स्वतंत्रता की पूर्व संध्या']::text[]),
(578, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 2, '{2}', 'Indian Economy 1950-1990', 'भारतीय अर्थव्यवस्था (1950-1990)', array['indian economy 1950', 'भारतीय अर्थव्यवस्था 1950']::text[]),
(579, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 3, '{3}', 'Liberalisation, Privatisation and Globalisation: An Appraisal', 'उदारीकरण, निजीकरण और वैश्वीकरण: एक समीक्षा', array['liberalisation privatisation', 'liberalization privatization', 'उदारीकरण', 'udarikaran nijikaran', 'udarikaran']::text[]),
(580, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 4, '{4}', 'Poverty', 'निर्धनता', array['poverty', 'nirdhanta', 'गरीबी']::text[]),
(581, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 5, '{5}', 'Human Capital Formation in India', 'भारत में मानव पूँजी निर्माण', array['human capital formation', 'human capital', 'मानव पूंजी निर्माण', 'मानव पूंजी']::text[]),
(582, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 6, '{6}', 'Rural Development', 'ग्रामीण विकास', array['rural development', 'gramin vikas']::text[]),
(583, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 7, '{7}', 'Employment: Growth, Informalisation and Other Issues', 'रोजगार: संवृद्धि, अनौपचारीकरण एवं अन्य मुद्दे', array['employment', 'रोजगार विकास सूचनाकरण', 'रोजगार संवृद्धि', 'रोजगार']::text[]),
(584, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 8, '{8}', 'Infrastructure', 'आधारिक संरचना', array['infrastructure', 'आधारभूत संरचना']::text[]),
(585, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 9, '{9}', 'Environment and Sustainable Development', 'पर्यावरण और धारणीय विकास', array['environment and sustainable development', 'धारणीय विकास']::text[]),
(586, '11', 'economics', 'भारतीय अर्थव्यवस्था का विकास', 10, '{10}', 'Comparative Development Experiences of India and its Neighbours', 'भारत और उसके पड़ोसी देशों के तुलनात्मक विकास अनुभव', array['comparative development experience', 'तुलनात्मक विकास अनुभव', 'तुलनात्मक विकास']::text[]),
(587, '11', 'economics', 'सांख्यिकी', 1, '{1}', 'Introduction to Statistics', 'सांख्यिकी का परिचय', array['सांख्यिकी एक परिचय', 'introduction to statistic', 'अर्थशास्त्र एवं सांख्यिकी']::text[]),
(588, '11', 'economics', 'सांख्यिकी', 2, '{2}', 'Collection of Data', 'आँकड़ों का संकलन', array['collection of data', 'आंकड़ों का संग्रह']::text[]),
(589, '11', 'economics', 'सांख्यिकी', 3, '{3}', 'Organisation of Data', 'आँकड़ों का संगठन', array['organization of data', 'organisation of data']::text[]),
(590, '11', 'economics', 'सांख्यिकी', 4, '{4}', 'Presentation of Data', 'आँकड़ों का प्रस्तुतीकरण', array['presentation of data', 'आंकड़ों का प्रस्तुतिकरण']::text[]),
(591, '11', 'economics', 'सांख्यिकी', 5, '{5}', 'Measures of Central Tendency', 'केंद्रीय प्रवृत्ति की माप', array['measure of central tendency', 'central tendency', 'केंद्रीय प्रवृत्ति']::text[]),
(592, '11', 'economics', 'सांख्यिकी', 6, '{6}', 'Correlation', 'सहसंबंध', array['correlation']::text[]),
(593, '11', 'economics', 'सांख्यिकी', 7, '{7}', 'Index Numbers', 'सूचकांक', array['index number']::text[]),
(594, '11', 'hindi', 'दिगंत गद्यखंड', 1, '{1}', 'Poos Ki Raat', 'पूस की रात', array['pus ki raat']::text[]),
(595, '11', 'hindi', 'दिगंत गद्यखंड', 2, '{2}', 'Kavita Ki Parakh', 'कविता की परख', array['कविता की परख']::text[]),
(596, '11', 'hindi', 'दिगंत गद्यखंड', 3, '{3}', 'Aankhon Dekha Gadar', 'आँखों देखा गदर', array['आंखों देखा गदर']::text[]),
(597, '11', 'hindi', 'दिगंत काव्यखंड', 1, '{1}', 'Vidyapati Ke Pad', 'विद्यापति के पद', array['विद्यापति', 'vidyapati']::text[]),
(598, '11', 'hindi', 'दिगंत काव्यखंड', 2, '{2}', 'Kabir Ke Pad', 'कबीर के पद', array['कबीरदास के पद']::text[]),
(599, '11', 'hindi', 'दिगंत काव्यखंड', 3, '{3}', 'Meerabai Ke Pad', 'मीराबाई के पद', array['मीराबाई']::text[]),
(600, '11', 'english', 'Rainbow Part 1', 1, '{1}', 'The Tryst with Destiny', 'भाग्य से साक्षात्कार', array['tryst with destiny', 'jawahar lal nehru', 'jawaharlal nehru']::text[]),
(601, '11', 'english', 'Rainbow Part 1', 4, '{4}', 'The Marriage of True Minds', 'सच्चे मन का मिलन', array['marriage of true mind']::text[]),
(602, '11', 'english', 'Rainbow Part 1', 2, '{2}', 'Animals in Prison', 'कैद में पशु', array['animal in prison', 'animal prison']::text[]),
(603, '11', 'english', 'Rainbow Part 1', 3, '{3}', 'Where the Mind Is Without Fear', 'जहाँ मन भयमुक्त हो', array['where mind is without fear', 'mind is without fear']::text[]),
(604, '11', 'accountancy', null, 1, '{1}', 'Introduction to Accounting', 'लेखांकन का परिचय', array['introduction to accounting', 'लेखांकन एक परिचय', 'लेखांकन का परिचय']::text[]),
(605, '11', 'accountancy', null, 2, '{2}', 'Theory Base of Accounting', 'लेखांकन के सैद्धांतिक आधार', array['theory base of accounting', 'सैद्धांतिक आधार']::text[]),
(606, '11', 'accountancy', null, 3, '{3}', 'Recording of Transactions', 'लेन-देनों का अभिलेखन', array['recording of transaction', 'journal entry', 'लेन देनों का अभिलेखन', 'रोजनामचा']::text[]),
(607, '11', 'accountancy', null, 4, '{4}', 'Bank Reconciliation Statement', 'बैंक समाधान विवरण', array['bank reconciliation']::text[]),
(608, '11', 'accountancy', null, 5, '{5}', 'Ledger', 'खाता बही', array['खाता बही', 'ledger posting']::text[]),
(609, '11', 'accountancy', null, 6, '{6}', 'Trial Balance and Rectification of Errors', 'तलपट एवं अशुद्धियों का शोधन', array['trial balance', 'rectification of error', 'तलपट']::text[]),
(610, '11', 'accountancy', null, 7, '{7}', 'Depreciation, Provisions and Reserves', 'ह्रास, प्रावधान और संचय', array['depreciation', 'ह्रास', 'written down value method']::text[]),
(611, '11', 'business studies', null, 1, '{1}', 'Nature and Purpose of Business', 'व्यवसाय की प्रकृति एवं उद्देश्य', array['nature and purpose of business', 'व्यवसाय की प्रकृति']::text[]),
(612, '11', 'business studies', null, 2, '{2}', 'Forms of Business Organisation', 'व्यावसायिक संगठन के स्वरूप', array['form of business organisation', 'व्यावसायिक संगठन', 'व्यवसायिक संगठन']::text[]),
(613, '11', 'business studies', null, 3, '{3}', 'Private, Public and Global Enterprises', 'निजी, सार्वजनिक एवं भूमंडलीय उपक्रम', array['private public and global enterprise', 'सार्वजनिक एवं भूमंडलीय']::text[]),
(614, '11', 'business studies', null, 4, '{4}', 'Business Services', 'व्यावसायिक सेवाएँ', array['business service', 'व्यावसायिक सेवा']::text[]),
(615, '11', 'business studies', null, 5, '{5}', 'Emerging Modes of Business', 'व्यवसाय की उभरती पद्धतियाँ', array['emerging mode of business', 'emerging mode']::text[]),
(616, '11', 'business studies', null, 6, '{6}', 'Social Responsibilities of Business', 'व्यवसाय का सामाजिक उत्तरदायित्व', array['business and social responsibility', 'social responsibility', 'social responsibility of business', 'सामाजिक उत्तरदायित्व']::text[]);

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
