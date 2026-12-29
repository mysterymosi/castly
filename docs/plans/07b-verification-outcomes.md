# M7b — Verification outcomes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ops can withdraw a booker's professional verification with a reason, and bookers get a push when their verification is approved, rejected or withdrawn.

**Architecture:** A withdrawal is recorded on the approved `verifications` row, so the approval history survives. `activeProfessionalApproval()` is the one definition of "verified" and every gate and badge already reads it, so one extra condition there turns access off everywhere. Results use the existing push pipeline with a new `verification` category; the text is worked out at delivery from the current record.

**Tech Stack:** Postgres and drizzle, tRPC, pg-boss, vitest, Next.js 16 (ops console), Expo Router (mobile).

**Spec:** [PRD](../PRD.md) §7.6, §7.6.1, §7.7. [TECH_SPEC](../TECH_SPEC.md) §14, §16. Extends [M7](07-trust.md) 7.3. The specs do not describe withdrawal; the decisions below fill that gap.

**Status:** Done, on branch `feat/m7b-verification-outcomes`.

## Decisions

| Question | Decision | Why |
|---|---|---|
| What happens to published roles? | They come off the board in the same transaction. The booker can publish them again once re-approved. | Leaving a suspected scammer's roles up defeats the button. |
| What happens to unanswered interests? | They close (`expired`). | Accepting one would open a chat with someone we no longer vouch for. |
| What happens to existing chats? | They stay. The booker cannot send; talent still can. The verified badge goes. | Talent keep their record of what was said. Warning them in the chat belongs with 7.7. |
| Can the booker apply again? | Yes. The reviewer sees the last withdrawal and its reason. | Mistakes happen, and a person still decides. |
| Is there an undo? | No. The booker resubmits and ops approve. | An undo could not restore closed interests, so it would only half work. |
| Is the reason shown to the booker? | Yes, in the app. The push says only that verification was withdrawn. | They need to know what to fix. A lock screen is not the place for it. |
| Does this suspend the account? | No. | Bans are part of 7.6. The ops console has no suspend action today. |

## Global Constraints

- Verification is never charged for, in any tier.
- Store references and outcomes only. No documents, no free-text notes about a person.
- Every gate is enforced in the API, not only in the UI.
- Every notification write is idempotent on `(user_id, category, subject_id)`.
- App builds already in use must keep working. Do not add a value to `ProfessionalVerificationState["state"]`: an old build shows any unknown state as "Under review".
- Read `node_modules/next/dist/docs/` before changing the ops console. Run `pnpm exec intent list` before editing and load matching skills.
- Apply new migrations with `pnpm db:migrate`, confirm the target is the local database first, and report them.
- Check changed mobile screens on the iOS simulator before calling a task done.
- After each task, set its **Status** line here to Done, with what was checked.

## Review Focus

1. **Approved, then withdrawn on the same record.** Both pushes share a dedupe key, so the second insert would be silently ignored. The booker must still get the withdrawal push. (Task 2)
2. **Withdrawal at the same moment as a swipe or publish.** The access check runs before those transactions start. Nothing sent or published may survive a withdrawal. (Task 1)
3. **The booker resubmits before the push goes out.** A "rejected" push for a request that is now under review is wrong and must not be sent. (Task 2)
4. **Two admins act on the same booker, or one double-clicks.** The second gets a clear conflict, and the first reason stands. (Task 1)
5. **A booker with more than one active approval.** Withdrawing one must not leave another granting access. (Task 1)

---

### Task 1: Withdraw an approval (API)

**Status:** Done. Migration `0041`. `admin.verification.withdraw` and `admin.verification.approvals` (`apps/api/src/booker/withdrawal.ts`). `assertApprovedForUpdate` closes the race for swipes and publishing. Tests: `src/booker/withdrawal.integration.test.ts`; both race tests fail without the lock.

**Files:**
- Modify: `packages/db/src/schema/verification.ts`; create migration `0041_verification_withdrawal`
- Modify: `packages/schema/src/professional-verification.ts`
- Modify: `apps/api/src/booker/verification.ts`, `booker/professional-review.ts`, `booker/errors.ts`
- Create: `apps/api/src/booker/withdrawal.ts`
- Modify: `apps/api/src/deck/swipe.ts`, `project/service.ts`, `admin/errors.ts`, `admin/router.ts`, `trpc/errors.ts`
- Test: `apps/api/src/booker/withdrawal.integration.test.ts` (add it to `test:integration` in `apps/api/package.json`)

**Interfaces — produces:**

```ts
// packages/schema/src/professional-verification.ts
export const professionalWithdrawalReasons = ["evidence_not_theirs", "no_longer_valid", "misconduct"] as const
export type ProfessionalWithdrawalReason = (typeof professionalWithdrawalReasons)[number]
export const withdrawVerificationInput // { verificationId: uuid, reason }
export const professionalApprovalsInput // { view: "verified" | "withdrawn", query?: trimmed 2–120 chars, page: default 0 }
export const professionalApprovalsSchema // { entries: ProfessionalApproval[], hasMore: boolean }
// ProfessionalApproval: { id, method, reference, submittedName, companyName, signInEmail, approvedAt,
//   approvedBy: string | null, publishedRoles: number,
//   withdrawal: { reason, withdrawnAt, withdrawnBy: string | null } | null }
// ProfessionalVerificationState gains: withdrawalReason: ProfessionalWithdrawalReason | null
// ProfessionalQueue entries gain: previousWithdrawal: { reason, withdrawnAt } | null

// apps/api/src/booker/withdrawal.ts
export async function withdrawVerification(db: Db, adminId: string, input): Promise<{ ok: true }>
export async function listApprovals(db: Db, input): Promise<ProfessionalApprovals>

// apps/api/src/booker/verification.ts
export async function assertApprovedForUpdate(tx: Tx, bookerId: string): Promise<void>
```

tRPC: `admin.verification.withdraw` (mutation) and `admin.verification.approvals` (query), both `adminProcedure`.

- [x] **Step 1: Write the failing tests** in `withdrawal.integration.test.ts`, using the `deck-fixtures` and `board-fixtures` helpers:

```ts
it("turns off everything approval turned on")
// After withdraw({ verificationId, reason: "misconduct" }):
//   deck.swipe interest, message.send as the booker, role.publish → FORBIDDEN; a pass still succeeds
//   professionalVerification.status → { state: "retry", withdrawalReason: "misconduct", reviewReason: null, attemptsRemaining: 3 }
//   booker.getProfile verificationTier is not "professional"
//   the row keeps status "approved", reviewedBy and reviewedAt, and gains withdrawnAt, withdrawnBy, withdrawalReason
it("takes the booker's roles off the board and leaves other bookers' roles up")
it("closes unanswered interests and leaves accepted ones, their match and chat alone")
// interest.accept on the closed one → PRECONDITION_FAILED
it("withdraws every active approval the booker holds")
it("refuses a second withdrawal and keeps the first reason") // Promise.allSettled of two: one ok, one CONFLICT
it("leaves nothing behind when a swipe or publish races the withdrawal")
// 10 rounds of Promise.allSettled([swipe or publish, withdraw]): afterwards, no pending interest and no published role
it("lets the booker apply again, and shows the reviewer why they lost it")
// queue entry: previousWithdrawal: { reason: "misconduct", withdrawnAt: expect.any(String) }; approve → swipe succeeds
it("lists verified and withdrawn bookers, and finds one by name, company or email")
it("is for admins only") // both procedures → FORBIDDEN for a booker
```

- [x] **Step 2: Run them.** `pnpm --filter api exec vitest run src/booker/withdrawal.integration.test.ts`. Expected: FAIL, because `admin.verification.withdraw` does not exist.

- [x] **Step 3: Add the columns.** Enum `verification_withdrawal_reason` with the three reasons. On `verifications`: `withdrawn_at timestamptz`, `withdrawn_by uuid` → `users.id` `on delete set null`, `withdrawal_reason`. Check `verifications_withdrawal_complete`: `withdrawn_at` and `withdrawal_reason` are both null or both set, and only when `tier = 'professional' and status = 'approved'`. Generate with `pnpm --filter @workspace/db db:generate --name verification_withdrawal`, read the SQL, then migrate.

- [x] **Step 4: Update the definition of verified.** Add `isNull(verifications.withdrawnAt)` to `activeProfessionalApproval()`. In `getProfessionalVerification`, the latest record being withdrawn gives `state: "retry"` and its `withdrawalReason`; otherwise `withdrawalReason` is null.

- [x] **Step 5: Implement `withdrawVerification`** in one transaction, in this order:
  1. Lock the booker's `booker_profiles` row `for no key update`. A plain `for update` could deadlock with a talent accepting an interest, because the new match's foreign key needs that row.
  2. Check that `verificationId` is still active. If not, throw `AdminError("This verification is no longer active", "verification_not_active")`, mapped to `CONFLICT`.
  3. Set the withdrawal fields on every active professional approval for that booker.
  4. Unpublish their published roles: `isPublished: false, publishedAt: null`. Leave `boardRemovedAt` alone; that is a separate decision about one role.
  5. Set their `pending` interests to `expired`.

- [x] **Step 6: Close the race.** `assertApprovedForUpdate` selects the `booker_profiles` row `for share`, then throws `BookerError("Professional verification is required", "approval_required")` (`FORBIDDEN`) without an active approval. Call it first in the `publishRole` transaction, before `lockOwnedRole`, and first in the swipe transaction when the direction is `interest`. Taking it first keeps the lock order the same everywhere.

- [x] **Step 7: Implement `listApprovals`.** 30 a page, following `listForModeration`. `verified` is active approvals, newest decision first. `withdrawn` is a history, newest withdrawal first. `query` matches submitted name, company or email with the escaping `searchBookers` uses. Add `previousWithdrawal` to the queue.

- [x] **Step 8: Run the new tests, then the API integration suite.** Expected: PASS. One known exception: `professional-review.integration.test.ts` "derives work email…" fails where the local database has a decision from the last 7 days. Fix that here: read `decidedCount` before the test acts, expect it to rise by 2, and check the median only when it started at 0. Do not change existing local data.

- [x] **Step 9: Update `TECH_SPEC.md`** §5.8 (new columns) and §16 (withdrawal and its effects). Commit: `feat(verification): let ops withdraw a booker's approval`.

---

### Task 2: Tell the booker the result (API)

**Status:** Done. Migration `0042`. Text is chosen at delivery in `apps/api/src/booker/verification-push.ts`; `replacePush` lets a withdrawal follow an approval on the same record. Tests: `src/booker/verification-notify.integration.test.ts`. Not checked: a push arriving on a real phone.

**Files:**
- Modify: `packages/db/src/schema/notification.ts`; create migration `0042_verification_notifications` (separate from 0041)
- Modify: `apps/api/src/notification/events.ts`, `notification/expo.ts`, `booker/professional-review.ts`, `booker/withdrawal.ts`
- Create: `apps/api/src/booker/verification-push.ts`
- Test: `apps/api/src/booker/verification-notify.integration.test.ts` (add it to `test:integration`)

**Interfaces**
- Consumes: `withdrawVerification` and the withdrawal columns from Task 1; `recordPush(tx, category, subjectId, userIds)`.
- Produces: notification category `"verification"`; `verificationPushBody(db: Db, userId: string, verificationId: string): Promise<string | null>`; `replacePush(tx, category, subjectId, userId)` in `events.ts`.

**Copy**

| Outcome | Push |
|---|---|
| Approved | You’re verified. You can now contact talent and publish roles. |
| Name mismatch | The name on your verification didn’t match your evidence. Open Castly to correct it. |
| Evidence rejected | We couldn’t verify you from that evidence. Open Castly to try again. |
| Withdrawn | Your professional verification was withdrawn. Open Castly to see why. |

- [x] **Step 1: Write the failing tests**, delivering through a stubbed Expo as `open-role/notify.integration.test.ts` does:

```ts
it.each(outcomes)("sends %s") // approved, name mismatch, evidence rejected: exact body, data: { category: "verification", subjectId }
it("sends the withdrawal after the approval push for the same record went out") // two deliveries, second is the withdrawal text
it("sends only the withdrawal when approval and withdrawal come before the next fanout")
it("sends nothing when the third mismatch moves to manual review, then sends the final decision")
it("drops a rejection once the booker has resubmitted")
it("records nothing when a review fails with CONFLICT")
it("respects the setting") // preferences default: { category: "verification", enabled: true, cadence: "immediate", frequencyCap: null }; disabled → no job
```

- [x] **Step 2: Run them.** Expected: FAIL, because the category does not exist.

- [x] **Step 3: Add `verification`** to `notificationCategory`, generate the migration and apply it.

- [x] **Step 4: Record the push in the same transaction as the decision.** `reviewProfessionalVerification` calls `recordPush(tx, "verification", request.id, [request.userId])`, except when the mismatch creates a manual-review entry: nothing is asked of the booker then. `withdrawVerification` calls `replacePush` with `input.verificationId`. `replacePush` deletes the existing row for that key, then calls `recordPush`, so the withdrawal is not treated as a repeat of the approval.

- [x] **Step 5: Implement `verificationPushBody`** and call it from `notificationBody`. Return null unless the record belongs to the user and is still their latest professional submission (`provider` not null, ordered as in `getProfessionalVerification`).

- [x] **Step 6: Run the new tests, `notification.integration.test.ts` and `open-role/notify.integration.test.ts`.** Expected: PASS. Update TECH_SPEC §14 and add "verification result" to the Booker list in PRD §7.7. Commit: `feat(verification): notify bookers of the result`.

---

### Task 3: Withdraw from the ops console

**Status:** Done. Checked against the running console with a throwaway booker: search, missing reason, withdrawal, role removal, Withdrawn list, link from Open roles. On a conflict the message stays and the list is not refreshed, because refreshing would remove the row and the message with it. That message was not seen in a browser; the API's refusal is tested.

**Files:**
- Modify: `apps/admin/app/(console)/verification/page.tsx`, `actions.ts`
- Create: `apps/admin/app/(console)/verification/approvals-table.tsx`, `withdraw-form.tsx`, `reasons.ts`
- Modify: `apps/admin/app/(console)/open-roles/page.tsx`

**Interfaces — consumes:** `admin.verification.approvals`, `admin.verification.withdraw` and `previousWithdrawal` from Task 1.

**Reason labels:** `evidence_not_theirs` "Evidence belongs to someone else"; `no_longer_valid` "Evidence no longer valid"; `misconduct` "Broke Castly's rules".

- [x] **Step 1: Add three views** in the open-roles tab style: Waiting (default, today's queue), Verified, Withdrawn. The URL holds `view`, `q` and `page`; an invalid value falls back to Waiting. Verified and Withdrawn have a search box ("Name, company or email").

- [x] **Step 2: Add the withdraw form** to each Verified row, following `RemoveForm`: a required reason and a destructive "Withdraw" button labelled "Withdraw verification for {name}". Above the button, say what will happen: "Takes {n} published roles off the board and closes unanswered interests. This can't be undone; the booker can apply again." Leave out the roles part when `publishedRoles` is 0. On `CONFLICT`, refresh and keep the message visible.

- [x] **Step 3: Show earlier withdrawals** in Waiting: "Verification withdrawn {date} · {reason}" under the submitted name.

- [x] **Step 4: Link from Open roles.** For a verified booker with an email, add "Review verification" to `/verification?view=verified&q={email}`. Taking down a scam role usually leads here next.

- [x] **Step 5: Verify.** `pnpm --filter admin typecheck`, lint and test: PASS. In a browser with a throwaway local booker, check search, withdraw with and without a reason, the second-admin conflict, and the Withdrawn tab. Remove the throwaway booker afterwards. Commit: `feat(admin): withdraw booker verification with a reason`.

---

### Task 4: Show it in the app

**Status:** Done. Checked on the iOS simulator: approved, all three withdrawal reasons, waiting, and the Profile row changing both ways. The "Notify me" button and the setting were checked with a simulated device status, because that build has no push. Not checked: Android, light mode.

**Files:**
- Modify: `apps/mobile/src/app/booker-verification.tsx`, `apps/mobile/src/notification/notification-settings.tsx`

**Interfaces — consumes:** `withdrawalReason` (Task 1); category `verification` (Task 2); existing `pushDeviceOptions(userId)` and `syncPushDevice(true)`.

- [x] **Step 1: Explain a withdrawal** above the form, in the same place as the rejection messages:

| Reason | Message |
|---|---|
| `evidence_not_theirs` | We withdrew your verification because the evidence belongs to someone else. Apply again with your own. |
| `no_longer_valid` | We withdrew your verification because your evidence is no longer valid. Apply again with something current. |
| `misconduct` | We withdrew your verification because of activity that breaks Castly’s rules. You can apply again, and a reviewer will look at what happened. |

Follow each with: "Any roles you published are off the open-roles board. You can publish them again once you’re verified."

- [x] **Step 2: Fix the approved text:** "You can now express interest in talent, message your matches and publish roles."

- [x] **Step 3: Offer the push while they wait.** Under review and In manual review: when the device is `registered`, say "We’ll notify you when it’s decided." When it is `enable`, show a secondary "Notify me" button that calls `syncPushDevice(true)`. Otherwise keep "You can check your status here."

- [x] **Step 4: Add the setting:** label "Verification updates", icon `verified`. Skip categories this build has no label for, so the next new category does not show an untitled row.

- [x] **Step 5: Verify on the iOS simulator** with a throwaway booker: approved, each withdrawal reason, resubmitting, the waiting screen, the new setting, and the Account row changing to "Not verified" after a withdrawal. Run mobile typecheck, lint and tests: PASS. Commit: `feat(mobile): explain withdrawn verification and offer result alerts`.

---

## Exit gate

**Met 2026-12-28.** An independent review found that a withdrawn booker could still attach a rewritten brief to a match; `match.attachBrief` now needs approval too.

- Ops can find a verified booker and withdraw approval without SQL.
- That booker then cannot send interest, message or publish; their roles are off the board; their unanswered interests are closed.
- Approval, rejection and withdrawal each create exactly one push with the right text.
- Full API integration suite, unit tests, typecheck, lint, `db:check`, `db:assert-rls` and `db:assert-booker` pass. Migrations 0041 and 0042 are applied locally.

## Deferred

- **Expiring approvals.** The column and checks exist, but nothing sets a date. Decide once there is a renewal reminder to go with it.
- **A second channel.** A booker with push off sees the result only in the app. PRD §7.7 plans SMS for important events.
- **Opening the right screen from a push.** Tapping any push only opens the app today.
- **Suspending accounts, and warning talent already chatting with the booker** (7.6 and 7.7).
- **Checking CAC numbers automatically and matching the applicant to the company's directors.**

## Known gaps

- If an approval push is still waiting to retry when ops withdraw, the booker can get the withdrawal push twice. The text is right both times.
- Fixed after merge: a booker's message already being sent when ops withdraw is now refused (`sendMessage` calls `assertApprovedForUpdate`).
- A swipe caught mid-withdrawal shows "Interest wasn't sent" without a link to verification. The next one shows it.
- Release the app before the API. Older builds show an unnamed switch in notification settings, and a withdrawn booker sees the plain form with no reason.
- Talent also see the "Verification updates" setting, though only bookers get these pushes today.

## Risks

| Risk | Decision if it materialises |
|------|------------------------------|
| Push delivery to real phones is still unproven (waits on Apple setup) | Ship anyway; the app shows the same result. Test on a phone before relying on it |
| A withdrawn booker reapplies with different evidence | The reviewer sees the earlier withdrawal. If it recurs, bring forward account suspension from 7.6 |
