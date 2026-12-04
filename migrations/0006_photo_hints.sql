-- A picture chosen in Todoist: a `photo: https://…` line in the task's description.
-- `photo_hint` is that link as last synced; `photo_hint_applied` the link whose picture is
-- now stored, so each new link is downloaded once and replaces whatever photo was there.
ALTER TABLE items ADD COLUMN photo_hint TEXT;
ALTER TABLE items ADD COLUMN photo_hint_applied TEXT;
