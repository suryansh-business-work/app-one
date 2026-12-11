# Performance

## Performance

Lazy-load heavy features, paginate collections, and give cached reads an expiry or invalidation rule. Track bundle size (web bundles, AAB and IPA download size) and remove unnecessary dependencies. Inspect cache invalidation before changing it. Minimize unnecessary renders and expensive computations.

## Performance budgets

Default budgets, unless the project sets stricter ones. Measure them in CI or monitoring, and treat regressions as defects.

| Area | Budget |
| --- | --- |
| Website and mWeb | LCP under 2.5 s, INP under 200 ms, CLS under 0.1 at the 75th percentile; Lighthouse performance score 90 or higher |
| Web JavaScript | Initial route bundle under 200 KB gzipped |
| Mobile app start | Cold start under 2 s on a mid-range Android device |
| Mobile rendering | 60 fps for scrolling and animations; no main-thread block over 100 ms |
| API | p95 under 300 ms for reads and 500 ms for writes |
| Database | No collection scan in production queries; queries over 100 ms are logged and reviewed |

## Practices

- Virtualize long lists (`LazyColumn` and `LazyVerticalGrid` with stable `key`s and `contentType` on native, windowing on web) and optimize images with modern formats, explicit dimensions and responsive sizes. Load images with Coil 3 on native, with memory and disk caching and requests sized to the view.
- On native, enable R8 full mode and ship Baseline Profiles on Android, build iOS frameworks in release mode, keep UI state immutable so Compose can skip recomposition, and run I/O and heavy work on injected background dispatchers, never on the main thread. Code-split routes on web. Defer non-critical SDK initialization until after first render.
- Move long-running work (reports, exports, emails, media processing) to background jobs with progress status.
- Profile before optimizing and record before/after measurements in the PR.
- Load-test critical operations per [Testing](TESTING.md) before launches and expected traffic peaks.

