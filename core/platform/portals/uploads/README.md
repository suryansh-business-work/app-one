# Uploads portal

Every file of an organization in one place (uploads.dashapp.cloud).

Two kinds of files are listed together:

1. **The library**: files uploaded here, kept by this portal, with folders, older versions, a trash and a history.
2. **The other portals' files**: a list built from their file events. They stay where they are and are read only here; opening one goes to its portal. Files in fields marked `private: true` are never announced, so they never show.

- `portal.json`: upload rules (one record per place: portals, mobile app, website and upload links) and crop presets. Both are `"writes": "extension"`.
- `server/`: the `portal-uploads` crate, the engine plus this portal's extension.
- `web/`: the pages (`web/src/custom.tsx`) and the public page behind an upload link (`PublicUpload.tsx`, at `/s/<token>`).

## Pages

| Page | What it does |
| --- | --- |
| Storage | Files and space per portal, type and person, growth, largest files, the space limit, and "Sync files" (asks the portals for their files again). |
| Files | Folders, a table and a picture view, search and filters (type, portal, size, who can see it, person, dates), bulk move, share and delete. A file opens with its preview, where it is used, copies, older versions and history; it can be renamed, moved, shared, replaced, edited or deleted. |
| Upload | Many files at once with progress, retry, folder and visibility; pictures are made smaller first as the rules say. Import from a public https link. |
| Upload links | Links for people outside: what may be sent, how many files, how large, how long. The link is shown once. |
| Trash | Restore, or (admins) delete for good. |
| Upload rules, Crop presets | Settings (admins change them, everyone reads them). |

The picture tools (turn, crop, resize, convert, compress) run in the browser and save a new version or a copy.

## Who sees what

Owners and admins see everything. A member sees the library's team and public files, their own private ones, and the other portals' files they uploaded themselves. Members change only their own library files and folders. Every route and tool checks this on the server.

## How files are stored

The bytes are in this portal's own collection (`file_chunks`, parts of 240 KB), not in the engine's file store. That store gives any member any file by its id, removes files no record holds, keeps at most 25 MB a file and cannot count downloads or keep versions. The most an organization may allow is 50 MB for a picture or document, 100 MB for audio and 200 MB for a video or archive. An upload nobody finishes is forgotten after a day.

The type of a file is read from its bytes, not from its name. The rules of `portals` hold for signed-in uploads and imports, those of `website` for upload links.

## API (`/api/o/:org/library/...`)

| Route | What it does |
| --- | --- |
| `GET files` | One page: `view` (live, trash), `q`, `folder` (id or `top`), `kind`, `portal`, `person`, `visibility`, `minSize`, `maxSize`, `from`, `to`, `sort`, `dir`, `page`, `pageSize`. |
| `GET`, `PUT files/:id` | A file with its versions, copies and history; change its name, folder, visibility or note. |
| `GET files/:id/content?v=&download=1` | Its bytes (ranges work). A download is counted and kept in the history. |
| `POST files/:id/delete`, `restore`, `purge`, `versions/:n/restore` | The trash and older versions. `delete` and `purge` need a `reason`; `purge` is for admins. |
| `POST bulk` | `move`, `share`, `delete`, `restore` or `purge` for up to 200 files. |
| `GET`, `POST folders`, `PUT`, `DELETE folders/:id` | Folders. Deleting one moves what is in it one level up. |
| `POST uploads`, `PUT uploads/:id/parts/:n`, `POST uploads/:id/finish`, `DELETE uploads/:id` | An upload in parts; a part may be sent again. `replace` gives a file new bytes. |
| `POST import` | Fetches a public https link. Private addresses are refused, also after a redirect. |
| `GET`, `POST links`, `POST links/:id/revoke` | Upload links. |
| `GET storage?days=` | The storage figures (7, 30, 90 or 365 days). |
| `GET rules`, `PUT rules/:surface`, `POST presets`, `PUT`, `DELETE presets/:id` | Rules and crop presets (changes: admins). |
| `POST sync` | Asks one portal, or all, to announce their files again (admins). |

Without a session: `GET /api/t/:token` (an upload link's page), `POST /api/u/start` and `/api/u/:id/...` (sending through it, with the key the start gave in `x-upload-key`), `GET /api/f/:key` (a public file).

## Events

Out:

- `uploads.files.created`, `.updated`, `.deleted`: the library's files, in the same shape as every portal's. Private files are not told.
- `uploads.upload-rules.created`, `.updated` and `uploads.crop-presets.*`: follow these to hold uploads elsewhere to the same rules. `values.surface` says which place they are for.
- `uploads.sync-requests.created` with `{ portal? }`: once per organization at first start, and from "Sync files".

In:

- `*.files.created`, `.updated`, `.deleted` of every other portal. The same file may be told more than once: it is kept by portal and file id, and an older event never replaces a newer one.
- `superadmin.org.upserted`: a new organization gets its first rules, crop presets and sync.

## MCP tools

- Read: `list_files`, `get_file`, `read_file` (up to 4 MB), `list_folders`, `storage_report`, `list_upload_links`, `get_upload_rules`.
- Write: `upload_file`, `import_file_from_link`, `change_file`, `restore_file_version`, `restore_files`, `create_folder`, `change_folder`, `create_upload_link`, `stop_upload_link`, `save_crop_preset`, `sync_files`.
- Write, asked again first: `delete_files`, `delete_files_for_good`, `delete_folder`, `save_upload_rules`, `delete_crop_preset`.

## Tests

- Rust (`server/src/tests.rs` and beside the code): uploads in parts, the rules, versions, trash, folders, access, links, the import guard, the list from events, figures and tools.
- Web (`web/src/*.test.tsx`): every page and state, sending in parts with retries, and the picture tools' geometry.
