BEGIN TRANSACTION;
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
INSERT INTO "activities" VALUES('51607c3c-accf-4f2a-85ba-1703ec1d5af7','owner','7e137840-bc31-4f23-bce1-57be38b70e0c','offline-legacy','无投递旧正文','unread','2026-10-07T13:35:39.437Z','2026-10-07T13:35:39.437Z',NULL,NULL);
CREATE TABLE context_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        context TEXT NOT NULL CHECK (context IN ('home', 'away', 'dnd')),
        updated_at TEXT NOT NULL
      );
INSERT INTO "context_state" VALUES(1,'home','2026-10-07T13:35:39.415Z');
CREATE TABLE deliveries (
        activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        surface_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('unknown', 'pending', 'delivered', 'acknowledged', 'failed')),
        updated_at TEXT NOT NULL,
        acknowledged_at TEXT,
        PRIMARY KEY (activity_id, surface_id)
      );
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
INSERT INTO "devices" VALUES('legacy-offline-web','legacy-offline-web','surface','web-surface','["activity:view","activity:read","reply:create"]','975982eb5a679537b406cb01bf538e6fbe2d4cccf27ad375a3d90b37831ba8be','2026-10-07T13:35:39.442Z',NULL);
CREATE TABLE events (
        event_id TEXT PRIMARY KEY,
        correlation_id TEXT NOT NULL,
        type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        envelope_json TEXT NOT NULL
      );
INSERT INTO "events" VALUES('313c35c9-17f7-4420-874d-38e085a61202','a178dc25-9f9f-4076-803c-b811a2673ed1','pairing.requested','2026-10-07T13:35:39.423Z','{"schema_version":"1.0.0","event_id":"313c35c9-17f7-4420-874d-38e085a61202","correlation_id":"a178dc25-9f9f-4076-803c-b811a2673ed1","type":"pairing.requested","occurred_at":"2026-10-07T13:35:39.423Z","source":{"id":"legacy-offline-web","kind":"surface"},"subject":{"kind":"device","id":"legacy-offline-web"},"security":{"source_trust":"untrusted","action_risk":"L0","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"device_id":"legacy-offline-web","label":"legacy-offline-web","expires_at":"2026-10-07T13:36:39.423Z"}}}');
INSERT INTO "events" VALUES('7b2c73ff-bbd0-4919-a192-f99ce6667856','cdb1e95b-73db-4125-9ce9-86223a0c1ab9','pairing.approved','2026-10-07T13:35:39.432Z','{"schema_version":"1.0.0","event_id":"7b2c73ff-bbd0-4919-a192-f99ce6667856","correlation_id":"cdb1e95b-73db-4125-9ce9-86223a0c1ab9","type":"pairing.approved","occurred_at":"2026-10-07T13:35:39.432Z","source":{"id":"owner","kind":"owner"},"subject":{"kind":"device","id":"legacy-offline-web"},"security":{"source_trust":"owner","action_risk":"L2","side_effect_allowed":true},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"device_id":"legacy-offline-web","role":"surface","target":"web-surface","scopes":["activity:view","activity:read","reply:create"],"approved_by":"owner"}}}');
INSERT INTO "events" VALUES('49078f69-dea9-4725-9149-a270a2f6aeed','7e137840-bc31-4f23-bce1-57be38b70e0c','activity.created','2026-10-07T13:35:39.437Z','{"schema_version":"1.0.0","event_id":"49078f69-dea9-4725-9149-a270a2f6aeed","correlation_id":"7e137840-bc31-4f23-bce1-57be38b70e0c","type":"activity.created","occurred_at":"2026-10-07T13:35:39.437Z","source":{"id":"webhook","kind":"source"},"subject":{"kind":"activity","id":"51607c3c-accf-4f2a-85ba-1703ec1d5af7"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"schema_version":"1.0.0","id":"51607c3c-accf-4f2a-85ba-1703ec1d5af7","owner":"owner","correlation_id":"7e137840-bc31-4f23-bce1-57be38b70e0c","title":"offline-legacy","body":"无投递旧正文","status":"unread","created_at":"2026-10-07T13:35:39.437Z","updated_at":"2026-10-07T13:35:39.437Z","read_at":null,"dismissed_at":null,"deliveries":[]}}}');
INSERT INTO "events" VALUES('28d31e6d-efc9-4a08-ac76-5f6bc213a5df','7e137840-bc31-4f23-bce1-57be38b70e0c','routing.decided','2026-10-07T13:35:39.438Z','{"schema_version":"1.0.0","event_id":"28d31e6d-efc9-4a08-ac76-5f6bc213a5df","correlation_id":"7e137840-bc31-4f23-bce1-57be38b70e0c","type":"routing.decided","occurred_at":"2026-10-07T13:35:39.438Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"51607c3c-accf-4f2a-85ba-1703ec1d5af7"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"51607c3c-accf-4f2a-85ba-1703ec1d5af7","targets":["web-surface","mac-notification"],"reasons":["约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送","约束：web-surface、mac-notification 通过 devices.yaml allowlist、可靠度与输出能力检查","偏好：屏前优先 Web 大屏，并以 Mac 通知作为同场补充"]}}}');
INSERT INTO "events" VALUES('4922a126-550c-4d18-bb94-52c1f2f005b4','d0daa6be-eb62-4216-a2c8-1df1efa3f144','device.token_rotated','2026-10-07T13:35:39.442Z','{"schema_version":"1.0.0","event_id":"4922a126-550c-4d18-bb94-52c1f2f005b4","correlation_id":"d0daa6be-eb62-4216-a2c8-1df1efa3f144","type":"device.token_rotated","occurred_at":"2026-10-07T13:35:39.442Z","source":{"id":"owner","kind":"owner"},"subject":{"kind":"device","id":"legacy-offline-web"},"security":{"source_trust":"owner","action_risk":"L2","side_effect_allowed":true},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"device_id":"legacy-offline-web","action":"rotate","owner":"owner","rotated_at":"2026-10-07T13:35:39.442Z"}}}');
CREATE TABLE pairings (
        code TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        label TEXT NOT NULL,
        requested_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        approved_at TEXT
      );
INSERT INTO "pairings" VALUES('392301','legacy-offline-web','legacy-offline-web','2026-10-07T13:35:39.423Z','2026-10-07T13:36:39.423Z','2026-10-07T13:35:39.432Z');
CREATE TABLE test_inbox (
        id TEXT PRIMARY KEY,
        correlation_id TEXT NOT NULL,
        activity_id TEXT,
        device_id TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
CREATE INDEX pairings_device_id ON pairings(device_id);
CREATE INDEX activities_status_updated ON activities(status, updated_at);
CREATE INDEX activities_correlation ON activities(correlation_id);
CREATE INDEX events_correlation ON events(correlation_id, occurred_at);
COMMIT;
PRAGMA user_version = 0;
PRAGMA application_id = 0;
