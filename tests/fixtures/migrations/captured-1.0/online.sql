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
INSERT INTO "activities" VALUES('b56d6699-3bd2-418c-820d-ae5b0e7c23e6','owner','f8bbf239-3c05-462f-acab-14f1309280dd','legacy-unread','旧未读正文','unread','2026-10-07T13:35:39.086Z','2026-10-07T13:35:39.086Z',NULL,NULL);
INSERT INTO "activities" VALUES('22527ae7-dedb-4146-a708-d0a51b85d870','owner','0352c532-c061-477b-abab-2583c7ade23e','legacy-read','旧已读正文','read','2026-10-07T13:35:39.091Z','2026-10-07T13:35:39.100Z','2026-10-07T13:35:39.100Z',NULL);
INSERT INTO "activities" VALUES('a13cbab7-3247-47a0-aaa6-bf7576197953','owner','c049345e-3d65-4c51-aa48-2b53ec9f9f22','legacy-dismissed','旧关闭正文','dismissed','2026-10-07T13:35:39.095Z','2026-10-07T13:35:39.103Z',NULL,'2026-10-07T13:35:39.103Z');
CREATE TABLE context_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        context TEXT NOT NULL CHECK (context IN ('home', 'away', 'dnd')),
        updated_at TEXT NOT NULL
      );
INSERT INTO "context_state" VALUES(1,'home','2026-10-07T13:35:39.055Z');
CREATE TABLE deliveries (
        activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        surface_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('unknown', 'pending', 'delivered', 'acknowledged', 'failed')),
        updated_at TEXT NOT NULL,
        acknowledged_at TEXT,
        PRIMARY KEY (activity_id, surface_id)
      );
INSERT INTO "deliveries" VALUES('b56d6699-3bd2-418c-820d-ae5b0e7c23e6','legacy-web-original','delivered','2026-10-07T13:35:39.088Z',NULL);
INSERT INTO "deliveries" VALUES('b56d6699-3bd2-418c-820d-ae5b0e7c23e6','legacy-web-peer','delivered','2026-10-07T13:35:39.089Z',NULL);
INSERT INTO "deliveries" VALUES('22527ae7-dedb-4146-a708-d0a51b85d870','legacy-web-original','delivered','2026-10-07T13:35:39.092Z',NULL);
INSERT INTO "deliveries" VALUES('22527ae7-dedb-4146-a708-d0a51b85d870','legacy-web-peer','delivered','2026-10-07T13:35:39.092Z',NULL);
INSERT INTO "deliveries" VALUES('a13cbab7-3247-47a0-aaa6-bf7576197953','legacy-web-original','delivered','2026-10-07T13:35:39.096Z',NULL);
INSERT INTO "deliveries" VALUES('a13cbab7-3247-47a0-aaa6-bf7576197953','legacy-web-peer','delivered','2026-10-07T13:35:39.097Z',NULL);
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
INSERT INTO "devices" VALUES('legacy-web-original','legacy-web-original','surface','web-surface','["activity:view","activity:read","reply:create"]','241192b7fae3de6541145af08fa213e4a5a62bb70ef93e425bd2c8dd1a112434','2026-10-07T13:35:39.073Z',NULL);
INSERT INTO "devices" VALUES('legacy-web-peer','legacy-web-peer','surface','web-surface','["activity:view","activity:read","reply:create"]','71c8455336cf4fb5b5115d277089ef62d1a89f8fd557e1d6c00726c1224784c2','2026-10-07T13:35:39.082Z',NULL);
CREATE TABLE events (
        event_id TEXT PRIMARY KEY,
        correlation_id TEXT NOT NULL,
        type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        envelope_json TEXT NOT NULL
      );
INSERT INTO "events" VALUES('ab706205-0b6c-4aa2-9fdd-2f943ca6ea97','3ef26442-b4e9-4d43-8190-a8b07dcb1c9a','pairing.requested','2026-10-07T13:35:39.064Z','{"schema_version":"1.0.0","event_id":"ab706205-0b6c-4aa2-9fdd-2f943ca6ea97","correlation_id":"3ef26442-b4e9-4d43-8190-a8b07dcb1c9a","type":"pairing.requested","occurred_at":"2026-10-07T13:35:39.064Z","source":{"id":"legacy-web-original","kind":"surface"},"subject":{"kind":"device","id":"legacy-web-original"},"security":{"source_trust":"untrusted","action_risk":"L0","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"device_id":"legacy-web-original","label":"legacy-web-original","expires_at":"2026-10-07T13:36:39.064Z"}}}');
INSERT INTO "events" VALUES('2a7250dc-e4db-44cb-802c-774daa78937a','b71c413a-4fca-4783-9bc9-f4ffbc188a6b','pairing.approved','2026-10-07T13:35:39.073Z','{"schema_version":"1.0.0","event_id":"2a7250dc-e4db-44cb-802c-774daa78937a","correlation_id":"b71c413a-4fca-4783-9bc9-f4ffbc188a6b","type":"pairing.approved","occurred_at":"2026-10-07T13:35:39.073Z","source":{"id":"owner","kind":"owner"},"subject":{"kind":"device","id":"legacy-web-original"},"security":{"source_trust":"owner","action_risk":"L2","side_effect_allowed":true},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"device_id":"legacy-web-original","role":"surface","target":"web-surface","scopes":["activity:view","activity:read","reply:create"],"approved_by":"owner"}}}');
INSERT INTO "events" VALUES('408590de-0106-4b08-bffb-15c585e2c7ce','ad120d70-1468-46fa-a27a-944371170707','pairing.requested','2026-10-07T13:35:39.079Z','{"schema_version":"1.0.0","event_id":"408590de-0106-4b08-bffb-15c585e2c7ce","correlation_id":"ad120d70-1468-46fa-a27a-944371170707","type":"pairing.requested","occurred_at":"2026-10-07T13:35:39.079Z","source":{"id":"legacy-web-peer","kind":"surface"},"subject":{"kind":"device","id":"legacy-web-peer"},"security":{"source_trust":"untrusted","action_risk":"L0","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"device_id":"legacy-web-peer","label":"legacy-web-peer","expires_at":"2026-10-07T13:36:39.079Z"}}}');
INSERT INTO "events" VALUES('307be55d-e443-4106-a544-8f9cd8d9d835','5b443d7f-cd1d-4adc-b8a7-ede104d20a33','pairing.approved','2026-10-07T13:35:39.082Z','{"schema_version":"1.0.0","event_id":"307be55d-e443-4106-a544-8f9cd8d9d835","correlation_id":"5b443d7f-cd1d-4adc-b8a7-ede104d20a33","type":"pairing.approved","occurred_at":"2026-10-07T13:35:39.082Z","source":{"id":"owner","kind":"owner"},"subject":{"kind":"device","id":"legacy-web-peer"},"security":{"source_trust":"owner","action_risk":"L2","side_effect_allowed":true},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"device_id":"legacy-web-peer","role":"surface","target":"web-surface","scopes":["activity:view","activity:read","reply:create"],"approved_by":"owner"}}}');
INSERT INTO "events" VALUES('a53f1b4c-bf08-4e42-9b0a-ea469f3f1a6b','f8bbf239-3c05-462f-acab-14f1309280dd','activity.created','2026-10-07T13:35:39.086Z','{"schema_version":"1.0.0","event_id":"a53f1b4c-bf08-4e42-9b0a-ea469f3f1a6b","correlation_id":"f8bbf239-3c05-462f-acab-14f1309280dd","type":"activity.created","occurred_at":"2026-10-07T13:35:39.086Z","source":{"id":"webhook","kind":"source"},"subject":{"kind":"activity","id":"b56d6699-3bd2-418c-820d-ae5b0e7c23e6"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"schema_version":"1.0.0","id":"b56d6699-3bd2-418c-820d-ae5b0e7c23e6","owner":"owner","correlation_id":"f8bbf239-3c05-462f-acab-14f1309280dd","title":"legacy-unread","body":"旧未读正文","status":"unread","created_at":"2026-10-07T13:35:39.086Z","updated_at":"2026-10-07T13:35:39.086Z","read_at":null,"dismissed_at":null,"deliveries":[]}}}');
INSERT INTO "events" VALUES('fb23b0b4-5273-4ea9-afd7-f6c8ad6ce44d','f8bbf239-3c05-462f-acab-14f1309280dd','routing.decided','2026-10-07T13:35:39.087Z','{"schema_version":"1.0.0","event_id":"fb23b0b4-5273-4ea9-afd7-f6c8ad6ce44d","correlation_id":"f8bbf239-3c05-462f-acab-14f1309280dd","type":"routing.decided","occurred_at":"2026-10-07T13:35:39.087Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"b56d6699-3bd2-418c-820d-ae5b0e7c23e6"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"b56d6699-3bd2-418c-820d-ae5b0e7c23e6","targets":["web-surface","mac-notification"],"reasons":["约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送","约束：web-surface、mac-notification 通过 devices.yaml allowlist、可靠度与输出能力检查","偏好：屏前优先 Web 大屏，并以 Mac 通知作为同场补充"]}}}');
INSERT INTO "events" VALUES('dd70ab1a-6e99-41b8-a961-3548596848cb','f8bbf239-3c05-462f-acab-14f1309280dd','activity.delivered','2026-10-07T13:35:39.088Z','{"schema_version":"1.0.0","event_id":"dd70ab1a-6e99-41b8-a961-3548596848cb","correlation_id":"f8bbf239-3c05-462f-acab-14f1309280dd","type":"activity.delivered","occurred_at":"2026-10-07T13:35:39.088Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"b56d6699-3bd2-418c-820d-ae5b0e7c23e6"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"b56d6699-3bd2-418c-820d-ae5b0e7c23e6","surface_id":"legacy-web-original","status":"delivered"}}}');
INSERT INTO "events" VALUES('ad558342-9fef-4bc2-b4a7-ef1f6d7a7f49','f8bbf239-3c05-462f-acab-14f1309280dd','activity.delivered','2026-10-07T13:35:39.089Z','{"schema_version":"1.0.0","event_id":"ad558342-9fef-4bc2-b4a7-ef1f6d7a7f49","correlation_id":"f8bbf239-3c05-462f-acab-14f1309280dd","type":"activity.delivered","occurred_at":"2026-10-07T13:35:39.089Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"b56d6699-3bd2-418c-820d-ae5b0e7c23e6"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"b56d6699-3bd2-418c-820d-ae5b0e7c23e6","surface_id":"legacy-web-peer","status":"delivered"}}}');
INSERT INTO "events" VALUES('ccbee351-ec9a-4bb6-8e1d-17df9bb9ceab','0352c532-c061-477b-abab-2583c7ade23e','activity.created','2026-10-07T13:35:39.091Z','{"schema_version":"1.0.0","event_id":"ccbee351-ec9a-4bb6-8e1d-17df9bb9ceab","correlation_id":"0352c532-c061-477b-abab-2583c7ade23e","type":"activity.created","occurred_at":"2026-10-07T13:35:39.091Z","source":{"id":"webhook","kind":"source"},"subject":{"kind":"activity","id":"22527ae7-dedb-4146-a708-d0a51b85d870"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"schema_version":"1.0.0","id":"22527ae7-dedb-4146-a708-d0a51b85d870","owner":"owner","correlation_id":"0352c532-c061-477b-abab-2583c7ade23e","title":"legacy-read","body":"旧已读正文","status":"unread","created_at":"2026-10-07T13:35:39.091Z","updated_at":"2026-10-07T13:35:39.091Z","read_at":null,"dismissed_at":null,"deliveries":[]}}}');
INSERT INTO "events" VALUES('c5c63d1b-342e-4d68-9e50-668e2a1ce2b6','0352c532-c061-477b-abab-2583c7ade23e','routing.decided','2026-10-07T13:35:39.091Z','{"schema_version":"1.0.0","event_id":"c5c63d1b-342e-4d68-9e50-668e2a1ce2b6","correlation_id":"0352c532-c061-477b-abab-2583c7ade23e","type":"routing.decided","occurred_at":"2026-10-07T13:35:39.091Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"22527ae7-dedb-4146-a708-d0a51b85d870"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"22527ae7-dedb-4146-a708-d0a51b85d870","targets":["web-surface","mac-notification"],"reasons":["约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送","约束：web-surface、mac-notification 通过 devices.yaml allowlist、可靠度与输出能力检查","偏好：屏前优先 Web 大屏，并以 Mac 通知作为同场补充"]}}}');
INSERT INTO "events" VALUES('9b76540c-c1da-47d3-a5a4-e4314fb76812','0352c532-c061-477b-abab-2583c7ade23e','activity.delivered','2026-10-07T13:35:39.092Z','{"schema_version":"1.0.0","event_id":"9b76540c-c1da-47d3-a5a4-e4314fb76812","correlation_id":"0352c532-c061-477b-abab-2583c7ade23e","type":"activity.delivered","occurred_at":"2026-10-07T13:35:39.092Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"22527ae7-dedb-4146-a708-d0a51b85d870"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"22527ae7-dedb-4146-a708-d0a51b85d870","surface_id":"legacy-web-original","status":"delivered"}}}');
INSERT INTO "events" VALUES('7fff0103-839a-431e-a65a-167f3aaed63d','0352c532-c061-477b-abab-2583c7ade23e','activity.delivered','2026-10-07T13:35:39.092Z','{"schema_version":"1.0.0","event_id":"7fff0103-839a-431e-a65a-167f3aaed63d","correlation_id":"0352c532-c061-477b-abab-2583c7ade23e","type":"activity.delivered","occurred_at":"2026-10-07T13:35:39.092Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"22527ae7-dedb-4146-a708-d0a51b85d870"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"22527ae7-dedb-4146-a708-d0a51b85d870","surface_id":"legacy-web-peer","status":"delivered"}}}');
INSERT INTO "events" VALUES('5bf9a9e9-c86b-46b6-b603-4ad98e81881b','c049345e-3d65-4c51-aa48-2b53ec9f9f22','activity.created','2026-10-07T13:35:39.095Z','{"schema_version":"1.0.0","event_id":"5bf9a9e9-c86b-46b6-b603-4ad98e81881b","correlation_id":"c049345e-3d65-4c51-aa48-2b53ec9f9f22","type":"activity.created","occurred_at":"2026-10-07T13:35:39.095Z","source":{"id":"webhook","kind":"source"},"subject":{"kind":"activity","id":"a13cbab7-3247-47a0-aaa6-bf7576197953"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"schema_version":"1.0.0","id":"a13cbab7-3247-47a0-aaa6-bf7576197953","owner":"owner","correlation_id":"c049345e-3d65-4c51-aa48-2b53ec9f9f22","title":"legacy-dismissed","body":"旧关闭正文","status":"unread","created_at":"2026-10-07T13:35:39.095Z","updated_at":"2026-10-07T13:35:39.095Z","read_at":null,"dismissed_at":null,"deliveries":[]}}}');
INSERT INTO "events" VALUES('1dcc2a32-3b0d-4b3f-a953-afec2691f540','c049345e-3d65-4c51-aa48-2b53ec9f9f22','routing.decided','2026-10-07T13:35:39.096Z','{"schema_version":"1.0.0","event_id":"1dcc2a32-3b0d-4b3f-a953-afec2691f540","correlation_id":"c049345e-3d65-4c51-aa48-2b53ec9f9f22","type":"routing.decided","occurred_at":"2026-10-07T13:35:39.096Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"a13cbab7-3247-47a0-aaa6-bf7576197953"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"a13cbab7-3247-47a0-aaa6-bf7576197953","targets":["web-surface","mac-notification"],"reasons":["约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送","约束：web-surface、mac-notification 通过 devices.yaml allowlist、可靠度与输出能力检查","偏好：屏前优先 Web 大屏，并以 Mac 通知作为同场补充"]}}}');
INSERT INTO "events" VALUES('56a505fb-393b-4756-bdb5-140abf99d20a','c049345e-3d65-4c51-aa48-2b53ec9f9f22','activity.delivered','2026-10-07T13:35:39.096Z','{"schema_version":"1.0.0","event_id":"56a505fb-393b-4756-bdb5-140abf99d20a","correlation_id":"c049345e-3d65-4c51-aa48-2b53ec9f9f22","type":"activity.delivered","occurred_at":"2026-10-07T13:35:39.096Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"a13cbab7-3247-47a0-aaa6-bf7576197953"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"a13cbab7-3247-47a0-aaa6-bf7576197953","surface_id":"legacy-web-original","status":"delivered"}}}');
INSERT INTO "events" VALUES('0de01cd6-e46a-4093-8228-d3bc04cbb683','c049345e-3d65-4c51-aa48-2b53ec9f9f22','activity.delivered','2026-10-07T13:35:39.097Z','{"schema_version":"1.0.0","event_id":"0de01cd6-e46a-4093-8228-d3bc04cbb683","correlation_id":"c049345e-3d65-4c51-aa48-2b53ec9f9f22","type":"activity.delivered","occurred_at":"2026-10-07T13:35:39.097Z","source":{"id":"gateway","kind":"gateway"},"subject":{"kind":"activity","id":"a13cbab7-3247-47a0-aaa6-bf7576197953"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"a13cbab7-3247-47a0-aaa6-bf7576197953","surface_id":"legacy-web-peer","status":"delivered"}}}');
INSERT INTO "events" VALUES('f34926cb-d2f5-4b83-8f55-beb2478c7380','0352c532-c061-477b-abab-2583c7ade23e','activity.read','2026-10-07T13:35:39.100Z','{"schema_version":"1.0.0","event_id":"f34926cb-d2f5-4b83-8f55-beb2478c7380","correlation_id":"0352c532-c061-477b-abab-2583c7ade23e","type":"activity.read","occurred_at":"2026-10-07T13:35:39.100Z","source":{"id":"legacy-web-original","kind":"surface"},"subject":{"kind":"activity","id":"22527ae7-dedb-4146-a708-d0a51b85d870"},"security":{"source_trust":"untrusted","action_risk":"L0","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"22527ae7-dedb-4146-a708-d0a51b85d870","status":"read"}}}');
INSERT INTO "events" VALUES('5c001b37-5c3b-48f1-9ca6-35ce350998f6','c049345e-3d65-4c51-aa48-2b53ec9f9f22','activity.dismissed','2026-10-07T13:35:39.103Z','{"schema_version":"1.0.0","event_id":"5c001b37-5c3b-48f1-9ca6-35ce350998f6","correlation_id":"c049345e-3d65-4c51-aa48-2b53ec9f9f22","type":"activity.dismissed","occurred_at":"2026-10-07T13:35:39.103Z","source":{"id":"legacy-web-original","kind":"surface"},"subject":{"kind":"activity","id":"a13cbab7-3247-47a0-aaa6-bf7576197953"},"security":{"source_trust":"untrusted","action_risk":"L0","side_effect_allowed":false},"payload":{"payload_version":"1.0.0","kind":"inline","content_type":"application/json","data":{"activity_id":"a13cbab7-3247-47a0-aaa6-bf7576197953","status":"dismissed"}}}');
CREATE TABLE pairings (
        code TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        label TEXT NOT NULL,
        requested_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        approved_at TEXT
      );
INSERT INTO "pairings" VALUES('565478','legacy-web-original','legacy-web-original','2026-10-07T13:35:39.064Z','2026-10-07T13:36:39.064Z','2026-10-07T13:35:39.073Z');
INSERT INTO "pairings" VALUES('996145','legacy-web-peer','legacy-web-peer','2026-10-07T13:35:39.079Z','2026-10-07T13:36:39.079Z','2026-10-07T13:35:39.082Z');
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
