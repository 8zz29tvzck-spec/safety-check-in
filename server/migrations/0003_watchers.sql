-- Who watches whom: one row for each contact who has their own account. The contacts in people.state are the truth, and this is a copy that can be searched.
-- The Worker before this change keeps working after it, and doesn't use it. The Worker after it puts these rows right every minute.
CREATE TABLE watchers (owner INTEGER NOT NULL, watcher INTEGER NOT NULL, PRIMARY KEY (owner, watcher)) WITHOUT ROWID;
CREATE INDEX watchers_watcher ON watchers (watcher);
INSERT OR IGNORE INTO watchers (owner, watcher)
  SELECT p.id, json_extract(c.value, '$.user') FROM people p, json_each(CASE WHEN json_valid(state) THEN state ELSE '{}' END, '$.contacts') c
  WHERE json_extract(c.value, '$.user') > 0;
