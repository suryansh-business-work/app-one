# Duncit port: Legal, part "all"

This is the parity checklist for the Duncit **Legal** console (`portals/legal`), which becomes the dashapp **legal**
portal. It covers:
- legal documents and their versions
- signing, with a PDF and a shared signed copy
- contracts
- policies, their wording history and change notices
- the partner consent form
- the policy acceptance log
- grievance tickets and the grievance officer
- account appeals
- UGC monitoring: reported content, blocked accounts and report categories

Every `- [ ]` line is one thing to build or check, and each one cites the Duncit file it comes from. The backend
is Rust: the legal `Extension` in `portals/legal/server/src`. The UI is React and MUI on `@dashapp/platform-ui`, with
custom pages in `portals/legal/web/src`.

**Path shorthand.** The Duncit root is `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all`, and it is
read-only.
- `L/` = `portals/legal/src/`
- `S/` = `server/src/modules/`
- `I/` = `packages/i18n/src/bundles/`
- `U/` = `packages/utils/src/`
- `T/` = `packages/table/src/` (DuncitTable)
- `M/` = `server/src/microservices/mcp/catalog/`

The dashapp root is `core/platform/` in this repository.

**How Duncit MCP tools are made.** They are generated from GraphQL fields: one tool per Query or Mutation, named
`<category>_<snake_case(field)>` (see `M/naming.ts`). The category comes from `M/categories.ts`:
- `policy`, `policyAcceptance`, `legalDocument`, `contract`, `grievance` and `healthAppeal` fall under `legal`.
- `report` falls under `moderation`.
- `block` falls under `account`.

Some fields are never exposed, by `M/denylist.ts`:
- Any field containing the word `base64`, so `legalDocumentPdfBase64`, `contractPdfBase64` and `policyPdfBase64`
  are refused. Files come back through `uploads_download_file` as a private link instead.
- Any field containing `signup` or `seed`.

`M/connector-shared.ts` lends the moderation report and category tools, and `userBlocksTable`, to the legal
connector. `M/risk.ts` sets how much confirmation a tool needs:
- `takeDownReportedContent` and `sendContentReportMail` need `mcp_confirm`.
- Words such as delete, archive, clone, block and backfill make a tool DESTRUCTIVE.
- Words such as send and notify mark a tool as OUTWARD.

**dashapp MCP today.** The engine MCP (`engine/src/mcp.rs`) offers `list_organizations`, `describe_portal`,
`list_records`, `get_record`, `create_record`, `update_record`, `delete_record` and `summary`. Two facts limit it
for this portal:
- Every legal module except `compliance` is `"writes": "extension"`, so the engine MCP refuses writes to all of
  them.
- The legal `Extension` in `portals/legal/server/src/main.rs` implements neither `mcp_tools()` nor
  `public_routes()`.

So today an agent can read legal records but cannot change any of them, and nothing outside a signed-in org member
can file a grievance, an appeal or a report.

**Roles.** Duncit SUPER_ADMIN and LEGAL_MANAGER become the dashapp org owner or admin (`manager()` in
`portals/legal/server/src/routes.rs`). Duncit LOGS_READER can read acceptances. In dashapp that becomes a read
grant on the `acceptances` module.

---

## 1. Dashboard (`dashboard`)

**Duncit routes:** `/`.

**Sources:**
- `L/pages/DashboardPage.tsx` (1 component)
- `L/config/documentTypes.ts`, `L/config/policyTypes.ts`
- `S/content/legalDocument/legalDocument.service.ts` (`statsTable`)
- `S/content/policy/policy.service.ts` (`policyStats`, `policyStatsTable`)
- `I/legal.ts` (`legal.dashboard.*`)

**dashapp today:**
- The `overview` section of `portals/legal/portal.json` has 10 KPIs:
  - compliance-overdue
  - open-grievances
  - pending-appeals
  - awaiting-signature
  - contract-value
  - ending
  - documents
  - policies-due
  - acceptances
  - appeals-accepted
- It also has 8 widgets:
  - contracts-by-status
  - documents-by-category
  - policies-by-category
  - grievances-by-status
  - appeals-by-status
  - acceptances-daily
  - compliance-by-regulation
  - compliance-due
- **Status: shallow.** The KPIs go further than Duncit, but the two "by type" tables and the nav tiles are missing.

### Screen: Legal dashboard
- [ ] Header: title "Legal Dashboard" and subtitle "An overview of your legal documents and policies by type."
  Source: `I/legal.ts` (`legal.dashboard.title`, `subtitle`).
- [ ] The tile layout is a `DuncitDashboard` with a per-user draggable layout saved under the key `legal.overview`.
  Tiles can be reordered, and the order is kept. Source: `L/pages/DashboardPage.tsx`.
- [ ] **Documents tile:** shows the total count of documents and links to `/documents` when clicked.
  - Computed by `legalDocumentStats.total`: the count of every document, active or not.
  - Source: `L/pages/DashboardPage.tsx`, `S/content/legalDocument/legalDocument.service.ts`.
- [ ] **Policies tile:** a navigation card to `/policies`. Source: `L/pages/DashboardPage.tsx`.
- [ ] **"Documents by type" table:**
  - Columns: `document_type` (Document type, text) and `count` (number).
  - Default sort: count descending. It has a search box ("Search document type…") and server paging through
    `legalDocumentStatsTable`.
  - The server groups by `document_type`, and an empty type is reported as "Other".
  - Empty text: "No documents yet. Create one from the Documents section."
  - Source: `L/pages/DashboardPage.tsx` (lines 27–28, 155), `I/legal.ts`,
    `S/content/legalDocument/legalDocument.service.ts`.
- [ ] **"Policies by type" table:**
  - Columns: `policy_type` and `count` ("Total policies").
  - Default sort: count descending. It has a search box ("Search policy type…") and runs through
    `policyStatsTable`.
  - Empty text: "No policies yet. Create one from the Policies section."
  - Source: `L/pages/DashboardPage.tsx` (lines 37–38, 177), `S/content/policy/policy.service.ts`.

### Server behaviour
- [ ] Stats endpoints for both tables: `GET /api/o/{org}/legal/stats/documents-by-type` and
  `GET /api/o/{org}/legal/stats/policies-by-type`. Each groups by type, with search, sort and paging. Only legal
  managers may call them. Source: `S/content/legalDocument/legalDocument.schema.ts` (`legalDocumentStatsTable`),
  `S/content/policy/policy.schema.ts` (`policyStatsTable`).
  - The generic engine "group" widget could replace them if it learns to group on a free-text field and to render
    as a table.

### MCP
- Duncit tools:
  - `legal_legal_document_stats`, `legal_legal_document_stats_table`
  - `legal_policy_stats`, `legal_policy_stats_table`
- dashapp tools needed:
  - `summary` (engine) already returns the KPIs.
  - Add `documents_by_type` and `policies_by_type` (read) to the legal extension.

### Gaps (dashapp vs Duncit)
- There are no by-type tables. dashapp groups by `category` (9 values), not by `documentType` or `policyType` (free
  text).
- There are no clickable nav tiles, and no per-user draggable layout.

---

## 2. Documents (`documents`)

**Duncit routes:** `/documents`, `/documents/:id`.

**Sources:**
- Pages, 11 components:
  - `L/pages/documents/DocumentsListPage.tsx`
  - `L/pages/documents/DocumentsTable.tsx`
  - `L/pages/documents/documentColumns.tsx`
  - `L/pages/documents/DocumentActiveSwitch.tsx`
  - `L/pages/documents/EditDocumentDialog.tsx`
  - `L/pages/documents/DocumentDetailPage/{DocumentDetailPage,DocumentEditor,DocumentHeaderActions,DocumentView,index}.tsx`
  - `L/components/DocumentTypeSelect.tsx`
  - `L/components/RichTextEditor.tsx`
- Config and helpers: `L/config/documentTypes.ts`, `L/lib/docActions.ts`, `L/lib/printableHtml.ts`,
  `L/graphql/documents.ts`
- Server: `S/content/legalDocument/legalDocument.{schema,resolver,service,model}.ts` and
  `server/src/services/policy/contract.pdf.ts`
- Copy: `I/legal.ts` (`legal.documents.*`)

**dashapp today:**
- Custom section `documents` is `portals/legal/web/src/Documents.tsx` (241 lines). It renders a `LogView` with:
  - tabs on `category`
  - a filter on `signingStatus`
  - the columns title, documentNo, documentType, category, signingStatus and active
- `DocumentForm` creates and edits a document. `DocumentDetail` is a dialog with Print, Copy text, Clone, Delete,
  Edit, Sign and Close.
- Modules `documents` and `document-versions` are both written by the extension.
- Routes: `POST documents`, `PUT documents/{id}`, `DELETE documents/{id}`, `POST documents/{id}/active`,
  `POST documents/{id}/clone` and `GET documents/{id}/versions`. Rules live in `server/src/rules.rs`:
  `check_new_document`, `check_document_edit`, `document_snapshot`, `clone_values` and `MAX_VERSIONS=50`.
- **Status: shallow.**

### Screen: Documents list (`/documents`)
- [ ] Header "Documents" with subtitle "Create, version and manage legal documents.", and a "New document" button.
  Source: `L/pages/documents/DocumentsListPage.tsx`, `I/legal.ts`.
- [ ] Columns, in order. Source: `L/pages/documents/documentColumns.tsx` (lines 36–80),
  `L/pages/documents/DocumentsTable.tsx` (lines 100–128).
  - **Document ID** (`document_no`, the entity id column, monospace with a copy button)
  - **Name** (bold link text, flex, min 220)
  - **Type** (`document_type`, text)
  - **Active**: an inline switch, editable from the row (see below)
  - **Updated by** (`updated_by_name`, not sortable)
  - **Versions** (`version_count`, not sortable)
  - **Last updated** (`updated_at`, relative time)
  - **Created** (`created_at`, hidden by default)
  - **Status**: the `signing_status` chip, with an enum filter (Unsigned / Signed)
  - **Actions**
- [ ] Default sort `updated_at` descending. Search placeholder: "Search document ID, name, type or description". It
  searches `document_no`, `name`, `description` and `document_type`. Source: `L/pages/documents/DocumentsTable.tsx`,
  `I/legal.ts`, `S/content/legalDocument/legalDocument.service.ts` (table config).
- [ ] Column filters: string filters on id, name and type; an enum filter on signing status; date filters on
  updated and created. Source: `S/content/legalDocument/legalDocument.service.ts` (`filterFields`).
- [ ] Row click opens the full detail page `/documents/:id`, not a dialog. Source:
  `L/pages/documents/DocumentsTable.tsx`.
- [ ] Row actions:
  - **Edit** (pencil) opens `EditDocumentDialog`. It is disabled when the document is signed, with the tooltip
    "Signed — locked to edits".
  - **Sign** (draw icon) opens the signing workflow (group 3).
  - Source: `L/pages/documents/DocumentsTable.tsx`, `I/legal.ts`.
- [ ] **Inline Active switch.** It calls `setLegalDocumentActive(id, is_active)`, works even on a signed document,
  and does not take a version snapshot. It is optimistic and reverts on error. Source:
  `L/pages/documents/DocumentActiveSwitch.tsx`, `S/content/legalDocument/legalDocument.service.ts` (`setActive`).
- [ ] Table toolbar, from DuncitTable:
  - a column chooser, with the choice kept per table in localStorage
  - a density toggle
  - downloads: this page or all matching rows, as CSV (visible columns) or JSON
  - "Get API"
  - active filter chips
  - Source: `T/toolbar/DuncitTableToolbar.tsx`, `T/toolbar/TableDataActions.tsx`, `T/toolbar/ColumnMenu.tsx`,
    `T/export/tableExport.ts`, `T/persistence.ts`.
- [ ] Empty state "No documents yet." Source: `I/legal.ts` (`legal.documents.empty`).

### Dialog: Create document
- [ ] Fields. Source: `L/pages/documents/DocumentsListPage.tsx`, `L/components/DocumentTypeSelect.tsx`,
  `L/config/documentTypes.ts`.
  - `name`: text, required, autofocus, at most 200 characters.
  - `document_type`: required. A grouped, searchable Autocomplete over 8 groups, not freeSolo. The groups are:
    - Business & Company
    - Website / App Legal
    - Employment & HR
    - Finance & Investment
    - Intellectual Property
    - Community / Event / Platform
    - Compliance & Governance
    - Minutes & Internal Docs
  - `description`: multiline, at most 1000 characters.
  - `content`: rich text through `DuncitRichTextInput`, with the AI context "legal document".
- [ ] Create stays disabled until both name and type are filled. On success it navigates to `/documents/{id}`.
  Source: `L/pages/documents/DocumentsListPage.tsx`.
- [ ] `PRIORITY_DOCUMENT_TYPES` (10 types) are listed first in the picker. Source: `L/config/documentTypes.ts`.

### Dialog: Quick edit (`EditDocumentDialog`)
- [ ] Only the title and the Active switch. When the document is signed, a locked info Alert is shown and the title
  is read-only. Source: `L/pages/documents/EditDocumentDialog.tsx`.

### Screen: Document detail page (`/documents/:id`)
- [ ] A `BackHeader` back to `/documents`, with the document name as the title. Source:
  `L/pages/documents/DocumentDetailPage/DocumentDetailPage.tsx`.
- [ ] Header actions. Source: `L/pages/documents/DocumentDetailPage/DocumentHeaderActions.tsx`,
  `L/lib/docActions.ts`, `L/lib/printableHtml.ts`.
  - **Edit**: switches to the inline editor. Disabled when signed.
  - **Print**: `printHtml(toPrintableHtml(...))`.
  - **Download**: an HTML file named with `safeFileName(name)`.
  - **Copy**: the plain text (`htmlToText`) goes to the clipboard, with a toast.
  - **Clone**: `cloneLegalDocument`, then navigates to the new id.
  - **Delete**: a ConfirmDialog reading "This permanently deletes “…” and its history.", then navigates back to
    the list.
- [ ] View mode shows:
  - a type chip, the Active switch, and the line "Updated by X · vN"
  - the description, and the content rendered read-only as rich text
  - an "Update history" card listing each earlier version with its editor name and date, newest first. Empty text:
    "No edits yet — this is the original version."
  - Source: `L/pages/documents/DocumentDetailPage/DocumentView.tsx`, `I/legal.ts`.
- [ ] Edit mode has the same fields as Create (name, type, description, rich-text content), with Save and Cancel.
  It shows the toast "Saved", and the server stores the previous wording as a version. Source:
  `L/pages/documents/DocumentDetailPage/DocumentEditor.tsx`.
- [ ] The signing status and Sign entry point (group 3) also appear on the detail page. Source:
  `L/pages/documents/DocumentDetailPage/DocumentDetailPage.tsx`.

### Server behaviour
- [ ] **Model.** Source: `S/content/legalDocument/legalDocument.model.ts`.
  - `document_no` is `DOC-000001`, minted once on insert and never reused (`nextEntityNo`).
  - `name` is required, at most 200 characters.
  - `is_active`; `document_type` (required).
  - `description`, at most 1000 characters; `content` (HTML).
  - `versions[]`: name, type, description, content, updated_by, created_at.
  - `signatories[]` and `signed_at`.
- [ ] **Update.**
  - Refuses a signed document with FORBIDDEN ("This document is signed and can no longer be edited").
  - Snapshots the previous wording before each edit, keeps at most 50 versions, and requires a title.
  - Source: `S/content/legalDocument/legalDocument.service.ts`.
- [ ] `setActive` works on a signed document and takes no snapshot. Source:
  `S/content/legalDocument/legalDocument.schema.ts` (docstring), `legalDocument.service.ts`.
- [ ] `remove` is a hard delete. `clone` makes "Copy of X": unsigned, with no signatories and a fresh number.
  Source: `S/content/legalDocument/legalDocument.service.ts`.
- [ ] `signing_status` is derived from `signed_at`, and the table can filter on it. Source:
  `S/content/legalDocument/legalDocument.service.ts`.
- [ ] **PDF** (`legalDocumentPdfBase64`). Source: `server/src/services/policy/contract.pdf.ts`.
  - pdfkit, A4, accent colour `#ff4f73`, with the brand name taken from branding `app_name`.
  - It contains the title, the type line, the number and the HTML content flattened to text.
  - Once signed, a signature page is appended. For each signatory it shows the image (data URL only), name,
    designation, initials and "Signed on" date.
- [ ] **Share** (`shareLegalDocument(id, to, message)`). Source: `S/content/legalDocument/legalDocument.service.ts`.
  - Only a signed document can be shared, and the recipient must be a valid email address.
  - It sends the email template `signed-contract` (category `legal`, subject "Signed contract: X") with the PDF
    attached.
- [ ] Permissions: SUPER_ADMIN or LEGAL_MANAGER for everything. Source:
  `S/content/legalDocument/legalDocument.resolver.ts`.

### MCP
- Duncit tools:
  - Reads: `legal_legal_documents`, `legal_legal_documents_table`, `legal_legal_document`
  - Writes: `legal_create_legal_document`, `legal_update_legal_document`, `legal_set_legal_document_active`
  - Destructive: `legal_delete_legal_document`, `legal_clone_legal_document`
  - Signing and sharing: `legal_sign_legal_document`, `legal_share_legal_document` (outward)
  - `legal_backfill_legal_document_ids` (destructive)
  - The PDF is denied, because the field name contains `base64`.
- dashapp tools needed (legal extension `mcp_tools()`):
  - Read: `list_records`/`get_record` on `documents` and `document-versions`
  - Writes: `create_document`, `edit_document` (refused when signed), `set_document_active`
  - Destructive: `delete_document` (ask first), `clone_document`
  - Reads: `document_versions`, `document_pdf_link` (a signed download link, never base64)
  - `share_document` (outward; ask first)

### Gaps (dashapp vs Duncit)
- **List page:**
  - There is no detail route `/documents/:id`; the detail is a dialog.
  - The list lacks the Updated by, Versions, Last updated and Created columns, the inline Active switch and the
    per-row Edit and Sign icons.
  - It has no sortable headers, column chooser, export or date filters.
- **Content and detail:**
  - Content is plain `longtext`, not rich text, and there is no AI-assisted editor.
  - The detail has no Download action, no inline editor, and no "Updated by X · vN" line.
  - Clone does not navigate to the new record.
- **Server and output:**
  - There is no PDF.
  - There is no share of the signed copy.
  - There is no "by type" stats endpoint.
  - The quick edit (title and Active only) does not exist; dashapp opens the full form.

---

## 3. Signing workflow (`signing`)

**Duncit routes:** opened from `/documents`, `/documents/:id` and `/contracts`. It has no route of its own.

**Sources:**
- Signature pad: `L/components/SignaturePad/{SignaturePad,DrawPanel,TypePanel,UploadPanel,constants,index}.tsx`
- Workflow: `L/components/signing/{PreviewStep,SignatureStep,ShareStep,signingStatusOptions,types,index}.ts(x)`
- Dialog: `L/components/signing/SignWorkflowDialog/{SignWorkflowDialog,SignWorkflowTitle,SignWorkflowActions,helpers,index}.ts(x)`
- `L/graphql/signing.ts`
- Server: `S/content/signing/*`
- That is 10 components.

**dashapp today:**
- `portals/legal/web/src/SignDialog.tsx` (187 lines) is a single-step `FormDialog`:
  - full name, designation and initials
  - a disabled signing-date field ("Set by the server when you sign")
  - Draw, Type and Upload tabs, where Upload accepts PNG, JPEG or WebP up to 5 MB
- The image is uploaded to `signatures`, then `POST /api/o/{org}/legal/sign/{documents|contracts}/{id}` is called.
- Server rules: `check_signature`, `signatories_of`, `apply_signature` and `status_after_signing` in
  `server/src/rules.rs`. A record is locked when everyone has signed, and a draft contract becomes active.
- **Status: shallow.**

### Dialog: Sign workflow (Stepper: Preview → Signature → Done)
- [ ] The title names the record. It has a three-step MUI Stepper, and the actions change per step (Back, Next,
  Sign, Close). Source: `L/components/signing/SignWorkflowDialog/{SignWorkflowDialog,SignWorkflowTitle,SignWorkflowActions}.tsx`.
- [ ] **Step 1, Preview:**
  - The PDF is fetched as base64 and shown in an `<object type="application/pdf">` with a fallback link.
  - A "Download draft" button saves `title.pdf`.
  - Source: `L/components/signing/PreviewStep.tsx`, `L/components/signing/SignWorkflowDialog/helpers.ts`.
- [ ] **Step 2, Signature.** Source: `L/components/signing/SignatureStep.tsx`.
  - Full name and designation (required).
  - Initials: required, at most 12 characters.
  - Signing date: disabled, with the hint "Set by the server when you sign".
- [ ] **SignaturePad.** Source: `L/components/SignaturePad/*`.
  - Tabs: Draw / Type / Upload, filtered to the allowed methods.
  - **Draw:** a 520×160 canvas using pointer events, ink `#111827`, with a Clear button.
  - **Type:** italic 54px Georgia rendered to PNG.
  - **Upload:** `image/*`, under 5 MB.
  - When no method is enabled, a warning Alert shows and signing is blocked.
- [ ] **Step 3, Done/Share.** Source: `L/components/signing/ShareStep.tsx`.
  - A success Alert: "This is signed and locked…".
  - "Download signed PDF" saves `title-signed.pdf`.
  - The share form has a Send-to email (validated) and an optional message, with an "Email" button that calls
    `shareLegalDocument` or `shareContract`.
- [ ] A record that is already signed opens straight on step 3. Source:
  `L/components/signing/SignWorkflowDialog/SignWorkflowDialog.tsx`.
- [ ] Signing status options: Unsigned / Signed chips, used by both tables' enum filters. Source:
  `L/components/signing/signingStatusOptions.ts`.

### Server behaviour
- [ ] **Allowed methods** (`legalSignatureMethods`):
  - Each method is gated by a feature flag: `legal_sign_draw`, `legal_sign_type`, `legal_sign_upload`.
  - A flag that does not exist counts as enabled.
  - Source: `S/content/signing/*`, `S/content/legalDocument/legalDocument.schema.ts`.
- [ ] **Validation:**
  - Every field is required. Initials are at most 12 characters.
  - The image must be a data URL under 5 MB, estimated from the base64 length.
  - The method must be one of the allowed ones.
  - Source: `S/content/signing/*`.
- [ ] **applySignature:**
  - It matches the signer by user id or email and creates the signer's row if none exists.
  - The server stamps the signing date.
  - When no signatory is left outstanding, it sets `signed_at` and locks the record.
  - For a contract, it also moves DRAFT to ACTIVE.
  - Source: `S/content/signing/*`, `S/content/contract/contract.service.ts`.

### MCP
- Duncit tools: `legal_legal_signature_methods`, `legal_sign_legal_document`, `legal_sign_contract`,
  `legal_share_legal_document`, `legal_share_contract`.
- dashapp tools needed:
  - `signature_methods` (read)
  - `sign_record` (module, id, name, designation, initials, uploaded file id). It acts as the calling person and
    always needs their OK.
  - `share_signed_copy` (outward)
  - `record_pdf_link` (read)

### Gaps (dashapp vs Duncit)
- There is no Preview step or PDF, and no draft or signed PDF download.
- There is no Done/Share step and no share endpoint.
- There are no per-org signing method switches. dashapp hard-codes draw, type and upload, with no flag or setting.
- A signed record does not reopen on a "signed" summary.
- The signature pad lives inside the legal portal, so other portals (HR offers, finance) cannot reuse it.

---

## 4. Contracts (`contracts`)

**Duncit routes:** `/contracts`.

**Sources:**
- Pages: `L/pages/contracts/{ContractsPage,ContractFormDialog,ContractDateField}.tsx` and
  `L/pages/contracts/ContractsTable/{ContractsTable,cells,index}.tsx` (5 components)
- `L/graphql/contracts.ts`
- Server: `S/content/contract/contract.{schema,resolver,service,model}.ts` and
  `server/src/services/policy/contract.pdf.ts`

**dashapp today:**
- Custom section `contracts` is `portals/legal/web/src/Contracts.tsx` (191 lines). It renders a `LogView` with:
  - tabs on `status`
  - filters on `type` and `signingStatus`
  - the columns title, contractNo, counterparty, type, status, value and endDate
- `ContractForm` and the `ContractView` dialog offer Archive, Edit, Sign and Close.
- Routes: `POST contracts`, `PUT contracts/{id}` and `POST contracts/{id}/archive`. A CRM "deal won" reaction
  creates a draft contract.
- dashapp adds fields Duncit lacks: type, value (INR), autoRenews and owner.
- **Status: shallow.**

### Screen: Contracts list
- [ ] Header "Contracts" with its subtitle, and an "Add contract" button. Source:
  `L/pages/contracts/ContractsPage.tsx`, `I/legal.ts`.
- [ ] Columns. Source: `L/pages/contracts/ContractsTable/ContractsTable.tsx` (lines 121–162),
  `L/pages/contracts/ContractsTable/cells.tsx`.
  - **Contract ID** (`contract_no`)
  - **Title**
  - **Status**: an enum chip. DRAFT uses the default colour, ACTIVE is filled green, EXPIRED is red and ARCHIVED is
    amber.
  - **Signing**: an enum chip
  - **Counterparty** (min 180)
  - **Last updated**
  - **Created**
  - **Actions** (width 180)
- [ ] Default sort `updated_at` descending. Search: "Search contract ID, title or counterparty". Empty text: "No
  contracts yet. Add one to get started." Source: `L/pages/contracts/ContractsTable/ContractsTable.tsx`,
  `I/legal.ts`.
- [ ] Row actions. Source: `L/pages/contracts/ContractsTable/ContractsTable.tsx`, `L/pages/contracts/ContractsPage.tsx`.
  - **View**: the form dialog, read-only.
  - **Edit**: disabled when signed.
  - **Sign**: group 3.
  - **Archive**: disabled when already archived. A ConfirmDialog explains that it "moves to Archived… nothing is
    deleted".

### Dialog: Contract form (create, edit and view)
- [ ] Fields. Source: `L/pages/contracts/ContractFormDialog.tsx`, `L/pages/contracts/ContractDateField.tsx`.
  - `title`: required, at most 200 characters.
  - `counterparty`: at most 200 characters, with the helper "Who the contract is with".
  - `status`: a select of DRAFT, ACTIVE, EXPIRED and ARCHIVED.
  - `effective_from` and `effective_to`: MUI DatePicker, stored as YYYY-MM-DD.
  - `description`: at most 2000 characters.
  - `content`: rich text.
- [ ] View mode renders the same form with every input disabled. Source: `L/pages/contracts/ContractFormDialog.tsx`.

### Server behaviour
- [ ] Model: `contract_no` is `CTR-000001`, never reused. Statuses are DRAFT, ACTIVE, EXPIRED and ARCHIVED. It
  also has `signatories` and `signed_at`. Source: `S/content/contract/contract.model.ts`.
- [ ] `update` refuses a signed contract. `archive` works even when signed ("filing something away is not editing
  what it says"). Source: `S/content/contract/contract.service.ts`, `contract.schema.ts`.
- [ ] Signing moves DRAFT to ACTIVE. `deleteContract` is a hard delete, and the counter does not rewind. Source:
  `S/content/contract/contract.service.ts`.
- [ ] The PDF uses the counterparty as the type line. Sharing the signed copy works as it does for documents.
  Source: `server/src/services/policy/contract.pdf.ts`, `S/content/contract/contract.service.ts`.
- [ ] `contract(id)` query for a single read. Source: `S/content/contract/contract.schema.ts`.

### MCP
- Duncit tools:
  - Reads: `legal_contracts_table`, `legal_contract`
  - Writes: `legal_create_contract`, `legal_update_contract`, `legal_sign_contract`
  - `legal_share_contract` (outward)
  - Destructive: `legal_archive_contract`, `legal_delete_contract`, `legal_backfill_contract_ids`
- dashapp tools needed:
  - Writes: `create_contract`, `edit_contract`
  - Destructive: `archive_contract`, `delete_contract`
  - `sign_record`, `share_signed_copy` (shared with group 3)
  - Reads: `list_records`/`get_record` on `contracts`

### Gaps (dashapp vs Duncit)
- There is no delete route. Duncit has `deleteContract`, and dashapp only archives.
- Content is not rich text. There is no PDF and no share.
- There is no read-only "View" mode from a row action, no per-row icon actions and no sortable columns.
- An "expired" status exists in dashapp, but nothing moves a contract there when `endDate` passes. This is a
  dashapp improvement to add: Duncit leaves it to staff.

---

## 5. Policies (`policies`)

**Duncit routes:** `/policies`.

**Sources:**
- Pages: `L/pages/policies/{PoliciesPage,PoliciesTable,PolicyFormDialog,PolicyNotifyField,PolicyVersionsDialog,PolicyConfirmDialogs}.tsx`
  and `L/components/PolicyTypeSelect.tsx` (7 components)
- `L/config/policyTypes.ts`, `L/lib/slug.ts`, `L/graphql/policies.ts`
- Server: `S/content/policy/policy.{schema,resolver,service,model,notify}.ts`

**dashapp today:**
- Custom section `policies` is `portals/legal/web/src/Policies.tsx` (250 lines), with `PolicyForm`,
  `VersionsDialog` and `NoticeDialog`.
- The list has tabs on `status` (draft, in-review, published, retired), a filter on `category`, and the columns
  title, policyNo, slug, category, status, effectiveDate and requiresAcceptance.
- Routes: `POST policies`, `PUT policies/{id}` (with `notify:true`), `GET policies/{id}/versions`,
  `GET policies/{id}/reach` and `POST policies/{id}/notify`.
- Notices become `notices` records, which the Communications reaction turns into `communications.messages`.
- **Status: shallow.**

### Screen: Policies list
- [ ] Header "Policies" with the subtitle "Website & app policies — managed in one place.", and an "Add policy"
  button. Source: `L/pages/policies/PoliciesPage.tsx`, `I/legal.ts`.
- [ ] Columns. Source: `L/pages/policies/PoliciesTable.tsx` (lines 75–105).
  - **Policy ID** (`policy_no`)
  - **Title** (bold)
  - **Slug**
  - **Policy type**: an enum filter built from the policy-type list
  - **Status**: `is_active` as an Active or Hidden chip
  - **Wordings**: `version_count`, not sortable
  - **Sort**: `sort_order`, a number
  - **Updated**: hidden by default
  - **Actions** (width 220)
- [ ] Default sort `sort_order` ascending. Search: "Search policy ID, title or slug". Empty text: "No policies
  yet." Source: `L/pages/policies/PoliciesTable.tsx`, `I/legal.ts`.
- [ ] Row actions. Source: `L/pages/policies/PoliciesTable.tsx`, `L/pages/policies/PolicyConfirmDialogs.tsx`.
  - **History** opens `PolicyVersionsDialog`.
  - **Send notice now** (mail icon) asks to confirm: "…It cannot be unsent."
  - **Edit**.
  - **Delete** asks to confirm: "…its wording history and nothing else. The acceptance records stay."

### Dialog: Policy form (create and edit)
- [ ] Fields. Source: `L/pages/policies/PolicyFormDialog.tsx`, `L/lib/slug.ts`, `L/components/PolicyTypeSelect.tsx`,
  `L/config/policyTypes.ts`.
  - `title`: required.
  - `slug`: required, lowercase letters, numbers and dashes. While the policy is new and the slug has not been
    touched, typing a title fills the slug (`slugify`).
  - `policy_type`: a freeSolo grouped Autocomplete. The generic groups are Platform & Legal, Money, Community &
    Safety, Partners and Data & Operations. Drop the Duncit-only types (see Gaps).
  - `sort_order`: a number.
  - `is_active`: a switch.
  - `content`: rich text.
- [ ] **PolicyNotifyField**, in edit mode only. Source: `L/pages/policies/PolicyNotifyField.tsx`.
  - A checkbox "tell people who accepted it". It is disabled when the live recipient count
    (`policyNotifyRecipientCount`) is 0.
  - The recipient count is shown as text, with a hint.
  - It shows "last sent {when} to {people}".
  - A summary textarea appears only when the box is ticked.

### Dialog: Wording history (`PolicyVersionsDialog`)
- [ ] Title "Wording history · {title}". Source: `L/pages/policies/PolicyVersionsDialog.tsx`, `I/legal.ts`.
  - Versions are listed newest first, each with a "Version N" chip; the current one is marked "In force now".
  - Each row shows the title, when it was edited and "Edited by".
  - Each row shows `content_hash` in monospace.
  - "Read" expands the wording inline. If a version has no wording, the text is "This version has no content."
  - If there are no earlier versions, the text is "No wording history yet — this is the original."

### Server behaviour
- [ ] **Model.** Source: `S/content/policy/policy.model.ts`.
  - `policy_no` is `POL-`. `slug` is unique and lowercase.
  - Other fields: `title`, `policy_type`, `content`, `updated_by`, `is_active`,
    `requires_signup_acceptance` (default true) and `sort_order`.
  - `versions[]` holds title, slug, policy_type, content, content_hash and updated_by.
  - The last notice is recorded in `last_notified_at`, `last_notified_count` and `last_notified_hash`.
- [ ] **Computed values:** `version_count` is the number of stored versions plus 1. `content_hash` is the sha256 of
  the content. Source: `S/content/policy/policy.service.ts`.
- [ ] **Update.**
  - Every update stores a snapshot that keeps the previous author, up to 50 versions.
  - The slug must match `^[a-z0-9]+(?:-[a-z0-9]+)*$`, and a duplicate is a CONFLICT.
  - `getBySlug` also resolves old slugs.
  - Source: `S/content/policy/policy.service.ts`.
- [ ] **Notify.** Source: `S/content/policy/policy.notify.ts`, `S/content/policy/policy.service.ts`.
  - A notice goes out only when the wording changed and `notify_accepted_users` is set.
  - The recipients are the distinct user ids in the acceptances, without deleted accounts.
  - Emails go through `sendPolicyUpdatedEmail` in batches of 20. They link to `{websiteUrl}/policy/{slug}`, and the
    summary defaults to "—".
  - Sending records `last_notified_*`.
- [ ] `notifyPolicyAcceptedUsers(id, summary)` sends the same notice without an edit and returns how many accounts
  it reached. Source: `S/content/policy/policy.schema.ts`.
- [ ] `deletePolicy` is a hard delete of the policy and its wording history, and the acceptances stay. Source:
  `S/content/policy/policy.service.ts`.
- [ ] **Public reads:**
  - `publicPolicies` (active only) and `policyBySlug`.
  - `policyPdfBase64(slug)`, a downloadable PDF.
  - Source: `S/content/policy/policy.schema.ts`.

### MCP
- Duncit tools:
  - Reads: `legal_policies`, `legal_policies_table`, `legal_policy`, `legal_policy_versions`,
    `legal_policy_notify_recipient_count`, `legal_policy_by_slug`, `legal_public_policies`
  - Writes: `legal_create_policy`, `legal_update_policy`
  - Destructive: `legal_delete_policy`, `legal_backfill_policy_ids`
  - `legal_notify_policy_accepted_users` (outward)
- dashapp tools needed:
  - Writes: `create_policy`, `edit_policy` (with `notify` and `summary`)
  - Destructive: `delete_policy`
  - Reads: `policy_versions`, `policy_reach`
  - `notify_policy` (outward; ask first)
  - Reads: `list_records` on `policies` and `policy-versions`

### Gaps (dashapp vs Duncit)
- **Server:**
  - There is no delete route for policies.
  - There is no public policy read: neither a published list nor a by-slug read that also resolves old slugs.
  - There is no policy PDF.
- **Notice emails:**
  - The email is the bare summary. It has no template and no link to the policy page.
  - The send is not batched.
  - Deleted or erased people are not excluded.
- **Form:**
  - `policyType` is free text, with no grouped type picker. Drop these Duncit types: Backout, Host, Venue and Club
    Policy.
  - Content is not rich text.
- **List:** it has no Wordings or Sort columns and no per-row History, Send notice, Edit or Delete icons.

---

## 6. Partner consent form (`partner-consent`)

**Duncit routes:** `/brand-consent`.

**Sources:**
- Pages: `L/pages/brand-consent/BrandConsentPage.tsx` and
  `L/pages/brand-consent/brand-consent-form/{brand-consent.form,brand-consent.types,index}.tsx` (3 components)
- Server: `S/content/policy/*` and `S/content/policyAcceptance/policyAcceptance.service.ts` (`recordBrandConsent`)
- `U/` exports `BRAND_CONSENT_POLICY_SLUG='brand-partner-consent'`

**dashapp today:**
- Custom section `consents` is `Consents` in `portals/legal/web/src/Policies.tsx`. It is a list of consent-form
  policies, with "Record consent" (method `consent`) and `check_consent` in `server/src/rules.rs`.
- **Status: shallow.**

### Screen: Partner consent
- [ ] The page edits one policy with a fixed slug. On create, the server-side defaults are:
  - `policy_type` 'Brand & Seller Policy'
  - `requires_signup_acceptance=false`
  - `sort_order=999`
  - Source: `L/pages/brand-consent/BrandConsentPage.tsx`.
- [ ] Form (zod):
  - `title`: required, at most 160 characters.
  - `content`: rich text, with at least 20 characters of plain text.
  - `is_active`: default false. The labels are "Published — partners see and sign this" and "Unpublished…".
  - Source: `L/pages/brand-consent/brand-consent-form/brand-consent.form.tsx`, `brand-consent.types.tsx`.
- [ ] A warning Alert says that rewording forces partners to sign again. An info Alert shows when the consent has
  not been created yet. "Last updated" is shown. Save stays disabled until the form is dirty. Source:
  `L/pages/brand-consent/BrandConsentPage.tsx`, `I/legal.ts` (`legal.brandConsent.*`).

### Server behaviour
- [ ] `recordBrandConsent` writes an acceptance with method BRAND_CONSENT and surface PORTAL against the current
  content hash, when a partner signs the consent during onboarding. Source:
  `S/content/policyAcceptance/policyAcceptance.service.ts` (line 295).
- [ ] Rewording changes the content hash, so every partner's earlier acceptance is stale and they must accept
  again. Source: `S/content/policyAcceptance/policyAcceptance.service.ts` (`myPendingPolicies`).

### MCP
- Duncit tools: those of group 5, on the fixed slug (`legal_policy_by_slug`, `legal_update_policy`).
- dashapp tools needed: `create_policy` and `edit_policy` with the consent category, and
  `record_acceptance(method=consent)`.

### Gaps (dashapp vs Duncit)
- There is no single fixed consent form page with a dirty-state save, a "Published — partners see and sign this"
  switch, the re-sign warning and "Last updated". dashapp instead lists many consent forms; keep the list but add the
  single-form view for the partner consent.
- There is no public or partner-facing "sign the consent" intake, so only staff can record a consent.
- **Dropped:** the Duncit `ecommBrand` onboarding hook (brand and seller partners are Duncit-only). The fixed-slug
  consent itself is generic.

---

## 7. Policy acceptance log (`acceptance-log`)

**Duncit routes:** `/policy-acceptance-logs`.

**Sources:**
- Pages: `L/pages/policy-acceptance-logs-page/{PolicyAcceptanceLogsPage,PolicyAcceptanceLogsTable,columns,index}.tsx`
- Detail: `L/pages/policy-acceptance-logs-page/detail/{AcceptanceDetailDialog,AcceptanceFacts,AccountPanel,PolicyPanel,VersionHistoryList,AcceptanceTrailList,WordingDialog}.tsx`
- That is 10 components.
- `L/graphql/policyAcceptance.ts`, `I/policy-acceptance.ts`
- Server: `S/content/policyAcceptance/policyAcceptance.{schema,resolver,service,model}.ts`

**dashapp today:**
- Custom section `acceptance-log` is `portals/legal/web/src/AcceptanceLog.tsx` (174 lines). It renders a
  `LogView` with:
  - tabs on `method`
  - a filter on `surface`
  - the columns email, name, policy, method, surface and acceptedAt
- It has a "Record acceptance" form and an `AcceptanceDetailDialog` with a current-or-stale Alert, "Policy history"
  and "Still to accept".
- Routes: `POST acceptances` and `GET acceptances/{id}/detail`.
- **Status: shallow.**

### Screen: Acceptance log (read-only)
- [ ] Columns. Source: `L/pages/policy-acceptance-logs-page/columns.tsx` (lines 60–113).
  - **When** (`accepted_at`)
  - **Person** (`user_name`, not sortable)
  - **Email** (`user_email`, not sortable)
  - **Policy** (`policy_title`)
  - **Policy no.**
  - **Accepted via**: an enum of SIGNUP_FORM, GOOGLE_SIGNUP, APPLE_SIGNUP, ACCOUNT and BRAND_CONSENT
  - **Surface**: an enum of MWEB, APP, PORTAL, WEBSITE and UNKNOWN
- [ ] Default sort `accepted_at` descending. Row click opens the detail. Source:
  `L/pages/policy-acceptance-logs-page/PolicyAcceptanceLogsTable.tsx`.
- [ ] Search: "Search by name, email, policy or policy number". It matches policy_no, slug and title on the server,
  and name and email are joined in after paging. Empty text: "Nobody has accepted a policy yet." Source:
  `I/policy-acceptance.ts`, `S/content/policyAcceptance/policyAcceptance.service.ts`.
- [ ] Filters include `content_hash`, so you can see who accepted one exact wording. Source:
  `S/content/policyAcceptance/policyAcceptance.service.ts`.

### Dialog: Acceptance detail
- [ ] **"This acceptance":** accepted at, method, surface, when the policy was last edited, record ID, and the
  content hash with a hint. Source: `L/pages/policy-acceptance-logs-page/detail/AcceptanceFacts.tsx`.
- [ ] **"The person":** read live from the account. Warning Alerts show when the account has been deleted or erased.
  Source: `L/pages/policy-acceptance-logs-page/detail/AccountPanel.tsx`.
- [ ] **"The policy":** title, number, slug, type, active chip, wordings count and last edited. An Alert says whether
  they accepted the current wording or a stale one, by comparing hashes. Source:
  `L/pages/policy-acceptance-logs-page/detail/PolicyPanel.tsx`.
- [ ] **"Wording history":** chips "In force now" and "They accepted this", with a `versionMissing` info line.
  "Read" opens a `WordingDialog`, whose empty text is "This version has no content.". Source:
  `L/pages/policy-acceptance-logs-page/detail/{VersionHistoryList,WordingDialog}.tsx`.
- [ ] **"Their trail through this policy":** every acceptance by this person of this policy, oldest first. Source:
  `L/pages/policy-acceptance-logs-page/detail/AcceptanceTrailList.tsx`.
- [ ] **"Everything else they have accepted":** capped at 50, with a footnote. Source:
  `L/pages/policy-acceptance-logs-page/detail/AcceptanceDetailDialog.tsx`.

### Server behaviour
- [ ] Acceptances are append-only. They are upserted on (user_id, policy_id, content_hash), and policy_no, slug and
  title are copied onto the row. Source: `S/content/policyAcceptance/policyAcceptance.model.ts`, `.service.ts`.
- [ ] **Intake and gate.** Source: `S/content/policyAcceptance/policyAcceptance.{schema,service}.ts`.
  - `signupPolicies` (public) lists the policies a new account must accept.
  - `myPendingPolicies` lists those not accepted at the current hash.
  - `acceptPolicies(policy_ids, surface)` records them with method ACCOUNT.
  - `assertPoliciesAccepted` is the signup gate. It returns `missing_policy_ids`.
- [ ] `recordSignupAcceptance` sends a receipt email through `sendPolicyAcceptanceEmail`, linking to
  `{websiteUrl}/policies`. Source: `S/content/policyAcceptance/policyAcceptance.service.ts`.
- [ ] Reads are allowed for the legal roles and LOGS_READER. Source:
  `S/content/policyAcceptance/policyAcceptance.resolver.ts`.

### MCP
- Duncit tools:
  - Reads: `legal_policy_acceptances_table`, `legal_policy_acceptance_detail`, `legal_my_pending_policies`
  - Write: `legal_accept_policies`
  - `signupPolicies` is denied (the word `signup`).
- dashapp tools needed:
  - `record_acceptance` (write)
  - `acceptance_detail` (read)
  - `pending_policies(email)` (read)
  - `list_records` on `acceptances`

### Gaps (dashapp vs Duncit)
- **Detail dialog:**
  - There is no live person panel (deleted or erased account). In dashapp it must read the person from the org
    members or the CRM contact.
  - It has no trail-through-this-policy list.
  - It has no "Everything else they have accepted (50)" section.
  - It shows no content hash or record ID.
- **List:** it has no Policy no. column, no sortable columns, and no `contentHash` filter.
- **Intake:**
  - There is no public or embedded intake for client apps: no published-policies list, no pending-for-email
    check, no accept, and no signup gate.
  - No receipt email is sent.
- **Dropped:** the GOOGLE_SIGNUP and APPLE_SIGNUP split collapses into dashapp's `social-signup`. MWEB becomes
  `mobile-web`.

---

## 8. Grievance tickets (`grievances`)

**Duncit routes:** `/grievance/tickets`.

**Sources:**
- Pages: `L/pages/grievance/{GrievanceTicketsPage,GrievanceTicketsTable,GrievanceDetailDialog,GrievanceFactRow}.tsx`
  (4 components)
- `L/graphql/grievance.ts`, `U/grievance.ts`
- Server: `S/content/grievance/{grievance.schema,grievance.resolver,grievance.service,grievance.email,grievanceTicket.model}.ts`

**dashapp today:**
- Custom section `grievances` is `portals/legal/web/src/Grievances.tsx` (146 lines). It renders a `LogView` with:
  - tabs on `status`
  - a filter on `raisedVia`
  - the columns subject, grievanceNo, name, email, raisedVia and status
- It has a "Log grievance" form and a `GrievanceDetail` dialog with "Update status".
- Routes: `POST grievances` (signed-in org members only) and `POST grievances/{id}/status`, using `check_grievance`,
  `closed_at` and `clip_resolution`.
- **Status: shallow.**

### Screen: Grievance tickets
- [ ] Columns. Source: `L/pages/grievance/GrievanceTicketsTable.tsx` (lines 83–130).
  - **Grievance ID** (`grievance_no`)
  - **Subject**
  - **Support ticket**: when blank it shows "None — support was never contacted"
  - **Name**, **Email**, **Phone**
  - **Status**: an enum chip. RECEIVED is the default colour, IN_REVIEW info, RESOLVED success and REJECTED error.
  - **Source**: an enum of APP, WEBSITE, PORTAL and EMAIL
  - **Received** (`created_at`)
  - **Actions**: Open
- [ ] Default sort `created_at` descending. Search: "Search grievance ID, name, email or subject". It searches
  grievance_no, name, email, phone, support_ticket_ref, subject and description. Empty text: "No grievances raised
  yet." Source: `L/pages/grievance/GrievanceTicketsTable.tsx`, `S/content/grievance/grievance.service.ts`
  (`GRIEVANCE_TABLE_CONFIG`), `I/legal.ts`.

### Dialog: Grievance detail
- [ ] Read-only facts: name, email, phone, address, support ticket, received, closed (`resolved_at`) and handled by.
  Then the subject and "What they told us" (the description). Source:
  `L/pages/grievance/{GrievanceDetailDialog,GrievanceFactRow}.tsx`.
- [ ] An editable status select and a resolution note, with the helper "Internal — …". The Apply button sends
  `updateGrievanceStatus`. Source: `L/pages/grievance/GrievanceDetailDialog.tsx`.

### Server behaviour
- [ ] **Model.** Source: `S/content/grievance/grievanceTicket.model.ts`, `U/grievance.ts`.
  - `grievance_no` is `GRV-000001`, never reused.
  - `user_id` is null for a visitor who is not signed in.
  - `source`, default APP.
  - `name` (≤120), `email` (≤200, lowercase), `phone` (≤30, blank when the grievance arrived by email).
  - `address` (≤500, optional).
  - `support_ticket_ref` (≤60; blank means support was never contacted, which is the ground for rejecting it).
  - `subject` (≤200), `description` (≤5000).
  - `status`, `resolution` (≤5000), `resolved_at`, `handled_by`.
  - Index: (status, created_at).
- [ ] **Submit** (public, needs a human check).
  - The validation names the field it failed on.
  - Email is checked for length (≤254) before the regex. Phone may contain only `[\d\s+()-]` and must have 7–15
    digits.
  - An unknown source becomes APP.
  - It records the account when one is signed in.
  - Source: `S/content/grievance/grievance.service.ts` (`cleanSubmission`), `grievance.resolver.ts`
    (`requireHuman`).
- [ ] **Submit side effects.** Source: `S/content/grievance/grievance.{service,email}.ts`.
  - The acknowledgement email (`grievance-received`) has the subject "GRV-… — {appName}". It includes the name,
    number, subject, description and an officer block ("name · email · phone · address", built from the fields
    that are filled in).
  - It is best-effort: a failure is logged and never fails the submit.
  - A staff alert goes to the LEGAL desk: "New grievance: GRV-…".
- [ ] **Status change.**
  - Any status can move to any other.
  - `resolved_at` is stamped the first time the grievance reaches RESOLVED or REJECTED, and cleared on reopen.
  - `handled_by` is the actor, and the resolution is clipped to 5000 characters.
  - Source: `S/content/grievance/grievance.service.ts` (`updateStatus`).
- [ ] **Status emails.**
  - Only a real move sends one: `grievance-in-review`, `grievance-resolved` or `grievance-rejected`.
  - The subject is the grievance number. The resolution is included, or "—".
  - RECEIVED sends nothing (the acknowledgement already covered it).
  - Source: `S/content/grievance/grievance.email.ts` (`STATUS_TEMPLATES`).
- [ ] `grievanceStats` gives the total and the count by status, with every status present. Source:
  `S/content/grievance/grievance.service.ts` (`stats`).
- [ ] The source EMAIL means the grievance came in through a connected mailbox (Mail Automation). Source:
  `S/content/grievance/grievanceTicket.model.ts`.

### MCP
- Duncit tools:
  - Reads: `legal_grievance_tickets_table`, `legal_grievance_ticket`, `legal_grievance_stats`
  - Writes: `legal_submit_grievance`, `legal_update_grievance_status`
  - Destructive: `legal_backfill_grievance_ids`
- dashapp tools needed:
  - Writes: `log_grievance`, `set_grievance_status` (outward when the status moves)
  - Reads: `grievance_stats`, `list_records`/`get_record` on `grievances`

### Gaps (dashapp vs Duncit)
- There is no public intake route with a human check. Today only a signed-in org member can file.
- No acknowledgement email with the officer block is sent, and no status-move emails. A Communications reaction on
  `legal.grievances.*`, or an extension-queued notice, is needed.
- No staff alert reaches the legal desk.
- The list has no Phone, Support ticket or Received columns, and no "None — support was never contacted" display.
- There is no mailbox intake (source `email`). It needs a Communications inbound-mail reaction.

---

## 9. Grievance officer (`grievance-officer`)

**Duncit routes:** `/grievance/info`.

**Sources:**
- Pages: `L/pages/grievance/GrievanceInfoPage.tsx` and
  `L/pages/grievance/grievance-officer-form/{grievance-officer.form,grievance-officer.types,index}.tsx` (3 components)
- Server: `S/content/grievance/{grievanceOfficer.model,grievance.service}.ts`

**dashapp today:**
- Custom section `grievance-officer` is `portals/legal/web/src/GrievanceOfficer.tsx` (83 lines), with
  `GET/PUT /api/o/{org}/legal/grievance-officer` and `check_officer`.
- **Status: shallow.** The page exists, but the published (public) read is missing.

### Screen: Grievance officer
- [ ] Form fields. Source: `L/pages/grievance/grievance-officer-form/grievance-officer.types.tsx`, `U/grievance.ts`.
  - `name`: required, at most 120 characters.
  - `email`: required, at most 200 characters, EMAIL regex.
  - `phone`: required, at most 30 characters, `PHONE_INTL_PLUS` after stripping spaces, parentheses and dashes.
  - `address`: optional, at most 500 characters.
- [ ] A warning shows while the officer is not published. Save stays disabled until the form is dirty. "Last
  updated" is shown. Source: `L/pages/grievance/GrievanceInfoPage.tsx`.

### Server behaviour
- [ ] A singleton row with `key='default'`. Name, email and phone are required on save. A half-filled officer is
  refused, because it would look answered. Source: `S/content/grievance/grievanceOfficer.model.ts`,
  `grievance.service.ts` (`saveOfficer`).
- [ ] `grievanceOfficer` is public. The app, the website and the acknowledgement email all quote this one record.
  Source: `S/content/grievance/grievance.resolver.ts`.

### MCP
- Duncit tools: `legal_grievance_officer` (read), `legal_save_grievance_officer` (write).
- dashapp tools needed: `get_grievance_officer` and `save_grievance_officer`.

### Gaps (dashapp vs Duncit)
- There is no public `GET` for the published officer, for the website or apps.
- The page has no "Last updated" and does not keep Save disabled until something changes.
- The officer block is not used in any email.

---

## 10. Account appeals (`appeals`)

**Duncit routes:** `/account-health-appeals`.

**Sources:**
- Pages: `L/pages/health-appeals/{index,HealthAppealsTable,HealthAppealRowActions,HealthAppealDecisionDialog}.tsx`
  and `L/pages/health-appeals/appeal-decision-form/{appeal-decision.form,appeal-decision.types,index}.tsx`
  (5 components)
- `L/graphql/healthAppeals.ts`, `I/health-appeal.ts`, `U/health-appeal.ts`
- Server: `S/access/accountHealth/healthAppeal.{schema,resolver,service,model,notify}.ts`

**dashapp today:**
- Custom section `appeals` is `portals/legal/web/src/Appeals.tsx` (180 lines). It renders a `LogView` with:
  - tabs on `status`
  - filters on `action` and `accountType`
  - the columns subject, appealNo, appellantEmail, action, points, reason and status
- It has a "Log appeal" form, `AppealDetail`, and a `DecisionDialog` with Accept and Deny radio buttons.
- Routes: `POST appeals` and `POST appeals/{id}/decide` (decide once, and a version conflict answers
  "already decided").
- **Status: shallow.**

### Screen: Appeals
- [ ] Columns. Source: `L/pages/health-appeals/HealthAppealsTable.tsx` (lines 71–120).
  - **Appeal ID** (`appeal_no`)
  - **Account**: the label, with the type under it
  - **Type**: a hidden enum
  - **Deduction** (`delta`)
  - **Deducted for** (`remark`)
  - **Appeal reason**: an enum
  - **What they said** (`message`)
  - **Appealed by**
  - **Status**: PENDING is amber, ACCEPTED green, DENIED the default colour
  - **Submitted**
  - **Decided by**
  - **Actions**
- [ ] Default sort `created_at` descending. Search: "Search appeal ID, account, deduction or message". It searches
  appeal_no, subject_label, remark and message. Empty text: "No appeals yet." Source:
  `L/pages/health-appeals/HealthAppealsTable.tsx`, `I/health-appeal.ts`,
  `S/access/accountHealth/healthAppeal.service.ts` (`APPEAL_TABLE_CONFIG`).
- [ ] Row actions Accept and Deny are both disabled once the appeal is decided. Source:
  `L/pages/health-appeals/HealthAppealRowActions.tsx`.

### Dialog: Decision
- [ ] An Alert (info for accept, warning for deny), the appeal facts, and a note of at most 1000 characters. The
  note is required on deny. Source: `L/pages/health-appeals/HealthAppealDecisionDialog.tsx`,
  `L/pages/health-appeals/appeal-decision-form/*`.

### Server behaviour
- [ ] **Filing** (`appealHealthAdjustment`). Source: `S/access/accountHealth/healthAppeal.service.ts` (`submit`).
  - Only the person the action hit may file, and only against a deduction (delta < 0) that has not been waived.
  - Only one appeal per action, enforced by a unique index on `adjustment_id`. A denial is final.
  - Someone else's action answers NOT_FOUND.
  - The reason is WONT_HAPPEN_AGAIN or INCORRECT. The message is required, at most 1000 characters.
  - A staff alert goes to the LEGAL desk.
- [ ] **Decide.** Source: `S/access/accountHealth/healthAppeal.service.ts` (`claimDecision`, `accept`, `deny`).
  - The decision is an atomic claim on the PENDING status, so two reviewers cannot both decide; the loser gets
    CONFLICT "This appeal has already been decided".
  - Accept waives the deduction. If the waive fails, the claim is rolled back to PENDING.
  - Deny requires a note ("Say why the appeal is denied").
- [ ] **Telling the appellant.** Source: `S/access/accountHealth/healthAppeal.notify.ts`.
  - In-app notification with push: "Appeal accepted" / "Appeal not accepted".
  - Email: `health-appeal-accepted` or `health-appeal-denied`, with the appeal number, the points, the remark, the
    new score and the note.
  - It never undoes the verdict.

### MCP
- Duncit tools:
  - `legal_health_appeals_table` (read)
  - `legal_appeal_health_adjustment` (write, member)
  - `legal_accept_health_appeal` (write)
  - `legal_deny_health_appeal` (write)
- dashapp tools needed: `log_appeal`, `decide_appeal` (accept or deny with a note; outward), and `list_records` on
  `appeals`.

### Gaps (dashapp vs Duncit)
- The appellant is not told: there is no email and no in-app notice on a decision.
- There is no self-service intake for the affected person, and no one-appeal-per-action rule keyed on the source
  action.
- Accepting has no effect, because nothing in dashapp reverses the original action. Emit the decision and let the
  owning portal react (for example `legal.appeals.updated` with status `accepted`).
- No staff alert is sent.
- The list has no Remark, Message, Submitted or Decided-by columns, and no per-row Accept and Deny.
- **Dropped:** the VENUE subject type, the venue health path `/venues/{id}/health`, and the "x/100 health score"
  wording, which is tied to Duncit account health. Keep a generic "points" or "action" field.

---

## 11. UGC monitoring: reported content (`ugc-reports`)

**Duncit routes:** `/ugc-monitoring` (tab `reported`, kept in the URL).

**Sources:**
- Pages: `L/pages/ugc-monitoring/index.tsx` and
  `L/pages/ugc-monitoring/reported/{ReportedContentTab,ReportedContentTable,ReportRowActions,ReportDetailDialog,ReportDecisionDialog,ReportMailDialog,ReportPreview,ReportFact,ReportHistory}.tsx`
- `L/pages/ugc-monitoring/reported/contentState.ts`
- Mail form: `L/pages/ugc-monitoring/reported/report-mail-form/{report-mail.form,report-mail.types,index}.tsx`
- That is 12 components.
- `L/graphql/reports.ts`, `I/content-report.ts`, `U/content-report.ts`
- Server: `S/content/report/{report.schema,report.resolver,report.service,report.email,report.pending,report.whatsapp,contentReport.model}.ts`

**dashapp today:** none. No module, page, route or MCP tool exists. **Status: missing.**

### Screen: UGC Monitoring tabs
- [ ] Three tabs: Reported, Blocked accounts and Settings. The tab is kept in the URL (`?tab=`). Source:
  `L/pages/ugc-monitoring/index.tsx`.

### Screen: Reported content table
- [ ] Columns. Source: `L/pages/ugc-monitoring/reported/ReportedContentTable.tsx` (lines 94–171),
  `L/pages/ugc-monitoring/reported/contentState.ts`.
  - **Report ID** (`report_no`)
  - **Reported**: an enum of `target_type` with a thumbnail of `target_preview_url` and `target_caption`
  - **Reason**: an enum whose options come from the report categories
  - **Reported by**, **Posted by**
  - **Reports** (`report_count`): the number of distinct people
  - **Content**: Live / Taken down / No longer available
  - **Status**: RECEIVED, IN_REVIEW, ACTIONED or DISMISSED
  - **Received**
  - **Actions**
- [ ] Default sort `created_at` descending. Search: "Search report ID, caption or description". Empty text: "Nobody
  has reported anything yet." Filters: report_no, target_type, reason, status and dates. Source: `I/content-report.ts`,
  `S/content/report/report.service.ts` (`REPORT_TABLE_CONFIG`).
- [ ] Row actions. Source: `L/pages/ugc-monitoring/reported/ReportRowActions.tsx`, `U/content-report.ts`.
  - **Open**.
  - **Take down**: only for a target type that can be removed, and only while the content is live
    (`canTakeDownReport`).
  - **Looks good**: not when the content was removed or the report dismissed (`canMarkReportOk`).
  - **Mail reporter** and **Mail owner**.

### Dialog: Report detail
- [ ] It shows:
  - the content-state chip and the report count
  - the action buttons
  - the preview (an image or video from the snapshot)
  - the reason and details
  - a status select and a resolution field
  - the activity history, newest first. Its actions are TAKEN_DOWN, LOOKS_GOOD, MAIL_REPORTER, MAIL_OWNER and
    STATUS_CHANGED, each with who, when and the note.
  - Source: `L/pages/ugc-monitoring/reported/{ReportDetailDialog,ReportPreview,ReportFact,ReportHistory}.tsx`.
- [ ] **Decision dialog** (take down or looks good) takes a note of at most 5000 characters. Source:
  `L/pages/ugc-monitoring/reported/ReportDecisionDialog.tsx`.
- [ ] **Mail dialog** takes a subject (≤150) and a message (≤5000). The address is never shown; the server reads it
  from the account. Source: `L/pages/ugc-monitoring/reported/ReportMailDialog.tsx`, `report-mail-form/*`.

### Server behaviour
- [ ] **Model.** Source: `S/content/report/contentReport.model.ts`.
  - `report_no` is `RPT-`, never reused.
  - `target_type`, `target_id` and `target_owner_id`.
  - A snapshot taken at report time: `target_preview_url` and `target_caption`.
  - `reason` (a category key), `details` (≤2000), `reporter_id`.
  - `status`, `resolution`, `resolved_at`, `handled_by`, `target_removed_at`.
  - `history[]` of {action, by, at, note}.
  - `is_open`, with a partial unique index on (reporter, type, target, is_open).
- [ ] **Filing.** Source: `S/content/report/report.service.ts` (`submit`), `report.pending.ts`.
  - A person cannot report their own content.
  - A repeat by the same reporter while their earlier report is still open is refused with
    REPORT_ALREADY_PENDING; the index enforces this against races.
  - The category must be active. When the category requires details, the details are required.
- [ ] **Filing side effects.** Source: `S/content/report/report.{service,email,whatsapp}.ts`.
  - The reporter receives the email `content-report-received` with the reference, and the WhatsApp message
    `USER_REPORT_RECEIVED`.
  - The LEGAL desk receives a staff alert.
- [ ] **Computed values.** Source: `S/content/report/report.service.ts` (`contextFor`).
  - `report_count` is the number of distinct reporters per target, not the number of rows.
  - `target_live` comes from the content's live state.
  - `reason_label` is the category's current label.
- [ ] **Manual status.** A change logs STATUS_CHANGED. `resolved_at` is stamped on ACTIONED or DISMISSED and cleared
  on reopen. Reopening is refused with CONFLICT when the same person has a newer open report. Source:
  `S/content/report/report.service.ts` (`updateStatus`).
- [ ] **Take down.** Source: `S/content/report/report.service.ts` (`takeDown`, `closeTarget`).
  - The content is removed first. It is refused if the content is already gone, or if that target type cannot be
    removed from here.
  - Then every open report on the same target closes as ACTIONED with TAKEN_DOWN, and `target_removed_at` is set
    on every sibling report.
  - Emails: `content-report-actioned` to each reporter, and `content-removed-owner` to the owner.
- [ ] **Looks good.** It is refused if the content was taken down. It closes every open sibling report as
  DISMISSED with LOOKS_GOOD and emails `content-report-dismissed` to the reporters. The owner is not told. Source:
  `S/content/report/report.service.ts` (`markOk`).
- [ ] **Mail.**
  - The address is read from the account, so the reviewer cannot choose it.
  - The body is HTML-escaped, with line breaks kept.
  - A send that fails returns the reason as an error.
  - It logs MAIL_REPORTER or MAIL_OWNER with the subject and the body.
  - Source: `S/content/report/report.{service,email}.ts` (`sendMail`, `sendContentReportMessage`).
- [ ] `contentReportStats` gives the total and the count by status. Source: `S/content/report/report.service.ts`.

### MCP
- Duncit tools (`moderation_*`, lent to the legal connector):
  - Reads: `moderation_content_reports_table`, `moderation_content_report`, `moderation_content_report_stats`
  - Writes: `moderation_update_content_report_status`, `moderation_mark_reported_content_ok`
  - Need `mcp_confirm`: `moderation_take_down_reported_content`, `moderation_send_content_report_mail`
  - Member-facing: `moderation_my_open_report`, `moderation_report_post`, `moderation_report_profile`,
    `moderation_report_chat_message`, `moderation_report_tutorial`
- dashapp tools needed:
  - `file_report` (write)
  - `set_report_status` (write)
  - `take_down_report` (ask first; outward)
  - `mark_report_ok` (write; outward)
  - `mail_report_party` (ask first; outward)
  - `report_stats` (read)
  - `list_records`/`get_record` on `reports`

### Gaps (dashapp vs Duncit)
- Everything in this group is missing. It needs:
  - A `reports` module. Generic target types: post, comment, profile, message, product, media and other.
  - A `report-actions` history, or a JSON history field.
  - Extension routes for file, status, take-down, looks-good and mail.
  - A public or app intake.
  - Communications reactions for the four notice emails.
  - A custom page with three tabs.
- Take-down has to work across portals. dashapp does not own the content, so the extension marks the content
  removed and emits `legal.reports.taken-down`, and the owning portal (website, marketing, support) reacts.
- **Dropped:**
  - the POD and CLUB target types, and `club_id`
  - the Duncit-specific snapshot builders (`postService.reportSnapshot`, `report.profile.ts`, `report.message.ts`
    and `report.tutorial.ts`)

---

## 12. UGC monitoring: blocked accounts (`ugc-blocks`)

**Duncit routes:** `/ugc-monitoring` (tab `blocked`).

**Sources:**
- `L/pages/ugc-monitoring/blocked/BlockedAccountsTab.tsx` (1 component), `L/graphql/blocks.ts`,
  `I/content-report.ts`
- Server: `S/access/block/{block.schema,block.resolver,block.service,block.notify,userBlock.model}.ts`

**dashapp today:** none. **Status: missing.**

### Screen: Blocked accounts (read-only)
- [ ] Columns: **Blocked by**, **Blocked account**, **Status** (Blocked / Unblocked), **Blocked on** and
  **Unblocked on**. Default sort `blocked_at` descending. Source:
  `L/pages/ugc-monitoring/blocked/BlockedAccountsTab.tsx` (lines 38–89).
- [ ] Search: "Search by name or @handle". It matches either person, and is capped at 200 matched accounts. Empty
  text: "Nobody has blocked anyone yet." Source: `I/content-report.ts`, `S/access/block/block.service.ts`
  (`involvingMembersMatching`).

### Server behaviour
- [ ] **Block** (member action). Source: `S/access/block/block.service.ts`, `block.notify.ts`.
  - It is idempotent, and a person cannot block themselves.
  - It cuts every follow tie in both directions.
  - The blocker gets a confirmation; the blocked person is never told.
  - The LEGAL desk gets a staff alert ("A member blocked an account").
- [ ] **Unblock** is idempotent and keeps the row as the record. Follows are not restored. Source:
  `S/access/block/block.service.ts`.

### MCP
- Duncit tools: `account_user_blocks_table` (lent to legal), `account_block_user`, `account_unblock_user`.
- dashapp tools needed: `record_block` and `lift_block` (app intake), plus `list_records` on `blocks`.

### Gaps (dashapp vs Duncit)
- There is no `blocks` module and no intake. It only matters for orgs that run a member app; keep it as an optional
  module.
- **Dropped:** follow-tie severing, which depends on a Duncit social graph.

---

## 13. UGC monitoring: report categories (`ugc-categories`)

**Duncit routes:** `/ugc-monitoring` (tab `settings`).

**Sources:**
- Pages: `L/pages/ugc-monitoring/settings/{ReportSettingsTab,ReportCategoriesTable,ReportCategoryDialog}.tsx` and
  `L/pages/ugc-monitoring/settings/report-category-form/{report-category.form,report-category.types,index}.tsx`
  (4 components)
- Server: `S/content/report/{reportCategory.model,reportCategory.service}.ts`

**dashapp today:** none. **Status: missing.**

### Screen: Report categories
- [ ] Columns. Source: `L/pages/ugc-monitoring/settings/ReportCategoriesTable.tsx` (lines 57–106).
  - **Order** (`sort_order`)
  - **Category**: the label, with the description under it
  - **Description from reporter**: Required / Optional
  - **Shown in app**: an active chip
  - **Updated**
  - Edit and Delete actions
- [ ] Default sort `sort_order` ascending. Search: "Search categories". Empty text: "No report categories yet. Add
  one so people can report content." Source: `I/content-report.ts`.
- [ ] Form fields. Source: `L/pages/ugc-monitoring/settings/report-category-form/*`.
  - `label`: required, at most 80 characters.
  - `description`: at most 200 characters.
  - `sort_order`: digits, or blank to place it last.
  - `requires_details`: a switch.
  - `is_active`: a switch.

### Server behaviour
- [ ] **Key.**
  - The key is minted from the label (`COPYRIGHT_ISSUE`) and never changes; a rename only edits the label.
  - Two names that mint the same key are a CONFLICT ("A category with that name already exists").
  - A label with no letters or digits is refused.
  - Source: `S/content/report/reportCategory.service.ts` (`keyFromLabel`, `assertNameFree`).
- [ ] **Delete** is refused when any report uses the category ("Switch it off instead of deleting it"). Source:
  `S/content/report/reportCategory.service.ts` (`remove`).
- [ ] **Seed.** An empty collection only is seeded with the defaults:
  - SPAM, NUDITY, HARASSMENT, HATE, VIOLENCE, MISINFORMATION, SCAM
  - COPYRIGHT (requires details)
  - OTHER (requires details)
  - A category that was deleted is never re-seeded.
  - Source: `S/content/report/reportCategory.model.ts` (`DEFAULT_REPORT_CATEGORIES`), `reportCategory.service.ts`.
- [ ] `reportCategories`, for any signed-in person, returns the active categories in order, for the report dialog.
  Source: `S/content/report/report.resolver.ts`.

### MCP
- Duncit tools:
  - Reads: `moderation_report_categories`, `moderation_report_categories_table`
  - Writes: `moderation_create_report_category`, `moderation_update_report_category`
  - Destructive: `moderation_delete_report_category`
- dashapp tools needed:
  - `create_report_category`, `edit_report_category`
  - `delete_report_category` (destructive; refused while in use)
  - `list_records` on `report-categories`

### Gaps (dashapp vs Duncit)
- Everything here is missing: a `report-categories` module written by the extension, so it can keep the immutable
  key and enforce the delete guard. The seed list is generic.

---

## Excluded

| Duncit route or operation | Why |
|---|---|
| `/login` | Shell sign-in; dashapp SSO (`engine/src/auth.rs`) signs people into every portal. |
| `/profile` | Shell profile; dashapp's user menu and the accounts portal own it. |
| `*` (redirect to `/`) | `PortalApp` already redirects unknown paths. |
| GraphQL `reportPost`, `reportProfile`, `reportChatMessage`, `reportTutorial` | Take snapshots from Duncit posts, pod/club chats and Learnings videos; replaced by one generic `file_report` intake. |
| GraphQL `backfillLegalDocumentIds`, `backfillContractIds`, `backfillPolicyIds`, `backfillGrievanceIds` | One-time repairs of Duncit legacy data; dashapp mints numbers on create. |
| `policy.seedDefaults` (`backout-terms`) | Seeds Duncit's pod backout terms. |
| Health appeal subject type `VENUE` and `/venues/{id}/health` | Venues are Duncit-only. |
| Report target types `POD` and `CLUB`, and `club_id` | Pods and clubs are Duncit-only. |
| Policy types Host Policy, Venue Policy, Club Policy and Backout Policy | Name Duncit partner roles or the pod backout rule. |
| `ecommBrand` consent hook (`recordBrandConsent` called from brand onboarding) | Brand and seller partners are Duncit-only; the generic consent form is kept in group 6. |

## Shared building blocks needed

**Engine (`core/platform/engine/src`):**
- **PDF rendering.** Today no crate renders a PDF. Group 2 and group 4 each need a PDF: an A4 page with the brand,
  the HTML flattened to text, and a signature page. Group 5 needs a policy PDF. Finance invoices will need the
  same, so it belongs in the engine (for example `engine/src/pdf.rs`) and not in one portal.
- **A signed private download link for generated files.** MCP must never return base64. The tools `document_pdf_link`
  and `record_pdf_link` need a short-lived link, as Duncit's `uploads_download_file` gives.
- **Extension MCP tools for every legal entity.** `Extension::mcp_tools()` and `McpTool::read/write` exist in
  `engine/src/extension.rs`, but no portal uses them yet. Legal needs about 40 tools. The engine should also offer
  a confirm flag: ask-first for outward and destructive tools.
- **Public intake helpers.** `public_routes()` exists, but there is no human check or captcha and no rate-limit
  helper per form. Grievances, appeals, reports, acceptances and blocks all need an intake that works without being
  signed in to the org.
- **Desk alerts.** There is no engine way to alert the staff of one portal. Duncit's `alertStaff` (LEGAL desk) fires
  on every grievance, report, appeal and block.
- **Templated messages with attachments.** Extensions can only queue plain `notices`, which Communications copies
  as subject and body. They need a template id, template variables, links and file attachments, for the signed PDF.
- **A per-record history feed.** `/o/{org}/activity` filters only by source, type and text. Document versions,
  report history and grievance moves need a feed for one record.
- **Per-org switches and settings.** There are no feature flags, and signing methods need per-org on/off switches.

**UI (`core/platform/ui/src`):**
- **A rich-text editor and viewer.** The UI has only `longtext`. Documents, contracts, policies and consent need
  HTML content with a read-only render, plain-text extraction for Copy, and print-ready HTML.
- **A full data table.** `LogView` and `RecordTable` lack:
  - sortable headers on custom pages
  - a row-actions column, and inline cells (switches, chips with thumbnails)
  - a column chooser saved per table, and density
  - CSV and JSON export of a page or of all rows
  - date-range column filters and active filter chips
- **A record detail route.** `PortalApp` routes only `/o/:org/:section`. `/documents/:id` needs
  `/o/:org/:section/:id`, with a back header and header actions.
- **A signature pad.** Draw, type and upload live only in `portals/legal/web/src/SignDialog.tsx`. Move them to the
  UI package, with method filtering, so other portals can sign.
- **A PDF preview.** The UI needs an embedded PDF viewer with download, used by the signing Preview step and the
  Done step.
- **A timeline.** A per-record list of who did what, when and with which note, used for report history, update
  history and the acceptance trail.
- **A grouped picker.** A searchable Autocomplete grouped by category, with optional free text, for document types,
  policy types and report reasons.
- **A media preview.** An image or video thumbnail and lightbox from a URL, for reported-content snapshots.
- **A dashboard layout.** Tiles a person can drag into order, kept per user, with clickable stat tiles. The
  OverviewSection is a fixed layout today.
