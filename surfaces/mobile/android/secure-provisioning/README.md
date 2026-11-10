# Secure ESP provisioning transport

This module contains a reduced source copy of Espressif's Apache-2.0 Android
provisioning library, tag `lib-2.4.4`, commit
`b83b78543fcd7ae24c9acbefdc17cad3ed4a3607`. Camera and scanner integrations
are omitted; Anyvia supplies its own scanner. See `LICENSE` and the copyright
headers in the retained files.

Anyvia requires BLE with Security 2, patch version 1. It rejects missing or
weaker protocol versions, does not log credentials, fails closed on invalid
SRP server proofs and GCM errors, and permits only one encrypted request in
flight. These restrictions are intentional changes to the upstream library.
This transport is an implementation component, not proof of real-device or
security acceptance.
