ALTER TABLE "cities" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "cities" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "talent_search" ADD COLUMN "willing_to_travel" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "talent_search" ADD COLUMN "booked_months" text[] DEFAULT ARRAY[]::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "cities" ADD CONSTRAINT "cities_coordinates_valid" CHECK (
      ("cities"."latitude" is null and "cities"."longitude" is null)
      or ("cities"."latitude" is not null and "cities"."longitude" is not null
        and abs("cities"."latitude") <= 90 and abs("cities"."longitude") <= 180)
    );--> statement-breakpoint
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
    (SELECT count(*)::int FROM public.credits cr WHERE cr.talent_id = tp.user_id),
    COALESCE(attributes.values, '{}'::jsonb),
    setweight(to_tsvector('simple', coalesce(tp.display_name, '')), 'A')
      || setweight(
        to_tsvector(
          'simple',
          concat_ws(' ', tp.headline, cat.names, sk.names)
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

DROP TRIGGER talent_search_sync ON public.talent_profiles;--> statement-breakpoint
CREATE TRIGGER talent_search_sync
  AFTER INSERT OR UPDATE OF status, city_id, rate_visibility, display_name, headline, bio, showreel_media_id, willing_to_travel
  ON public.talent_profiles FOR EACH ROW EXECUTE FUNCTION public.talent_search_sync_profile();--> statement-breakpoint
CREATE TRIGGER talent_search_sync
  AFTER INSERT OR UPDATE OR DELETE ON public.talent_availability
  FOR EACH ROW EXECUTE FUNCTION public.talent_search_sync_child();--> statement-breakpoint

UPDATE public.talent_search AS ts
SET willing_to_travel = tp.willing_to_travel,
    booked_months = ARRAY(SELECT a.month FROM public.talent_availability a
                         WHERE a.talent_id = tp.user_id AND a.status = 'booked' ORDER BY a.month)
FROM public.talent_profiles tp
WHERE tp.user_id = ts.talent_id;--> statement-breakpoint

-- GeoNames public city centres, at city precision rather than profile location.
UPDATE public.cities c SET latitude = place.lat, longitude = place.lon
FROM (VALUES ('lagos', 6.454, 3.395), ('abuja', 9.058, 7.495)) place(slug, lat, lon)
WHERE c.slug = place.slug AND c.country = 'NG' AND c.latitude IS NULL;--> statement-breakpoint

INSERT INTO public.attribute_definitions (key, label, data_type, tier, applies_to_category_ids)
SELECT attributes.key, attributes.label, 'text', 'standard', crew.ids
FROM (VALUES ('equipment', 'Equipment'), ('software', 'Software'), ('genres', 'Genre')) attributes(key, label)
CROSS JOIN (SELECT array_agg(id ORDER BY id) AS ids FROM public.categories WHERE kind = 'crew') crew
WHERE crew.ids IS NOT NULL
ON CONFLICT (key) DO NOTHING;
