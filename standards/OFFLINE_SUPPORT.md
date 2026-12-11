# Offline Support

## Offline Support

Persist offline data and pending operations in SQLite through SQLDelight in the mobile app (typed queries in `.sq` files, schema migrations in `.sqm` files, verified in tests) and in IndexedDB in the React web app. Keep small preferences (theme, language, sidebar mode) in DataStore, not in the database. Watch connectivity through an `expect`/`actual` monitor, expose local data to screens as Flow, and sync queued operations automatically when connectivity returns and resolve conflicts using an explicit policy for each data type.

