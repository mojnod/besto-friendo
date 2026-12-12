# Besto Friendo architecture and refactoring guide

This guide describes the refactor following the Android audit at `7d844fb`. Start with the rating example to see how a user action travels through the app. The original measurements are retained below for comparison.

## What runs where

The phone owns presentation, preferences, caches, reminders and taste calculations. AniList owns identity, lists, scores, favourites and social data. A cached library can paint the screen before a refresh. A local preview of an edit does not mean AniList accepted it.

```mermaid
flowchart TD
  subgraph Device["Android device"]
    Root["index.js → Expo Router → root layout"]
    Session["session.ts · identity"]
    Provider["AppDataProvider · library, catalog, notices, preferences"]
    UI["Routes and shared components"]
    Log["quick-log.ts · library reads and edits"]
    Other["Search, profiles, activity and other feature loaders"]
    API["AniList adapters → client.ts"]
    Cache[("Library files and feature caches")]
    Secure[("Encrypted session in AsyncStorage · key in SecureStore")]
    Local["Besto Type, predictions and recommendations"]
    Widget["Android Up Next widget"]
    Root --> Session
    Root --> Provider
    Root -->|registers| Widget
    Session <--> Secure
    Session -->|account changes| Provider
    Session -->|token and Viewer query| API
    Provider -->|contexts| UI
    Provider <-->|hydrate and subscribe| Log
    UI -->|edit| Log
    UI <--> Other
    Other <--> API
    Log <--> Cache
    Log <--> API
    UI <-->|library in, insights out| Local
  end
  API <-->|GraphQL| AniList["AniList"]
```

### Follow the code in this order

| Question | Files and functions to read |
| --- | --- |
| What starts the app? | [index.js](../index.js) registers the Android widget and starts Expo Router. [Root layout](../src/app/_layout.tsx) sets up providers, restores sign-in and decides when to show onboarding or navigation. [Home](../src/app/%28tabs%29/index.tsx) re-exports [Discover](../src/app/%28tabs%29/discover.tsx), which starts on Today by default. |
| Who is signed in? | [session.ts](../src/data/session.ts) opens AniList in the browser, receives the callback, verifies the token with a Viewer query and persists the session. [secure-storage.ts](../src/data/secure-storage.ts) seals the Android session. [AppDataProvider](../src/data/app-data.tsx) listens for account changes and clears member-specific state. |
| Where do rows come from? | [loadQuickLogLibrary](../src/data/quick-log.ts) reuses fresh data and shares running loads. [fetchLibraryBundle](../src/data/anilist/library.ts) requests the first anime, manga and favourites pages together and pages further as needed. [mediaToAnime](../src/data/anilist/media.ts) maps API fields into the shared title model. Despite its name, [Anime](../src/data/anime.ts) also represents manga. Check `kind` before choosing progress units. |
| What happens during Search? | [Search screen](../src/app/search.tsx) filters the starter anime catalog locally and displays remote matches. [searchTitles](../src/data/search.ts) keys cached pages by viewer, kind, normalized term and page. The [starter catalog](../src/data/catalog-api.ts) requests up to 150 anime in one query. It is only a starting pool. |
| How are requests controlled? | [client.ts](../src/data/anilist/client.ts) schedules requests by priority, handles rate limits and shares identical in-flight reads. `gql` reads, `mutate` writes and invalidates cached responses. Reuse these functions for new AniList operations. |
| Where do recommendations run? | [engine.ts](../src/data/besto-type/engine.ts) contains `computeBestoType`, `predictScore` and `rankRecommendations`. These use library and title features on the phone. Keep the calculations independent of components. |

## Trace one rating

```mermaid
sequenceDiagram
  actor Member
  participant Sheet as RateLogSheet and caller
  participant Queue as Entry action queue
  participant Log as Quick Log
  participant API as AniList via client.ts
  participant State as AppDataProvider
  Member->>Sheet: Rate a title 8
  Sheet->>Queue: Apply score change
  Queue-->>Sheet: Show 8 immediately
  Queue->>Log: Wait for prior edit in this queue, then save
  Log->>API: Save list entry
  alt AniList accepts
    API-->>Log: Saved row
    Log->>Log: Update caches and schedule snapshot
    Log-->>State: Announce member and title
    State-->>Sheet: Library consumers receive updated rows
    Log-->>Queue: Stored entry
    Queue-->>Sheet: Confirm if still the latest tap
  else Save fails
    API-->>Log: Error
    Log-->>Queue: Reject save
    Queue-->>Sheet: Restore cached or previous entry if latest
    Queue->>Log: Reload entry and reconcile if still current
  end
```

Read [the sheet](../src/components/rate-log-sheet.tsx), [poster actions](../src/components/poster-quick-actions.tsx), [the queue](../src/data/entry-action-queue.ts), then [saveQuickLogEntry](../src/data/quick-log.ts). This diagram follows a simple score change. Removing a title, toggling a favourite and following an airing show take different branches. A single interaction can involve more than one operation.

## Reuse guide after the refactor

| When you need to… | Reuse | Keep local |
| --- | --- | --- |
| Prompt for sign-in | [AniListSignInButton](../src/components/anilist-sign-in-button.tsx) in Onboarding and Insights | What to refresh after sign-in and when to disable the button |
| Rate from a poster | [usePosterQuickAction](../src/components/poster-quick-actions.tsx) and the root provider | [Explore](../src/components/explore-lists.tsx) passes the personal or chart rating as a fallback. Each opening has separate UI state so older responses cannot replace new edits. |
| Show the member’s titles | [useLibraryData](../src/data/app-data.tsx) for rows, member ID, loading, failure and refresh | [TodayFeed](../src/components/today-feed.tsx) owns schedule and feed refresh timing. It derives its tracking cards from the shared library. |
| Calculate progress, labels and dates | [Quick Log rules](../src/data/quick-log-rules.ts), also exported through [Quick Log](../src/data/quick-log.ts) | Quick Log retains network calls, cache revisions and change notifications. Session identity comes directly from [currentUserId](../src/data/session.ts). |
| Load a character, staff member or studio | [usePersonPage](../src/components/person-screen.tsx) for cache, initial fetch and retry | Each route owns pagination and how to combine later results. |
| Display a tinted background | [StaticWash and BestoWash](../src/design/besto-wash.tsx) share nine lossless WebP masks and the color helper | Choose the static version for original crops and the animated version for drift. |

### Boundaries to preserve

* The shared poster provider serializes its edits per member and title. [Title details](../src/app/anime/%5Bid%5D.tsx) still owns a separate queue, and episode increments use `progressWrites`. Test a delayed save followed by an edit on another screen before assuming global ordering.
* Library edits now find the row index once and copy the array once. Unchanged rows retain their references. Progress moves a title to the front. [Library files](../src/data/library-file.ts) batch disk writes. Metadata is still collected before batching so each snapshot has matching rows and metadata.
* [Library provider tests](../tests/app-data-library.test.mjs) distinguish unavailable data from an empty library, cover forced refresh and reject stale results after sign-out. [Poster tests](../tests/poster-quick-actions.test.mjs) cover switching titles, edited scores, signed-out actions and removals. [Quick Log tests](../tests/quick-log-requests.test.mjs) cover ordering, persistence and writes.

### Library edit benchmark

A desktop Node comparison ran 500 alternating rating and progress edits per sample against the original and updated `rememberEntry` functions. Median of nine samples in milliseconds, with persistence stubbed out. The resulting rows matched for every collection size.

| Titles | Original | Updated |
| ---: | ---: | ---: |
| 100 | 1.31 | 0.66 |
| 1,000 | 8.73 | 3.39 |
| 5,000 | 37.07 | 10.58 |

This isolates array work. It excludes metadata collection, rendering, storage and network requests. Android latency still needs device measurements.

## Android size budget

Measured with fresh offline Android exports using `npm run export:android -- --output-dir <new-directory>`. These are raw export bytes. Play compression, native libraries, device splits, startup time and RAM require separate measurements.

| Export | Original bytes | Updated bytes | Reduction |
| --- | ---: | ---: | ---: |
| Hermes bytecode | 6,363,607 | 6,322,371 | 41,236 |
| Assets (93 → 92) | 5,153,622 | 4,514,239 | 639,383 |
| Total | 11,517,229 | 10,836,610 | 680,619 (5.9%) |

The nine masks went from 1,715,147 to 1,465,488 bytes. Each decoded WebP matched the original dimensions, alpha and visible RGB values. The composer now reuses the existing YouTube image through [the icon map](../src/design/icon-map.ts), removing the 389,724-byte Ionicons font. Material Symbols remains in the export through the Expo dependency graph. Verify navigation support before attempting to exclude it.

## Verification baseline

* The original 759 tests passed before changes. The updated suite passed 770 tests. TypeScript and Android export passed.
* The original lint run reported 27 errors and 80 warnings. The updated check passed `npm run lint -- --max-warnings 0` with zero errors or warnings.
* No Android device profiling, live account writes or native release validation were performed. Use [release testing](release-testing.md) before publishing. For performance comparisons, use the same device, library, build mode and cache state.

For each future feature, identify the existing component, the function that owns the rule, the authoritative data source, the failure behavior and the test that proves it. A new screen should be able to reuse those decisions.
