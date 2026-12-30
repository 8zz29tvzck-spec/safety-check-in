-- failed: when this person's checks began to fail. The indexes keep reads small as history grows.
-- The Worker before this change keeps working after it.
ALTER TABLE people ADD COLUMN failed INTEGER;
CREATE INDEX outbox_owner ON outbox (owner, created);
CREATE INDEX outbox_person ON outbox (person, created);
CREATE INDEX outbox_run ON outbox (owner, run);
CREATE INDEX events_person ON events (person);
