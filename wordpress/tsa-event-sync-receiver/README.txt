TSA Event Sync Receiver v0.3.2 — safe legacy all-day event adoption

Install only after taking a WordPress backup. On upgrade the plugin
resets publishing to dry_run (接続テストのみ). Never immediately re-enable
all-event publishing without validating the site.

New in v0.3.2:
- Existing hand-entered The Events Calendar all-day events can be
  explicitly linked to the same app event by a WordPress administrator.
- Require EXACT public title, date and START. The legacy TEC post must
  have local timestamps 00:00:00 through 23:59:59, all_day=yes,
  UTC+9 or Asia/Tokyo timezone, consistent UTC companion metadata,
  and a wpos_event['open'] value ending in "start HH:MM" matching the app.
- Never change the linked event content, dates, timezone, taxonomy,
  flyer or published status on the initial link or first app confirmation.
- Such legacy posts remain READ-ONLY even after linking: subsequent
  app updates/unpublishing are rejected until a separately approved
  migration converts legacy date metadata into true timed events.
- WordPress manual changes after linking still block sync.

Retained:
- Normal timed events may be linked and updated in place.
- Same-day separate event per-ID admin approvals, expiry, collision guard.
- Signed connection, duplicate event mapping protection, canary gate,
  all-site publication safety gates.
- XO Slider/PICKUP is not managed by app.
