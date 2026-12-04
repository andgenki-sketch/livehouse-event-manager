TSA Event Sync Receiver v0.3.1 — one-event same-day approval

Install only after the site backup is verified. Updating this plugin
sets WordPress event update mode back to dry_run (接続テストのみ). Do NOT turn
all event publishing back on until the new workflow has been tested.

New in v0.3.1:
- Owners of the Live House Manager can open the same-day exception form.
- WordPress administrators explicitly approve ONE new, DIFFERENT event for
  a day on which a manually published event already exists.
- Approval requires app UUID, event title, date, START, administrator nonce,
  and explicit confirmation. Approval expires in 24h and is used only once.
- It cannot override an existing event with the same title or START time.
- Existing WordPress events are NEVER overwritten, remapped or deleted.
- App's normal signed REST authentication and production publishing permission
  requirements still apply. Permission applies only to exact UUID/title/date/START.
- If the event has already been mapped, it uses the established mapping flow
  instead. The old duplicate protection stays enabled.
- A successful import consumes the exception; failed imports do not.

Retained in v0.3.1:
- Existing manual event linking with title/date/START matching and first
  read-only source confirmation.
- No changes to the XO Slider.
- Event update snapshot and integrity checks.
- Refusal of unsafe or ambiguous duplicate matches.

Run GitHub WordPress sync tests and test one event before restoring global
WordPress publication permissions.
