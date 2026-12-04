# M8 — Filters

**Goal.** Sensitive filters cannot run without an active briefed role, and every allowed use is audited in the same transaction as the query. Hidden rates never disappear from results.

**Depends on.** M5 — `talent_search`, candidate query builder, deck sessions with optional `role_id`.

**Spec references.** PRD §7.3, §7.3.1. TECH_SPEC §6 (`search`), §8, §20.1.

---

## Tasks

### 8.1 Shared query builder

One builder over `talent_search` used by `deck` candidate generation and `search.query` / `search.count`. Filter JSON is the same type in `packages/schema`.

**Acceptance.** A unit test applies the same filter object to both entry points and gets the same talent id set (ordering may differ).

**Status.** Deck candidate generation, deck refill counts, `search.query` and `search.count` share the same pool builder and `talentFiltersSchema`. Bookers can query a page of talent IDs or request the exact eligible count. The deck still caps its candidate batch and applies its own ranking after selection. Migration `0025` backfills visible standard attributes into `talent_search.attrs` and refreshes them after attribute or definition edits. The Postgres parity test compares the deck's talent ID set, search results and count for the same filter object.

### 8.2 Progressive-disclosure UI

High-value first: category, location + radius, travel, availability, verification, rate range, language, experience.

"All filters": on-camera (age, gender, height, measurements, hair, complexion, tattoos, accents, skills) and crew (discipline, years, equipment, software, genres).

Live result count as filters change.

**Projection first.** `talent_search` has no columns for availability or willingness to travel. M2b collects both (`talent_availability`, `talent_profiles.willing_to_travel`) but left the projection to this milestone: add the columns and extend `refresh_talent_search` and its triggers before building these two filters.

**Acceptance.** Changing category updates the count without waiting for a full deck restart. Over-constrained filters show a low count, not a spinner forever.

**Status.** Discover opens a filter panel with common controls in Basic and on-camera and crew options in Advanced. Filter rows open bottom sheets, travel and verification use switches, and location radius and playing age have sliders. A debounced `search.count` reads the draft. Applying it starts the filtered deck, and closing the panel discards the draft. Migration `0026` projects travel willingness and booked months, backfills existing profiles, and adds coordinates for the seeded city centres. A selected month includes available and partly available talent. Verification uses a current approved ID check. An active role with a written brief unlocks the sensitive preferences in Advanced (8.4).

### 8.3 Rate privacy

Talents with `rate_visibility = 'hidden'` appear in results, flagged `rateOnRequest`. They are not excluded. Ranking must not penalise hidden rates (already true if quality_score ignores it — assert it).

**Acceptance.** Filter `rate_day_min >= 100000` still returns a hidden-rate talent, flagged `rateOnRequest`. Completeness/quality unchanged by hiding.

**Status.** `search.query` returns one list of matches in quality order. Each entry carries `rateOnRequest`, which is true when the booker can't see a day rate: none is set, it is hidden, or it is verified-only and the booker lacks professional approval. Hiding a rate never moves a talent down the list. Budget filters never exclude on-request talent, and `search.count` includes them. Integration tests cover the ₦100,000 minimum, an on-request talent ranked above a priced one, pagination, and scores unchanged both right after hiding a rate and after recomputation. The existing search projection supplies the rate data.

### 8.4 Sensitive-tier guard + audit

Single function in `packages/core`. Sensitive keys (complexion, ethnicity, body measurements, gender) require an active role with a non-empty brief. On pass, write `sensitive_filter_audit` **in the same transaction** as the query. Soft weight in scoring (M5 `roleSoftMatch`); never a hard SQL `WHERE complexion =`.

Talent-visible: which of their attributes were used to surface them.

**Acceptance.** Integration test: sensitive filter without a brief is rejected and **no** audit row **or** a rejection row — specify reject with no query execution. With a brief, query runs and audit row exists with `booker_id`, `role_id`, attributes, `result_count`. Killing the request between query and audit is impossible because they share a transaction.

Property test: sensitive keys never appear as hard exclusions.

**Status.** Sensitive preferences require the booker's own role in an active project with a non-blank brief. Rejected requests stop before the candidate query and create no audit row. Allowed search queries (once per search, on the first page), counts, deck starts, refills that queue someone, and inspector replays write to `sensitive_filter_audit` in the transaction that runs the query. Each row records the role, booker, sensitive criteria, source, and the total result count. Audit rows have no foreign keys to the booker or role, so they survive either being deleted. Inspector replays also record the operator. Search pages retain their quality order and counts include all eligible candidates. In the deck, sensitive preferences contribute only to the role score. Missing, withheld ("prefer not to say") and not-consented values are neutral, and candidates who miss the preference remain eligible. Matching on a private attribute is opt-in per value in Studio; migration `0028` withdrew consent from values saved before 8.4. Studio lists the private attributes that fully matched on a served card, limited to ones the talent still has saved and allowed. Booker-facing cards omit the sensitive score and attribution. Migration `0027` creates the private audit table and stores attribution on queued cards.

### 8.5 Saved filters

`saved_filters` CRUD, reusable across projects.

**Acceptance.** Save "Lagos actresses 20s Yoruba", apply to a new role.

**Status.** Discover → Filters → Saved filters lets bookers save the current draft, load a named set into another role's draft, rename it, replace its criteria, or delete it. Apply filters uses the destination role's rules. The panel flags attributes it skips when they are unavailable in that role. The saved set keeps them, including when it is replaced from that role. Names are unique per booker, ignoring case, and a booker can keep up to 50 sets. A set saved under an older filter schema still lists, marked out of date, and can be renamed, replaced or deleted. Saving with a role that no longer exists falls back to no role. Migrations `0029` and `0030` store sets per booker so they can be reused across projects. Integration tests cover the named example, cross-project reuse, ownership, the sensitive-filter guard, unique names, the cap, kept attributes, out-of-date sets and missing roles.

### 8.6 Live counts performance

Exact `count(*)` under 5,000 estimate; above that, planner estimate via `EXPLAIN (FORMAT JSON)` rendered as "1,000+". Statement timeout 200ms. p95 `search.count` &lt; 300ms.

**Acceptance.** Timeout test does not hang the API. Large unfiltered count returns a bounded string, not a 5s query.

### 8.7 Free-text

`search_tsv` + `websearch_to_tsquery`.

**Acceptance.** Query "Lufodo" returns talents with that string in bio/credits.

### 8.8 Admin sensitive-filter audit

List by booker and role. Flag outliers (same complexion filter across unrelated projects).

Sensitive attributes never in aggregate marketplace dashboards.

**Acceptance.** Ops can open a booker's audit history. Health dashboard does not chart complexion.

---

## Exit gate

Sensitive filters unusable without an active briefed role; every allowed use writes an audit row in the same transaction. Hidden rates remain visible as on-request. Count endpoint meets timeout/budget.

## Deferred

- Natural-language search (Phase 2)
- Legal sign-off on tier assignments (process; code stays data-driven)

## Risks

| Risk | Decision if it materialises |
|------|------------------------------|
| `count(*)` still slow | Rely on estimates earlier; do not add a search engine in v1 |
| Bookers confused that complexion is disabled until they write a brief | Copy in the filter sheet explaining why; do not loosen the guard |
