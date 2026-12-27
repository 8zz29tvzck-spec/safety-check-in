-- Moves the first version of the test (one person) to separate accounts. Run once, just before the new Worker goes live.
CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, pin TEXT NOT NULL, state TEXT NOT NULL, details TEXT, version INTEGER NOT NULL DEFAULT 1, writer TEXT NOT NULL DEFAULT '', next_at INTEGER, seen INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS people_due ON people (next_at);
CREATE TABLE IF NOT EXISTS invites (id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER NOT NULL, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'sent', created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS people_due ON people (next_at);
ALTER TABLE outbox ADD COLUMN owner INTEGER NOT NULL DEFAULT 1;
ALTER TABLE outbox ADD COLUMN person INTEGER NOT NULL DEFAULT 1;
ALTER TABLE subs ADD COLUMN person INTEGER NOT NULL DEFAULT 1;
ALTER TABLE devices ADD COLUMN person INTEGER NOT NULL DEFAULT 1;
ALTER TABLE events ADD COLUMN person INTEGER NOT NULL DEFAULT 1;
INSERT INTO people (id, name, code, pin, state, details, version, next_at, seen, created) SELECT 1, json_extract(s.data, '$.name'), (SELECT v FROM meta WHERE k = 'code'), (SELECT v FROM meta WHERE k = 'pin'), s.data, (SELECT v FROM meta WHERE k = 'details'), s.version, s.next_at, COALESCE((SELECT CAST(v AS INTEGER) FROM meta WHERE k = 'seen'), 0), (SELECT MIN(created) FROM devices) FROM state s WHERE s.id = 1;
