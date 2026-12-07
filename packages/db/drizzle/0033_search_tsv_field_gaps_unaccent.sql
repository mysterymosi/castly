-- Portfolio keyword search: fold accents, and keep fields apart so phrases match within one field.
CREATE SCHEMA IF NOT EXISTS extensions;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;--> statement-breakpoint
GRANT USAGE ON SCHEMA extensions TO castly_api;--> statement-breakpoint

-- The dictionary is named, so the result never depends on search_path. Used both when building
-- search_tsv and on every keyword query, so "Funmi" and "Fúnmi" match each other.
CREATE OR REPLACE FUNCTION public.search_unaccent(value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
STRICT
AS $fn$
  SELECT extensions.unaccent('extensions.unaccent'::regdictionary, value)
$fn$;--> statement-breakpoint

-- Each non-blank field as its own run of positions, followed by a ' ' gap lexeme. The default
-- parser never produces ' ', so it can't collide with real text; refresh_talent_search deletes it
-- once the weighted parts are joined, leaving a hole in the positions between fields.
CREATE OR REPLACE FUNCTION public.search_tsv_fields(fields text[], weight "char")
RETURNS tsvector
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
AS $fn$
DECLARE
  result tsvector := ''::tsvector;
  field text;
BEGIN
  FOREACH field IN ARRAY COALESCE(fields, ARRAY[]::text[]) LOOP
    CONTINUE WHEN field IS NULL OR btrim(field) = '';
    result := result || to_tsvector('simple', public.search_unaccent(field)) || $$' ':1$$::tsvector;
  END LOOP;
  RETURN setweight(result, weight);
END;
$fn$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.search_unaccent(text) TO castly_api;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.search_tsv_fields(text[], "char") TO castly_api;--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.refresh_talent_search(p_talent_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF p_talent_id IS NULL THEN
    RETURN;
  END IF;

  PERFORM 1 FROM public.talent_profiles WHERE user_id = p_talent_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    DELETE FROM public.talent_search WHERE talent_id = p_talent_id;
    RETURN;
  END IF;

  INSERT INTO public.talent_search AS ts (
    talent_id,
    status,
    city_id,
    region,
    country,
    willing_to_travel,
    booked_months,
    category_ids,
    skill_ids,
    language_ids,
    accent_ids,
    rate_day_min,
    rate_day_max,
    rate_visibility,
    has_showreel,
    credit_count,
    attrs,
    search_tsv,
    updated_at
  )
  SELECT
    tp.user_id,
    tp.status,
    tp.city_id,
    c.region,
    c.country,
    tp.willing_to_travel,
    ARRAY(SELECT a.month FROM public.talent_availability a
          WHERE a.talent_id = tp.user_id AND a.status = 'booked' ORDER BY a.month),
    COALESCE(cat.ids, ARRAY[]::uuid[]),
    COALESCE(sk.ids, ARRAY[]::uuid[]),
    COALESCE(lang.ids, ARRAY[]::uuid[]),
    COALESCE(acc.ids, ARRAY[]::uuid[]),
    CASE WHEN tp.rate_visibility = 'hidden' THEN NULL ELSE r.amount_min END,
    CASE WHEN tp.rate_visibility = 'hidden' THEN NULL ELSE r.amount_max END,
    tp.rate_visibility,
    tp.showreel_media_id IS NOT NULL,
    credit.total,
    COALESCE(attributes.values, '{}'::jsonb),
    -- Every field is its own run of positions with a gap after it, so a quoted phrase can't
    -- span two credits, a skill and a credit, or the bio and the city.
    ts_delete(
      public.search_tsv_fields(ARRAY[tp.display_name], 'A')
        || public.search_tsv_fields(ARRAY[tp.headline] || COALESCE(cat.names, ARRAY[]::text[]) || COALESCE(sk.names, ARRAY[]::text[]) || credit.keywords, 'B')
        || public.search_tsv_fields(ARRAY[tp.bio, c.name] || COALESCE(lang.names, ARRAY[]::text[]), 'C'),
      ' '
    ),
    now()
  FROM public.talent_profiles tp
  LEFT JOIN public.cities c ON c.id = tp.city_id
  LEFT JOIN public.talent_rates r ON r.talent_id = tp.user_id AND r.kind = 'day'
  LEFT JOIN LATERAL (
    -- Three rows per credit after the unnest, so count credits rather than rows.
    SELECT count(DISTINCT cr.id)::int AS total,
           COALESCE(array_agg(field) FILTER (WHERE field IS NOT NULL), ARRAY[]::text[]) AS keywords
    FROM public.credits cr
    LEFT JOIN LATERAL unnest(ARRAY[cr.title, cr.role_name, cr.production_company]) field ON true
    WHERE cr.talent_id = tp.user_id
  ) credit ON true
  LEFT JOIN LATERAL (
    SELECT array_agg(x.category_id ORDER BY x.category_id) AS ids,
           array_agg(t.name) AS names
    FROM public.talent_categories x
    JOIN public.categories t ON t.id = x.category_id
    WHERE x.talent_id = tp.user_id
  ) cat ON true
  LEFT JOIN LATERAL (
    SELECT array_agg(x.skill_id ORDER BY x.skill_id) AS ids,
           array_agg(t.name) AS names
    FROM public.talent_skills x
    JOIN public.skills t ON t.id = x.skill_id
    WHERE x.talent_id = tp.user_id
  ) sk ON true
  LEFT JOIN LATERAL (
    SELECT array_agg(x.language_id ORDER BY x.language_id) AS ids,
           array_agg(t.name) AS names
    FROM public.talent_languages x
    JOIN public.languages t ON t.id = x.language_id
    WHERE x.talent_id = tp.user_id
  ) lang ON true
  LEFT JOIN LATERAL (
    SELECT array_agg(x.accent_id ORDER BY x.accent_id) AS ids
    FROM public.talent_accents x
    WHERE x.talent_id = tp.user_id
  ) acc ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_object_agg(projected.key, projected.value) AS values
    FROM (
      SELECT d.key,
        CASE d.data_type
          WHEN 'number' THEN to_jsonb(a.value_num)
          WHEN 'boolean' THEN to_jsonb(a.value_bool)
          WHEN 'multi_select' THEN to_jsonb(string_to_array(a.value_text, ','))
          ELSE to_jsonb(a.value_text)
        END AS value
      FROM public.talent_attributes a
      JOIN public.attribute_definitions d ON d.id = a.definition_id
      WHERE a.talent_id = tp.user_id
        AND a.is_visible
        AND d.active
        AND d.tier = 'standard'
        AND d.key NOT IN ('languages', 'accents')
    ) projected
    WHERE projected.value IS NOT NULL
  ) attributes ON true
  WHERE tp.user_id = p_talent_id
  ON CONFLICT (talent_id) DO UPDATE SET
    status = EXCLUDED.status,
    city_id = EXCLUDED.city_id,
    region = EXCLUDED.region,
    country = EXCLUDED.country,
    willing_to_travel = EXCLUDED.willing_to_travel,
    booked_months = EXCLUDED.booked_months,
    category_ids = EXCLUDED.category_ids,
    skill_ids = EXCLUDED.skill_ids,
    language_ids = EXCLUDED.language_ids,
    accent_ids = EXCLUDED.accent_ids,
    rate_day_min = EXCLUDED.rate_day_min,
    rate_day_max = EXCLUDED.rate_day_max,
    rate_visibility = EXCLUDED.rate_visibility,
    has_showreel = EXCLUDED.has_showreel,
    credit_count = EXCLUDED.credit_count,
    attrs = EXCLUDED.attrs,
    search_tsv = EXCLUDED.search_tsv,
    updated_at = EXCLUDED.updated_at;
END;
$fn$;--> statement-breakpoint

-- Rebuild every profile's vector with the new layout.
SELECT public.refresh_talent_search(user_id) FROM public.talent_profiles;
