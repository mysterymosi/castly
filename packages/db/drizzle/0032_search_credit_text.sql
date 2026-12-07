-- Include public credit details in the existing portfolio search vector.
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
    setweight(to_tsvector('simple', coalesce(tp.display_name, '')), 'A')
      || setweight(
        to_tsvector(
          'simple',
          concat_ws(' ', tp.headline, cat.names, sk.names, credit.keywords)
        ),
        'B'
      )
      || setweight(
        to_tsvector('simple', concat_ws(' ', tp.bio, c.name, lang.names)),
        'C'
      ),
    now()
  FROM public.talent_profiles tp
  LEFT JOIN public.cities c ON c.id = tp.city_id
  LEFT JOIN public.talent_rates r ON r.talent_id = tp.user_id AND r.kind = 'day'
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS total,
           string_agg(concat_ws(' ', cr.title, cr.role_name, cr.production_company), ' ' ORDER BY cr.id) AS keywords
    FROM public.credits cr
    WHERE cr.talent_id = tp.user_id
  ) credit ON true
  LEFT JOIN LATERAL (
    SELECT array_agg(x.category_id ORDER BY x.category_id) AS ids,
           string_agg(t.name, ' ') AS names
    FROM public.talent_categories x
    JOIN public.categories t ON t.id = x.category_id
    WHERE x.talent_id = tp.user_id
  ) cat ON true
  LEFT JOIN LATERAL (
    SELECT array_agg(x.skill_id ORDER BY x.skill_id) AS ids,
           string_agg(t.name, ' ') AS names
    FROM public.talent_skills x
    JOIN public.skills t ON t.id = x.skill_id
    WHERE x.talent_id = tp.user_id
  ) sk ON true
  LEFT JOIN LATERAL (
    SELECT array_agg(x.language_id ORDER BY x.language_id) AS ids,
           string_agg(t.name, ' ') AS names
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

DROP TRIGGER talent_search_sync ON public.credits;--> statement-breakpoint
CREATE TRIGGER talent_search_sync
  AFTER INSERT OR DELETE OR UPDATE OF talent_id, title, role_name, production_company ON public.credits
  FOR EACH ROW EXECUTE FUNCTION public.talent_search_sync_child();--> statement-breakpoint

-- Refresh existing credit holders using the same projection as future edits.
SELECT public.refresh_talent_search(talent_id)
FROM (SELECT DISTINCT talent_id FROM public.credits) existing;
