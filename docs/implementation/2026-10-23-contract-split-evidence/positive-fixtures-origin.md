# Synthetic parity fixtures

`tests/fixtures/owner/valid-responses.json` contains one synthetic accepted value for each of the 119 Owner contracts. Values were constructed from the current canonical schema (required fields, constants, enums, minimum sizes and formats), then independently accepted by the existing full-schema Ajv validator before being saved. No real identity, credential, user document or provider response was sampled.

These are parity vectors, not business scenario acceptance. Tests also mutate nested fields and use existing real Gateway/UI tests to cover response semantics. Generation is intentionally not part of the test: schema drift must fail the persisted positive fixture instead of silently regenerating an easier input.
