CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('surface', 'source', 'observer')),
  target TEXT NOT NULL CHECK (target IN ('web-surface', 'mac-notification')),
  scopes TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE pairings (
  code TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  label TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  approved_at TEXT
);
CREATE INDEX pairings_device_id ON pairings(device_id);

CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('unread', 'read', 'acknowledged', 'dismissed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  read_at TEXT,
  dismissed_at TEXT
);

CREATE TABLE deliveries (
  activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  surface_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('unknown', 'pending', 'delivered', 'acknowledged', 'failed')),
  updated_at TEXT NOT NULL,
  acknowledged_at TEXT,
  PRIMARY KEY (activity_id, surface_id)
);

CREATE TABLE events (
  event_id TEXT PRIMARY KEY,
  correlation_id TEXT NOT NULL,
  type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  envelope_json TEXT NOT NULL
);

CREATE TABLE test_inbox (
  id TEXT PRIMARY KEY,
  correlation_id TEXT NOT NULL,
  activity_id TEXT,
  device_id TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE context_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  context TEXT NOT NULL CHECK (context IN ('home', 'away', 'dnd')),
  updated_at TEXT NOT NULL
);
INSERT INTO context_state (singleton, context, updated_at)
VALUES (1, 'home', '2026-09-04T12:00:00.000Z');
