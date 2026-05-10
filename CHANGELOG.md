# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-05-10

Initial release.

- `PUT /api/v2/paymentrequests/{instructionUUID}` — create payment
- `GET /api/v1/paymentrequests/{id}` — retrieve payment
- `PATCH /api/v1/paymentrequests/{id}` — merchant cancel
- Five scenarios (`paid`, `declined`, `cancelled`, `error`, `timeout`) selectable
  via MSS-style `payerAlias` suffix, `x-mock-scenario` header, or server default
- Programmatic API (`createMockServer`) with `flush()` and `onCallback` hook for
  tests
- CLI binary (`swish-mock`) with env-var configuration
- Tested against the published `swish-merchant` client
