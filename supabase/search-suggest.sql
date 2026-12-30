-- SUGGESTIONS WHILE TYPING, WITHOUT THE VIDEOS. Run after new-search.sql. search-suggest-undo.sql takes it back.
-- Adds one function. No table, no data and no function that is already there is changed.
-- search_app() puts every video that matches in order; for the words under the search bar 80 videos that have all words, old and new mixed, are enough.
create function public.search_suggest(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = force_custom_plan set work_mem = '16MB' set enable_seqscan = on as $$
declare
  parsed record; r public.search_part; conditions text[] := '{}'; words text[]; begins text; x text; ids text[]; all_titles boolean := false;
begin
  select a.parts, a.corrected into parsed from public.search_parse(p_query, true, false) a;
  if coalesce(cardinality(parsed.parts), 0) = 0 then return jsonb_build_object('suggestions', '[]'::jsonb); end if;

  foreach r in array parsed.parts loop
    if r.kind = 'class' then
      x := format('(s.class_level = %1$L or (s.class_level is null and s.title like any (%2$L::text[])))', r.value, array['%' || r.value || ' th%', '%class ' || r.value || '%']);
    elsif r.kind = 'number' then x := format('s.words && %L::text[]', r.exact);
    else
      words := r.exact || coalesce(r.near, '{}'); begins := null;
      if r.starts is not null then
        words := words || array(select word from public.search_words where word ^@ r.starts and word !~ ':' limit 31);
        if cardinality(words) > 30 then begins := format('s.title like %L or s.title like %L', r.starts || '%', '% ' || r.starts || '%'); words := r.exact || coalesce(r.near, '{}'); all_titles := cardinality(parsed.parts) = 1; end if;
      end if;
      x := '(' || concat_ws(' or ', format('s.words && %L::text[]', words), begins, case when cardinality(r.channels) > 0 then format('s.channel_id = any (%L::text[])', r.channels) end,
        case when r.value is not null then format('s.words @> %L::text[]', string_to_array(r.value, ' ')) end, case when cardinality(r.subjects) > 0 then format('s.subjects && %L::text[]', r.subjects) end) || ')';
    end if;
    conditions := conditions || x;
  end loop;
  perform set_config('enable_seqscan', case when all_titles then 'on' else 'off' end, true);
  execute 'select array(select s.video_id from public.video_search s where s.playable and not s.is_short and ' || array_to_string(conditions, ' and ') || ' order by hashtext(s.video_id) limit 80)' into ids;
  -- No video has all words: those that have the most
  if cardinality(ids) = 0 then
    ids := array(select m.video_id from public.search_match(parsed.parts) m order by m.fit desc, m.published_at desc limit 80);
  end if;
  return jsonb_build_object('corrected', parsed.corrected, 'suggestions', to_jsonb(public.search_ideas(coalesce(parsed.corrected, p_query), parsed.parts, ids, p_query !~ '\s$')));
end $$;
revoke all on function public.search_suggest(text) from public, anon, authenticated;
grant execute on function public.search_suggest(text) to authenticated, service_role;
