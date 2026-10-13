INSERT INTO activities (
  id, owner, correlation_id, title, body, status, created_at, updated_at, read_at, dismissed_at
) VALUES (
  '00000000-0000-4000-8000-000000000001',
  'owner',
  '00000000-0000-4000-8000-000000000010',
  'count-eq-1',
  'one created event',
  'unread',
  '2026-09-04T12:00:00.000Z',
  '2026-09-04T12:00:00.000Z',
  NULL,
  NULL
);

INSERT INTO events (event_id, correlation_id, type, occurred_at, envelope_json) VALUES (
  '00000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000010',
  'activity.created',
  '2026-09-04T12:00:00.000Z',
  '{"schema_version":"1.0.0","event_id":"00000000-0000-4000-8000-000000000021","correlation_id":"00000000-0000-4000-8000-000000000010","type":"activity.created","occurred_at":"2026-09-04T12:00:00.000Z","source":{"id":"webhook","kind":"source"},"subject":{"kind":"activity","id":"00000000-0000-4000-8000-000000000001"},"security":{"source_trust":"owner","action_risk":"L1","side_effect_allowed":false},"payload":{"kind":"inline","payload_version":"1.0.0","content_type":"application/json","data":{"id":"00000000-0000-4000-8000-000000000001"}}}'
);
