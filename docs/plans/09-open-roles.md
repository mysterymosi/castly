# M9 — Open roles

**Goal.** A talent can raise a hand on a published role and appear higher in that role's deck. No plan can sell extra or boosted raises.

**Depends on.** M4 — roles with briefs. M5 — scoring already has `raisedHandFlag` (currently 0). M7 — `role.publish` is gated on `verifiedBooker`.

**Spec references.** PRD §7.4, §3.3. TECH_SPEC §5.7 `raised_hands`, §15.

---

## Tasks

### 9.1 Publish toggle

**Status:** Done. Checked on the iOS simulator (publish, unpublish, missing fields, removed role, verification prompt). `role.publish` (`verifiedBooker`) and `role.unpublish` (`booker`, so a booker whose approval lapsed can still withdraw), migration `0037`. Roles gained `city_id`, because a published role must show a location. Publishing needs a brief, category and location; dates and rate are optional, and a published role cannot be edited to drop any of the three. A role whose shoot is over can't be published, and if the dates pass while it is published the booker's card says it is hidden (`role.shootOver`). A booker whose approval lapsed must unpublish a role before editing it, because an edit goes straight to the board. `openRole.browse` (`apps/api/src/open-role/`) returns the 50 newest published roles, unfiltered until 9.2, without the booker, company, project name or requirements. Archiving a project unpublishes its roles, and a suspended booker's roles are hidden. `admin.openRoles.unpublish` records a reason (`fee_solicitation | policy_breach`) and blocks republishing that role until ops allow it again (9.8). Mobile: location in the role form, and a switch with a confirmation on each role card. Tests: `src/project/role-publish.integration.test.ts`.

`role.publish` / `unpublish`. Default off. Published role shows brief, category, location, shoot window, rate range if given, booker verification status.

Admin can unpublish a brief that solicits fees.

**Acceptance.** Unpublished roles do not appear on the board. Publishing requires verified booker. Confidential default remains off for new roles.

### 9.2 Board for talent

**Status:** Done. Checked on the iOS simulator (default and widened filters, brief, paging, empty states). `openRole.browse` takes `categories: mine | all` and `location: mine | anywhere`, both `mine` by default, and pages by publish time and id. `mine` is resolved on the server; an unset city or no categories turns that filter off. A category also matches its parent, as role decks do. Leaves out the caller's own roles and any booker across a block. Mobile: a Roles tab in talent mode (`app/(tabs)/open-roles.tsx`) with a chip for each filter. Tests: `src/open-role/browse.integration.test.ts`.

`openRole.browse` defaults to the talent's categories and city, with light extra filters.

**Acceptance.** A Lagos actor does not see an Abuja gaffer role by default. They can widen location if they choose.

### 9.3 Raise a hand

**Status:** Done. Checked on the iOS simulator (raising, the weekly limit, wrong category, a role closing mid-tap, finished shoots hidden). `openRole.raiseHand` (`talent`), table `raised_hands` (migration `0038`). One transaction locks the talent's profile row, so simultaneous raises cannot pass the cap. A week is a rolling 7 days. The cap is the `raise_weekly_cap` ranking setting (default 5), editable on the ops ranking page and read uncached. Refuses a role that is not on the talent's board, a portfolio that is not live, and a category the talent has not added, because role decks filter on both. Roles whose shoot has ended leave the board. `openRole.browse` returns each role's `hand` state and the week's `raises`. No undo. Tests: `src/open-role/raise-hand.integration.test.ts`.

One tap. No cover letter, no message. Transaction: enforce weekly cap (default 5), unique `(talent_id, role_id)`, insert `raised_hands`.

Does not create a chat or an application inbox. Booker is not obligated to respond.

**Acceptance.** Sixth raise in a week fails. Duplicate raise on the same role fails. Booker's inbox does not gain a message.

### 9.4 Wire `raisedHandFlag` into M5 scoring

**Status:** Done. Checked on the iOS simulator (order and card label). Stage 1 (`apps/api/src/deck/candidates.ts`) reads `raised_hands` for the session's role, and scoring adds `w_raised_hand` (default 0.3, editable on the ops ranking page). Without a role, or on another role, the flag is false. Stage 1 also orders raised hands first, so its 500-row limit cannot drop one that passed the filters. A hand never bypasses the filters, blocks or the 30-day pass window, and one raised after a deck is dealt counts from the next deck. The card's reason line names the hand first, after "Promoted". Tests: `src/deck/raised-hand.integration.test.ts`, `packages/core/src/reason-text.test.ts`.

Non-zero weight from `ranking_weights`. Talent with a raised hand for the **active role** gets the boost in that session only.

**Acceptance.** Golden-deck or integration: same pool, role session, raised-hand talent ranks above an otherwise equal talent. Flag is 0 when the booker has no role or a different role.

### 9.5 Who's hiring

**Status:** Done. Checked on the iOS simulator (nobody active, active with and without roles on the board, tapping a total does nothing). `openRole.whosHiring` (`talent`) returns the number of active bookers per vertical, and nothing that names one, because no booker has agreed to be listed. Active means they opened a deck in the last 7 days; `users.last_active_at` is not used because it also moves when the same person uses their talent side. Counts only bookers with a current professional approval, and leaves out suspended accounts and the caller. Largest first, "other" last. Mobile: a "Who's hiring" panel at the top of the Roles tab, hidden when nobody is active. No migration. Tests: `src/open-role/whos-hiring.integration.test.ts`, `packages/schema/src/booker.test.ts`.

Recently active bookers by vertical. No contact, no profile deep-link that starts a chat.

**Acceptance.** Talent can see that casting directors are active this week; tapping one does not open messaging.

### 9.6 Unsellable guard

**Status:** Done. No screen changed, so there was nothing to check on the simulator. `can(user, feature)` in `packages/core/src/entitlements.ts` is the stub M10 builds on; `PLANS` is empty until then. It refuses any feature about raises, hands or open roles, whatever a plan says, matching on words so a renamed perk is refused too. Tests also fail if a real plan lists one, if a paid boost changes what a raised hand adds (or the reverse), or if the code that counts raises mentions plans, subscriptions or boosts. Each test was seen to fail with the rule broken on purpose. The weekly cap for everyone stays an ops setting. Tests: `packages/core/src/entitlements.test.ts`, `apps/api/src/open-role/unsellable.guard.test.ts` (both run without a database).

In the entitlement/subscription module (stub if M10 not done): **no plan grants extra raises or boosted raises**. Encoded as a test that will keep failing if M10 adds a feature flag that violates it.

**Acceptance.** A test constructs a hypothetical `plan = 'pro'` with `extra_raises: 10` and `can(user, 'extra_open_role_raises')` is false. M10 must not weaken this test.

### 9.7 Notifications

**Status:** Done, except delivery to a real phone, which waits on the same Apple setup as 6.5. The settings row was checked on the iOS simulator with the section forced visible, because that build has no push module. `role.publish` queues an `open_role` push (migration `0039`) in its own transaction for every live talent whose default board shows the role: their category or its parent, their city, no block, shoot not over. A talent is told about a role once, ever, even if it is unpublished and published again. Default is at most one push a day (`frequency_cap` 1); the rest are dropped, not saved up, and stay on the board. Nothing is sent if the role has left the board by delivery. Other pushes go first, so a role sent to thousands never delays an interest or message. Publishing took about 0.3s with 20,000 matching talent. Editing a published role does not notify again. Tapping a push only opens the app, as for every category. Tests: `src/open-role/notify.integration.test.ts`.

Talent: new open role matching their categories (respect frequency caps from M6).

**Acceptance.** Publishing a matching role notifies once, not on every board refresh.

### 9.8 Open-role moderation

**Status:** Done. Checked in a browser (list, takedown, a row another admin already changed, allowing again) and on the iOS simulator (the booker's message). Ops console page `/open-roles` with Published and Taken down lists; API in `apps/api/src/open-role/moderation.ts` (`admin.openRoles.list | unpublish | restore`). Published is ordered by last change, so a brief edited after it was checked returns to the top, marked "Edited since". Roles talent can't see now (shoot over, booker suspended) are listed and marked. A third removal reason, `prohibited_question` (migration `0040`), covers briefs that ask for anything in the prohibited tier (PRD §7.3.1). `restore` lets the booker publish again but does not publish the role, and it clears the removal, so no history of it is kept. An installed app shows a removal reason it doesn't know as a general breach. Taking a role down does not suspend the booker or notify them. Tests: `src/open-role/moderation.integration.test.ts`, `packages/schema/src/project.test.ts`.

Admin list of published briefs; remove if fee solicitation or policy breach.

**Acceptance.** Ops can take a role off the board without deleting the project.

---

## Exit gate

Raised hand measurably lifts deck position for that role. Weekly cap holds. Entitlement test forbids selling raises. Publish defaults off.

**Status:** Met on 2026-12-28, after a fresh review of the whole branch.

- Raised hand lifts deck position: `src/deck/raised-hand.integration.test.ts`
- Weekly cap holds, including simultaneous raises: `src/open-role/raise-hand.integration.test.ts`
- Raises can't be sold: `packages/core/src/entitlements.test.ts`, `src/open-role/unsellable.guard.test.ts`
- Publishing is off by default: `src/project/role-publish.integration.test.ts`

Known gaps from the review, not fixed:

- Role pushes go out 100 a minute, after all others. 20,000 matching talent takes over 3 hours, and steady heavy traffic in other categories would hold them back entirely.
- The booker's project screen doesn't refetch on focus, so a takedown, a restore or a new approval can show late.
- Allowing a role again keeps no history, so ops can't see repeat offenders.
- `raiseHand` doesn't check the deck's country filter. This matters once there is a second country.
- The publish-failure alert offers "Edit role" even when editing can't help.
- The deck inspector offers "Raised hands a week" as an override, where it does nothing.
- App builds from before M9 show an untitled row for `open_role` in notification settings.
- No test covers publishing at the same moment as archiving or a takedown.

Fixed after merge, from review comments on the pull request: a role could be added to a project while it was being archived; publishing without current approval now opens the verification sheet; in the ops console, a malformed page number no longer switches lists and a failed takedown keeps the chosen reason. CI now runs `db:assert-prohibited`. If the API is unreachable, the console shows an error page with "Try again" (`apps/admin/app/error.tsx`).

## Deferred

- Structured applications / casting calls (Phase 2)
- Web listing of open roles (optional follow-up; mobile is enough for v1)

## Risks

| Risk | Decision if it materialises |
|------|------------------------------|
| Bookers never publish because default-off is too quiet | Prompt once after creating a role; do not default on |
| Raise-a-hand becomes spam even at 5/week | Lower the cap via `ranking_weights` / feature flag, no code change required if cap is config |
