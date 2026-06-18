# SpoolSync Mobile — Architecture & Team Conventions

This is the Expo (React Native) iOS client for SpoolSync. This document is the
contract for everyone working in `mobile/`. Wave A (this skeleton) built the
shared foundation; Wave B fills in screen UIs.

## Golden rule for screen agents

> Screen agents ONLY consume hooks (`src/api/hooks.ts`) and shared modules.
> Do NOT edit `apiClient`, `hooks`, `types`, `queryKeys`, `nfc`, or the
> navigation layout files. If you need a new endpoint, type, or query key,
> request it from the foundation owner — don't add it ad hoc.

## Folder layout

```
mobile/
  app/                       # expo-router routes (file-based)
    _layout.tsx              # Providers + AuthGate (route guard)
    index.tsx                # entry redirect
    (auth)/                  # onboarding + login (no token)
    (tabs)/                  # spools | scan | inventory | settings
    spool/[spoolId].tsx      # spool detail
    ingest.tsx               # add/link spool
  src/
    api/
      hooks.ts               # ALL react-query hooks (one per endpoint)
      queryKeys.ts           # centralized query-key factory
    auth/AuthContext.tsx     # { user, token, host, signIn, signOut, setHost }
    lib/
      apiClient.ts           # axios instance + interceptors
      config.ts              # host get/set + getApiBaseUrl()
      secureStore.ts         # token keychain helpers
      nfc.ts                 # scanTag(), formatUid(), OpenPrintTag parser
      queryClient.ts         # QueryClient singleton
    theme.ts                 # Paper MD3 light/dark themes
    types/index.ts           # domain + request/response types
```

## Path alias

`@/*` → `./src/*` (configured in `tsconfig.json`). Routes under `app/` import
shared code via `@/...`. Use it consistently; no deep relative `../../` imports.

## How to add a screen

1. Create a file under `app/` (the path IS the route). Use a route group
   `(name)` for layout grouping without affecting the URL.
2. Import the relevant hook from `@/api/hooks` — never call `apiClient` directly.
3. Use `react-native-paper` components and the active theme.
4. If the screen needs the API host/user, read it from `useAuth()`.

## Query-key scheme

All keys come from `src/api/queryKeys.ts`. Pattern: `[entity, sub, ...args]`.
Mutations invalidate the narrowest correct key plus `queryKeys.spools.all()`
when a spool list could change. Add new keys to the factory, never inline.

## NFC UID format contract (CRITICAL)

The backend looks spools up by `nfcTagId`. The UID MUST be the raw tag
identifier bytes formatted as **lowercase, colon-separated hex**:

```
[0x04, 0xA3, 0x2F, 0x8B] -> "04:a3:2f:8b"
```

Use `formatUid()` from `src/lib/nfc.ts`; never hand-format. The server
lowercases on write, and the web/firmware uses this exact format on link.

> Byte order must match what the web/firmware produced. Some ISO15693 (NfcV)
> stacks expose the UID least-significant-byte first; if known-linked tags
> consistently 404, the cause is almost certainly byte order — try reversing
> the identifier bytes for ISO15693. A mismatch is a SILENT 404, not an error.

## OpenPrintTag

`src/lib/nfc.ts` ports the CBOR field map from
`frontend/src/utils/openPrintTag.js`. Scanned OpenPrintTag payloads are
normalized into `OpenPrintTagData` for ingest prefill. Keep the field map in
sync with the web util if it changes.

## Auth & routing

`AuthContext` bootstraps host + token on launch and fetches `/users/me`.
`AuthGate` (in `app/_layout.tsx`) redirects:
- no host → `(auth)/onboarding`
- host but no token → `(auth)/login`
- authenticated on an auth screen → `(tabs)/spools`

A 401 from any request clears the token (via `apiClient` interceptor →
`setUnauthorizedHandler`) and the gate sends the user back to login.
```
```
