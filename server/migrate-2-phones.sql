-- Lets a person see and sign out their phones. Run once, just before the Worker that needs it goes live. The Worker before it still works afterwards.
ALTER TABLE devices ADD COLUMN seen INTEGER;
ALTER TABLE devices ADD COLUMN label TEXT;
ALTER TABLE subs ADD COLUMN device TEXT;
