# Smart Card Demo V3 Cleanup Plan

> Use superpowers:executing-plans in this session. No real demo reset, commit, push, or service restart.

**Goal:** After stopping Website and Card Agent, one explicit command previews, confirms, backs up and deletes Smart Card demo business data, ready for fresh issuance.

**Architecture:** Strict fixed local demo guard; complete BSON-aware snapshot; pure relationship-based deletion/stock plan; interactive confirmation; verified gzip EJSON backup of all database collections/indexes; one transaction with unchanged snapshot hash. Delete business records, preserve minimal hashed replay tombstones, and scope a callback guard to demo/test databases only. No formal Smart Card flow changes.

**Tech stack:** Existing Node/Mongoose driver, fs, crypto, zlib, node:test; no dependencies.

**Spec:** Latest owner request supersedes V1/V2 asset preservation, replacement and operator-id. `docs/SMARTCARD_DEMO_RESET.md` will describe only V3 behavior.

## Decisions

- Delete all cards, transactions, issuance requests, operations, nonces and CardLogs. Reset all admin cardRequired/sessionVersion and all customer authEpoch/totalSpent, preserving profiles and credentials/roles.
- Select related orders only through wallet payment/references/holds, chip ticket/use markers, transaction/op/watch links, or authenticated customer checkout scope. A customerId/card-owner association alone never selects an order; preserve enrollment-linked guest history, unrelated guest orders and baseline seeded sales without chip links.
- Delete attempts/outbox/notices for selected orders and all topups; restore each deleted order's stock only once, skip explicit prior restoration, reject malformed/ambiguous stock data rather than guess. Keep checkout idempotency fences to prevent stale intent replay.
- Retain only hashes of old gateway references and target identities in a separate technical replay collection, no amounts/customer/card history. Exact local demo callback guard ignores these after normal MAC validation, including legacy fallback and references whose target gets reused. Production namespace bypasses the demo hook.
- Fixed URI by default; `node scripts/reset-smartcard-demo.cjs --apply`. Default/no args and `--dry-run` never write DB or create backups. No operator-id or hash-copy flags. --apply requires live offline checks and typed confirmation, automatic verified backup, then transaction revalidation.
- Full backup retains data/indexes in canonical EJSON gzip with SHA256 and manifest; read-only `--verify-backup` checks recoverability. No automatic restore into demo.

Review fixes: removed the overbroad card-owner order heuristic; restoration markers must be finite Dates; snapshot/backup reads BSON without promotion and planner uses a separate relaxed numeric view. Added RED/GREEN tests for each. Full isolated restore rebuilds all backed-up collections/options/indexes and asserts small Long/integral Double/Int32 types and validator/index metadata.

## Tasks

- [x] RED unit tests for clean deletion scope, preserved unrelated data, stock/idempotency, minimal replay identities, backup failure and simplified CLI.
- [x] Implement V3 planner/backup/writer; preserve strict target/offline/transaction guards.
- [x] RED integration for old signed callbacks/legacy fallback after wipe and attempted target reuse; implement demo-only hook, keeping normal/production callbacks unchanged.
- [x] Isolated Mongo transaction tests: backup round-trip, rollback, zero remaining business card data, stock once, accounts/profiles/seed preserved, fresh staff/customer issuance without source, legitimate new payment accepted.
- [x] Update docs/manual link, independent read-only review, regression, live read-only dry-run, final evidence. No real reset.

## Evidence, 2026-12-04

### Follow-up: offline service identity

Owner reported port3000 belongs to another service; VT website uses3002. Removed fixed-port occupancy and global index/nodemon regex guard. New focused helper reads PID/parent/repository identity/TCP ports and project demo hints; verifies HTTP identity on ambiguous configured endpoints. Other projects/Docker are not stopped or generically blocked. Fail-closed inspection errors and specific PID/port errors retained. No DB-target, confirmation, backup, writer, transaction or callback changes.

- RED: missing helper failures; additional RED cases for global nodemon relative child and isolated acceptance website.
- Final GREEN:20 offline unit/HTTP cases (included in112 unit/card/payment regressions), plus12 isolated reset/Mongo/API, 0 FAIL/SKIP. Logs `.superpowers/reset-offline-final-unit.log`, `.superpowers/g31/reset-offline-regression-run-VK0VOV/integration.log`.
- Independent review found one Important false negative through npm/npx launcher ancestry. Reproduced RED then fixed GREEN; also covered IDE bootstrap ancestry. Generic tool paths now stay unknown instead of exempting actual project children; positive foreign project identities still ignored. No other concrete Important/Critical findings.
- Live read-only OS check: port3000 belongs to com.docker.backend.exe, offline PASS with Docker still listening; `.superpowers/reset-offline-live.json`. No service/DB mutations or reset. Read-only demo dry-run still exit0/unblocked, same13 issuance +48 logs preview.
- Backup, confirmation, fixed DB identity, deletion plan, writePlan and transaction logic unchanged; only offline helper wiring/help wording and docs changed in reset entrypoint.

- Initial unit RED: 10 failures before V3 implementation. Old callback RED: 5 integration failures before replay hook. Files `.superpowers/reset-v3-red.log`, `.superpowers/g31/reset-v3-callback-red-run-lvWxCE/integration.log`.
- Independent read-only review found three Important issues; verified and fixed through RED/GREEN tests: overbroad owner-based order selection; invalid stock-restoration markers; numeric BSON promotion before backup. No other Critical/Important findings. Reviewer excluded real demo execution, provider/device/production runtime and unrelated dirty work.
- Final unit/card/payment regressions: 92 PASS, 0 FAIL/SKIP; `.superpowers/reset-v3-final-unit.log` (includes 17 V3/replay unit cases).
- Final isolated reset/Mongo/API: 12 PASS, 0 FAIL/SKIP; `.superpowers/g31/reset-v3-final-run-X9qnmw/integration.log`. Includes full rebuild from backup of collections/options/indexes and raw BSON types, rollback after deletes, source-free fresh staff/customer issuance, late callbacks and target-reuse barriers.
- Existing Sandbox gateway integration: 15 PASS, 0 FAIL/SKIP; `.superpowers/g31/reset-v3-gateway-regression-run-mCPXuL/integration.log`.
- Real local demo dry-run: exit 0, unblocked. Delete 13 issuance requests + 48 CardLogs; update 2 admin auth versions/cardRequired and 851 customer epochs/totalSpent. No active card/transaction/order selected; 1527 unrelated/baseline orders retained, no stock restoration needed for current data. `.superpowers/reset-v3-demo-dry-run.log`.
- No actual demo reset or demo backup executed. No .env/key changes, dependency changes, Agent restart, commit/push or deploy in V3 work.
