INSERT INTO activities (
  id, owner, correlation_id, title, body, status, created_at, updated_at, read_at, dismissed_at
) VALUES (
  '00000000-0000-4000-8000-000000000003',
  'owner',
  '00000000-0000-4000-8000-000000000012',
  'count-gt-1-same',
  'two created same source',
  'unread',
  '2026-09-04T12:00:00.000Z',
  '2026-09-04T12:00:00.000Z',
  NULL,
  NULL
);

INSERT INTO events (event_id, correlation_id, type, occurred_at, envelope_json) VALUES (
  '00000000-0000-4000-8000-000000000031',
  '00000000-0000-4000-8000-000000000012',
  'activity.created',
  '2026-09-04T12:00:00.000Z',
  '{"schema_version":"1.0.0","event_id":"00000000-0000-4000-8000-000000000031","correlation_id":"00000000-0000-4000-8000-000000000012","type":"activity.created","occurred_at":"2026-09-04T12:00:00.000Z","source":{"id":"webhook","kind":"source"},"subject":{"kind":"activity","id":"00000000-0000-4000-8000-000000000003"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"kind":"inline","payload_version":"1.0.0","content_type":"application/json","data":{"id":"00000000-0000-4000-8000-000000000003"}}}'
);

INSERT INTO events (event_id, correlation_id, type, occurred_at, envelope_json) VALUES (
  '00000000-0000-4000-8000-000000000032',
  '00000000-0000-4000-8000-000000000012',
  'activity.created',
  '2026-09-04T12:00:01.000Z',
  '{"schema_version":"1.0.0","event_id":"00000000-0000-4000-8000-000000000032","correlation_id":"00000000-0000-4000-8000-000000000012","type":"activity.created","occurred_at":"2026-09-04T12:00:01.000Z","source":{"id":"webhook","kind":"source"},"subject":{"kind":"activity","id":"00000000-0000-4000-8000-000000000003"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"kind":"inline","payload_version":"1.0.0","content_type":"application/json","data":{"id":"00000000-0000-4000-8000-000000000003"}}}'
);
