TSA Event Sync Receiver v0.3.0 — guarded legacy event linking candidate

REVIEW BEFORE INSTALLING ON PRODUCTION.
A plugin update automatically switches the WordPress write mode to
接続テストのみ (dry_run). A manager must re-enable publication after validation.

New in v0.3.0:
- WordPress administrators can explicitly link an already published TEC event
  to one Live House Manager event ID using Tools > TSA Event Sync.
- The event title, local event date, START time, stored TEC UTC metadata and
  Asia/Tokyo timezone must agree. An ID already mapped cannot be claimed.
- Mapping does not modify any event content, flyer, status, date, or category.
- The first signed app upsert after mapping only confirms matching source data,
  without editing the WordPress post. Later updates use the exact same post ID.
- Manual edits are still detected and block automatic overwrites.
- WordPress admin capability, a CSRF nonce, and explicit confirmation required.

IMPORTANT: A different event on the same date is NOT eligible for linking.
Unmapped events sharing a date with manually managed posts still return
tsa_sync_manual_day_collision until a separate exception workflow is approved.

Other safety rules retained:
- Only explicitly published app events are written.
- Existing manual posts are never claimed automatically.
- XO Slider/PICKUP stays manually managed.
- New and updated TEC events must pass datetime, snapshot, flyer and
  publish-state integrity checks.
- Vercel Production requires its own explicit write switch.
- Automatic writes must remain OFF until test and backup review.

Tests: GitHub Actions WordPress sync tests include PHP syntax validation and
isolated mock scenarios for safe mapping and source confirmation.
