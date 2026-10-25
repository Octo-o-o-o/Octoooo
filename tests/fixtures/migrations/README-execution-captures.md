# Original Execution schema fixtures

`execution-schema1-main-a65fa427` captures the schema, database adapter, reference reader and archive producer from committed main `a65fa427a30db2ee1cbe73aeccf8351178062de1`. The original TypeScript bytes are retained under `captured-source`; the manifest binds those bytes and their ESM transpilation with source comments retained. Tests create a synthetic database with that original schema and use the original exporter. They do not relabel a current database as an old producer.

`execution-schema4-retained` and `execution-schema5-retained` contain the original retained JavaScript modules and original manifests from the earlier local adapter builds. Their original manifest and module hashes are unchanged. They are captured adapter fixtures, not complete historical releases; the manifest records the original provenance limits and external dependencies. No SQLite files, keys, installed dependencies or native binaries are included.

These immutable inputs live in source control so a normal clone can run the migration tests. Test execution reads and verifies them; it never recreates a missing old version from the current implementation. The original ignored evidence copies remain retained separately.
