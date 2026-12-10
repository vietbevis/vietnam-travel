# Reset Smartcard Demo Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for implementation in this workspace. Do not commit, push, or apply the reset.

**Goal:** Add an explicit, local-only cleanup tool after a volatile jCardSim demo, preserving financial obligations and business history.

**Architecture:** Read the complete smartcard relationship snapshot before building an allowlisted mutation plan. Default to dry-run; apply requires the exact local demo identity, offline acknowledgement, unchanged plan hash, interactive confirmation, and one MongoDB transaction. Keep retired cards and financial history as tombstones.

**Tech Stack:** Node CommonJS, existing Mongoose MongoDB driver, node:test; no new dependency.

**Spec:** User request of 2026-12-04; relationship map and operating instructions in `docs/SMARTCARD_DEMO_RESET.md`.

## Global Constraints

- Never execute a real demo reset during implementation.
- Do not load `.env`, ambient `DATABASE`, secrets, or change website security or Agent startup.
- Preserve the existing dirty workspace; changes are confined to new tool/tests/docs and a guide link.
- Exact production CLI target: loopback 127.0.0.1:27019, vietnam-travel-smartcard-demo, directConnection=true, rsdemo PRIMARY, existing synthetic seed markers.
- Never forgive money, invent receipts/refunds, delete financial history, or replay a used ticket.

## Review Focus

- Signed operations whose TTL row disappeared still block through durable transaction/ticket markers.
- Failed/expired gateway attempts may receive late success and must remain intact; unresolved queries block.
- Checked-in tickets preserve usage evidence while closing synchronization with the vanished chip.
- Old JWTs/preTokens must fail after cardRequired is cleared.
- A changed plan or write failure must leave all collections untouched.

### Task 1: Read relations, test guards and planner

- [x] Read card, transaction, issuance, operation, nonce, admin/customer auth, order, gateway, OTP, enrollment, notification/watch models and caller contracts.
- [x] Add failing tests for exact CLI target, money/reconciliation/orphans, wallet holds, ticket/check-in ambiguity, immutable history, and new issuance eligibility.
- [x] Run `node --test test/reset-smartcard-demo.test.js`; verify missing implementation fails.
- [x] Implement `scripts/reset-smartcard-demo.cjs` with pure `buildPlan(snapshot)`, argument parsing, complete read snapshot, safe report, and local identity guard.
- [x] Verify unit tests pass.

### Task 2: Atomic writer and usage

- [x] Test the writer using only guarded `vietnam-travel-smartcard-test` on an isolated replica set; verify dry-run writes nothing, apply preserves business data, stale plan refuses, and failure rolls back.
- [x] Add offline checks, exclusive maintenance lock, plan-bound interactive confirmation, and transactional revalidation.
- [x] Document relations, blocked cases, money/unused-ticket policy, commands, and next issuance; link from the manual guide.
- [x] Run targeted tests, syntax check, CLI help/rejection checks, and read-only demo dry-run if available. Review diff. Record evidence below.

## Execution notes

- Owner clarification: retain confirmed balances and unused tickets, transfer via the existing same-customer replacement flow. Only unknown/unreconciled financial/check-in results block. Do not require a new purchase or payment.
- Builder choice: require explicit --operator-id of an active existing staff account with the current replacement permissions. Assign replacement sources to that actor; preserve used tickets byte-for-byte and clear only stale chip command IDs. Staff cards are reissued normally before customer replacement step-up.
- Account credentials/roles/profiles remain unchanged; only cardRequired/sessionVersion and customer authEpoch change for authentication cleanup.

## Verification and review, 2026-12-04

### Owner-authorized scope correction

Owner requested public Sandbox merchant 554 restoration without changing active merchant; relationship-based payment scope; retained unresolved external tour attempts; late callback regression after reset and replacement. No real reset authorized.

- [x] Restore only local ignored `ZALOPAY_PREVIOUS_*` from https://developer.zalopay.vn/start/; verify active merchant 2554 and unrelated variables unchanged. Query all six through real Sandbox without any status writes.
- [x] Read graph for six attempts: all guest tour orders, no member/guest profile association, no card references/transactions/operations/watches, no wallet holds, items `none` with no use/sign markers.
- [x] RED then GREEN unit case: independent guest/member external tour attempts on either gateway do not block; wallet, chip items, ops and watch associations still block. No attempt mutations.
- [x] Real isolated Mongo/API tests: preserve pending/reviewRequired, late signed callback after reset and after reissue, guest/member settlement idempotency, unresolved topup remains blocking.
- [x] Update guide and final evidence; regression and read-only live demo dry-run. Policy version becomes V2 so old plan hashes cannot authorize the changed scope.

The exemption applies only to identified external tour orders with matching gateway/amount and no direct wallet/chip relation. It never classifies payment success/failure or edits an attempt. Missing/mismatched targets remain blocking. Merchant query helpers, settlement, website security and Agent startup stay unchanged.

V2 evidence:

- Unit/regression: 105 PASS, 0 FAIL/SKIP in `.superpowers/reset-payment-scope-regression.log`; includes 30 reset unit tests and existing payment/card regressions.
- Reset Mongo/API: 10 PASS, 0 FAIL/SKIP in `.superpowers/g31/reset-payment-scope-run-Qmtwfn/integration.log`.
- Existing Sandbox payment integration: 15 PASS, 0 FAIL/SKIP in `.superpowers/g31/reset-payment-gateway-regression-run-KPTAcJ/integration.log`.
- Independent read-only review of V2: no Critical/Important findings. Reviewer ran 30 reset unit tests and syntax; reviewed integration source/log. Local .env values, real Sandbox transport, actual demo reset, browser/devices and unrelated dirty changes excluded from that review and assessed separately by the primary agent.
- Real Sandbox query: all six HTTP 200; four old-merchant `2/-54`, two current-merchant `2/-217`, all `is_processing=true`. All attempt documents unchanged; no create/settle/close call was made for them.
- Real local dry-run: exit 0, blocked=false, blockers 0, preservedExternalPayments 6. Expected writes only auth cleanup on 2 admin accounts and 851 customer epochs; this plan has NOT been applied.
- Merchant restoration recorded in `.superpowers/merchant554-restored-2026-12-04.json`; only ignored local previous-merchant variables changed. Active2554 and unrelated config unchanged; values not printed or staged.

### V1 historical evidence before scope correction

- Initial RED: 19/19 missing implementation failures in `.superpowers/reset-smartcard-red.log`.
- Final unit: 27 PASS, 0 FAIL, 0 SKIP; `.superpowers/reset-smartcard-review-green.log`.
- Isolated replica-set/API: 6 PASS, 0 FAIL, 0 SKIP; `.superpowers/g31/reset-smartcard-final-run-b4oPkK/integration.log`. Harness owned Mongo 27018 and Agent 32058 and stopped them on completion; all writes used guarded `vietnam-travel-smartcard-test`, never demo.
- Existing card schema/sync/status/crypto/admin-op unit regressions: 51 PASS, 0 FAIL, 0 SKIP; `.superpowers/reset-smartcard-regression.log`.
- Independent read-only review: five Important findings; each reproduced RED then fixed GREEN: legitimate closed source receipts, failed attempts with paid provider query, complete moved-credit chains including cycles/failed leaves, unavailable ticket owners, conflicting ticket usage evidence. No Critical/Minor findings remain from that review. Added next-demo API reset and interrupted-issuance coverage.
- Review declined actual demo execution, browser/device/provider acceptance and unrelated dirty changes: these remain outside this implementation's verification scope. No reset, commit or push authorized/performed.
- Live local demo read-only dry-run: BLOCKED with six PAYMENT_RECONCILIATION attempts, all pending/reviewRequired/query-window-ended/lastQueryState pending; no reset applied. `.superpowers/reset-smartcard-demo-dry-run.log`.
- CLI help, invalid target rejection and `node --check scripts/reset-smartcard-demo.cjs` pass. No dependencies, website security code or Agent startup changes.
