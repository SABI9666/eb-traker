# EB Tracker - Developer Technical Document

## 1. Purpose

EB Tracker is a browser-based EPCM operations portal for sales, estimation, project delivery, procurement, human resources, finance, administration, and management reporting.

This document describes the technical structure of the application and provides specific implementation and API details for the **Purchase Projects and Purchase Management** modules.

Primary implementation files:

- [public/purchase-projects-patch.js](public/purchase-projects-patch.js)
- [public/purchase-management-patch.js](public/purchase-management-patch.js)
- [public/purchase-portal-navigation.js](public/purchase-portal-navigation.js)
- [public/management-hub-core.js](public/management-hub-core.js)
- [public/management-hub-patch.js](public/management-hub-patch.js)
- [public/index.html](public/index.html)

Automated coverage:

- [test/purchase-projects.cjs](test/purchase-projects.cjs)
- [test/purchase-workflow.cjs](test/purchase-workflow.cjs)

---

## 2. Runtime and Architecture

### 2.1 Runtime model

The application is a static single-page application. It does not use a package build step or a component framework.

- Browser-side HTML and CSS are maintained in `public/index.html`.
- JavaScript patches are loaded as independent IIFE scripts.
- Firebase Authentication supplies the logged-in user and ID token.
- REST APIs provide application data.
- State is stored in closure/module variables rather than Redux or another state library.
- `mainContent` in `index.html` is the common content-mounting element.

### 2.2 Script loading order

The relevant scripts are loaded by [public/index.html](public/index.html):

```html
<script src="/purchase-management-patch.js?v=purchase-projects-v3"></script>
<script src="/purchase-projects-patch.js?v=4"></script>
<script src="/purchase-portal-navigation.js?v=purchase-nav-v6"></script>
```

Script loading order is important:

1. `purchase-management-patch.js` registers `window.showPurchaseManagement()` and purchase workflow functions.
2. `purchase-projects-patch.js` registers project, project-detail, and purchase-report functions.
3. `purchase-portal-navigation.js` installs role-specific navigation behavior.
4. General application scripts then add existing menu and session integration.

The cache-busting query parameters should be changed whenever the browser may otherwise retain an old script.

### 2.3 Shared backend

The purchase modules use:

```text
https://west-epcm-backend-854824137821.us-central1.run.app
```

The base URL can be overridden at runtime with one of these window properties:

```javascript
window.API_BASE_URL
window.apiBaseUrl
window.API_BASE
```

Purchase Projects resolves requests to:

```text
<base>/api/purchase-projects
```

Purchase Management resolves requests to:

```text
<base>/api/purchases
```

The frontend fallback is a convenience only. Production configuration and authorized API behavior must be enforced by the backend.

---

## 3. Main Modules

### 3.1 Purchase Projects

File: [public/purchase-projects-patch.js](public/purchase-projects-patch.js)

Responsibilities:

- List all purchase-project records.
- Create and edit projects.
- Submit project approvals.
- Approve or reject projects as COO or Director.
- Record material, manpower, and machinery logs.
- Remove an incorrect log while preserving its history.
- Display project cost, schedule, purchase commitment, activity, and daily summaries.
- Export project and purchase reports to CSV.
- Print or generate PDF through the browser print dialog.

Public entry points:

```javascript
window.showPurchaseProjects()
window.showPurchaseReport()
window.loadPurchaseProjectOptions()
```

The module exposes its global entry points only once. The `_purchaseProjectsLoaded` guard prevents duplicate script initialization.

### 3.2 Purchase Management

File: [public/purchase-management-patch.js](public/purchase-management-patch.js)

Responsibilities:

- List purchase requests.
- Create purchase requests.
- Edit and stage approved purchase requests.
- Submit deletion requests.
- Upload quotations, purchase orders, invoices, receipts, and other documents.
- Review pending changes.
- Approve or reject COO/Director decisions.
- Track procurement stages and activity history.

Public entry point:

```javascript
window.showPurchaseManagement()
```

The module also uses `window.openPurchaseRequest(id, mode, preset)` for project-context interactions.

### 3.3 Purchase Portal Navigation

File: [public/purchase-portal-navigation.js](public/purchase-portal-navigation.js)

The navigation patch recognizes a fixed set of purchase-user email addresses and enables an isolated purchase portal mode.

In purchase portal mode:

- General management menus are hidden.
- Top-menu mode is removed.
- Only Purchase Management and Purchase Projects navigation remain active.
- A MutationObserver returns the user to the appropriate purchase screen if unrelated dashboard rendering occurs.

The email allowlist is currently client-side routing behavior only. It must not be treated as authorization.

---

## 4. Authentication and Authorization

### 4.1 Authentication

Every API request obtains the current Firebase ID token:

```javascript
const user = firebase.auth().currentUser;
const token = await user.getIdToken();

headers: {
  Authorization: "Bearer " + token
}
```

JSON mutations set `Content-Type: application/json`.

### 4.2 Roles

The frontend supports these functional role values:

| Role | Identified users / account rule | Permissions and visible access |
|---|---|---|
| `sales_monitor` | `sales.edanbrook@outlook.com` (email allowlist) | Isolated read-only Sales Analysis Report; not included in management navigation. |
| `purchase` | `anwar@edanbrook.in`, `anwar1@edanbrook.in` (email allowlist) | Isolated Purchase workspace. Creates projects and purchase requests, adds logs, requests edits/deletions/uploads, and submits them for approval. |
| `estimator` | `estimator@edanbrook.com`, `max@edanbrook.com` (email allowlist) | Estimation workflow and reports; can prepare estimation actions. |
| `coo` | `coo@edanbrook.com`, `coo2@edanbrook.com` (email allowlist and email override) | Management hub, approvals, executive monitoring, time requests, variations, Tekla reports, accounts/PO/GST/petty-cash views, design approvals and document-control reports. Can approve/reject purchase and project changes. |
| `director` | `director@edanbrook.com`, `ajit@edanbrook.com` (email allowlist and email override) | Same management access as COO, plus Director settings, allocation requests and additional allocation/deletion controls. Can approve/reject purchase and project changes. |
| `design_lead` | `muruganantham.tech@edanbrook.in`, `kathar.tech@edanbrook.in`, `aravindhan.tech@edanbrook.in`, `sathish.tech@edanbrook.in`, `rebar.lead@edanbrook.com`, `rebar.lead1@edanbrook.com` | Design Lead Portal and design-lead allocation/workflow access. |
| `designer` | Accounts with role `designer`, or email containing `.tech@` in the email-fallback path | My Tasks, My Timesheet, My Analytics and project allocations. |
| `accounts` | `accounts@edanbrook.com`, `accounts1@edanbrook.com`, `finance@edanbrook.com` (email allowlist) | Payments, subvendors, GST filing, petty cash and P.O. tracker. |
| `bdm` | Role `bdm` from Firestore or email starting/containing `.bdm@`; no fixed email allowlist | New proposals, proposals, file manager, proposal/BDM analytics, and BDM-owned edit controls. BDM Analytics and detailed BDM analytics are restricted in the UI to COO/Director. |
| `hr` | Role `hr`, email starting/containing `hr@` or `paul.a@edanbrook.com` | HR dashboard, announcements, leave approval/reports, screening and HR petty-cash/P.O./IT-procurement views. |
| `document_controller` | `iva@edanbrook.com`, `dc@edanbrook.com` (email override) | Document Controller dashboard and document-control tracker. |
| `it` | `ithelpdesk@edanbrook.com`, `ithelpdesk1@edanbrook.com` (role allowlist); `ithelpdesk@edanbrook.com` also has an email role override | IT dashboard and petty-cash access. Other non-IT/non-management users can submit IT requests; COO/Director can view the IT Department report. |

Additional role-based restrictions:

- Team-lead leave approval is granted to `kathar.tech@edanbrook.in`, `muruganantham.tech@edanbrook.in`, `aravindhan.tech@edanbrook.in`, `sathish.tech@edanbrook.in`, `meeraj.tech@edanbrook.in`, and `rebar.lead@edanbrook.com`.
- COO/Director receive document-control approvals and file analytics.
- Director-only settings and allocation-request navigation are implemented in the frontend.
- `sabin@edanbrook.com` receives the Settings navigation item by email regardless of the role stored in Firestore.
- Leave requests are hidden from HR and management roles.
- General menu permissions are route-specific and frontend-controlled; the backend must independently verify every role and resource operation.

The server-provided `role` determines UI permissions. The backend must independently verify role and resource authorization on every mutation.

### 4.3 Authorization contract

The modules include comments and guards such as:

- Authorization is enforced by `/api/purchase-projects`.
- Approved, open projects may accept purchase requests.
- Management users cannot create or remove purchase logs.
- Pending project changes require approval.

Frontend guards improve usability but are not security boundaries.

---

## 5. Purchase Projects API Contract

### 5.1 Project collection

#### List projects

```http
GET /api/purchase-projects
Authorization: Bearer <Firebase ID token>
```

Response shape:

```javascript
{
  success: true,
  role: "purchase",
  data: [/* project objects */]
}
```

#### Create project

```http
POST /api/purchase-projects
Content-Type: application/json
```

The request body contains project number, name, client, location, contract value, currency, dates, status, sales inclusion, scope, and project manager.

Creation creates an approval candidate; it does not make the initial sales value final until approved.

### 5.2 Project detail

#### Get one project

```http
GET /api/purchase-projects/:id
```

Response shape:

```javascript
{
  success: true,
  data: {/* project */},
  entries: [/* material/manpower/machinery entries */],
  activities: [/* audit history */]
}
```

#### Edit project

```http
PUT /api/purchase-projects/:id
```

Edit payload includes project fields, a change reason, and `version` for optimistic concurrency.

#### Approve or reject project

```http
POST /api/purchase-projects/:id/decision
```

```javascript
{
  version: 3,
  decision: "approved", // or "rejected"
  note: "Approved as revised"
}
```

Rejection requires a note from the frontend.

### 5.3 Daily logs

#### Add log

```http
POST /api/purchase-projects/:id/entries
```

Log types:

- `material`
- `manpower`
- `machinery`

Material calculation:

```text
amount = quantity * rate
```

Manpower calculation:

```text
amount = workers * rate
man-hours = workers * hours
```

Machinery calculation:

```text
amount = units * hours * rate
machine-hours = units * hours
```

#### Remove log

```http
POST /api/purchase-projects/:id/entries/:entryId/delete
```

```javascript
{
  reason: "Wrong project"
}
```

Removal is soft deletion. The entry remains available in history but is excluded from calculated totals.

---

## 6. Purchase Project Data Model

### 6.1 Project fields

| Field | Purpose |
|---|---|
| `id` | Stable project identifier |
| `projectNumber` | Human-readable unique project number |
| `name` | Project name |
| `client` | Client name |
| `location` | Site or project location |
| `projectValue` | Current contract/PO value |
| `currency` | Contract currency |
| `awardDate` | Award or PO date |
| `startDate` | Planned start date |
| `endDate` | Planned completion date |
| `actualCompletion` | Actual completion date |
| `status` | `active`, `on_hold`, `completed`, or `cancelled` |
| `manager` | Project manager or site in-charge |
| `poNumber` | Client PO/work-order number |
| `clientContact` | Client contact details |
| `includeInSales` | Whether the project should be included in sales reporting |
| `description` | Scope or project description |
| `initialSales` | First approved sales value and approval metadata |
| `approval` | Current approval state and decision metadata |
| `version` | Optimistic concurrency version |

The initial sales value is intentionally fixed on first approval and is not changed by later project edits.

### 6.2 Totals

The backend-supplied totals object is normalized by the frontend:

```javascript
{
  material: 0,
  manpower: 0,
  machinery: 0,
  manDays: 0,
  manHours: 0,
  machineHours: 0,
  entries: 0
}
```

Frontend total cost is:

```text
material + manpower + machinery
```

### 6.3 Entry fields

Common entry fields:

```text
id, type, date, description, amount, currency,
remarks, createdBy, deletedAt, deleteReason
```

Material additionally uses `quantity`, `unit`, `rate`, `supplier`, and `reference`.

Manpower additionally uses `workers`, `hours`, `rate`, and `supplier`.

Machinery additionally uses `units`, `hours`, `rate`, and `supplier`.

---

## 7. Purchase API Contract

Purchase requests use `/api/purchases`.

### 7.1 Collection

```http
GET /api/purchases
GET /api/purchases?after=<cursor>
```

The frontend follows `result.next` until all pages are loaded.

### 7.2 Purchase detail

```http
GET /api/purchases/:id
```

The response should include `data`, `documents`, and `activities`.

### 7.3 Mutations

Representative mutations include:

| Operation | Endpoint |
|---|---|
| Create purchase | `POST /api/purchases` |
| Edit or stage purchase | `PUT /api/purchases/:id` |
| Approve/reject | `POST /api/purchases/:id/decision` |
| Request deletion | `POST /api/purchases/:id/delete-request` |
| Withdraw pending change | `POST /api/purchases/:id/withdraw` |
| Upload document | `POST /api/purchases/:id/documents` |
| Download document | `GET /api/purchases/:id/documents/:documentId` |
| Remove document | `DELETE /api/purchases/:id/documents/:documentId` |

Multipart document requests use `FormData`, not JSON.

### 7.4 Purchase stages

The purchase workflow stages are:

```text
rfq -> quote -> compare -> approval -> po -> delivery -> match -> payment -> closed
```

Display labels:

```text
RFQ, Quotes, Comparison, Awaiting approval,
Purchase order, Delivery, Invoice match, Payment tracking, Closed
```

### 7.5 Approval states

```text
draft
pending
approved
rejected
```

Edits, deletions, and document uploads are normally represented as pending changes rather than replacing approved values immediately.

---

## 8. Purchase Request Data Model

| Field | Purpose |
|---|---|
| `id` | Stable purchase identifier |
| `reference` | Human-readable PO/RFQ reference |
| `projectNumber` | Linked approved project number |
| `project` | Display name of project |
| `item` | Requested item or scope |
| `qty` | Quantity text |
| `vendor` | Selected vendor |
| `currency` | Purchase currency |
| `amount` | Purchase value |
| `stage` | Current procurement stage |
| `approval.status` | Draft/pending/approved/rejected state |
| `pendingChange` | Proposed edit/delete/document operation |
| `requiredBy` | Required-by date |
| `priority` | Normal or urgent |
| `paymentReference` | External payment reference |
| `documents` | Quotation, PO, invoice, or receipt metadata |
| `activities` | Decision and process history |
| `version` | Optimistic concurrency version |

---

## 9. Approval Workflows

### 9.1 Project creation

1. Purchase role submits the project.
2. Project becomes pending approval.
3. COO or Director reviews the project.
4. On approval, `approvedAt` is set and `initialSales` captures the approved value.
5. Later project edits require approval and do not replace `initialSales`.
6. Rejection leaves the project editable and records the rejection note.

### 9.2 Project edit

1. Purchase role changes project fields.
2. The frontend sends `version`.
3. The server records the proposed edit and pending change.
4. Management reviews current versus proposed values.
5. Approval or rejection updates the active project or leaves it unchanged.

### 9.3 Purchase request

1. Purchase role creates a request under an approved, open project.
2. The request enters draft/pending state.
3. Management reviews and approves the request.
4. Approved purchase process stages can be recorded.
5. Edits and document uploads create pending changes.
6. Deletion requires a separate delete approval.

### 9.4 Purchase pending change

The frontend renders `pendingChange` with:

- `kind`: `initial`, `edit`, `delete`, or `document`
- `data`: proposed field values
- `stage`: proposed workflow stage
- `note`: submitter reason
- `documentType`: document category
- `filename`: uploaded document name

---

## 10. UI and State

### 10.1 Rendering

Views are rendered using HTML template strings and inserted into `mainContent`.

The main module state is retained in closure variables:

```javascript
projects
role
search
statusFilter
generation
current
tab
from
to
purchases
listView
```

`generation` prevents a slow API response from overwriting a newer navigation state.

### 10.2 Security-sensitive rendering

Dynamic text is rendered through an `esc()` helper that escapes:

```text
& < > " '
```

This prevents project names, notes, user names, and purchase fields from injecting HTML.

Do not append server-controlled values to `innerHTML` without escaping.

### 10.3 Currency and formatting

Project and purchase values are never converted.

- `fmt()` uses `en-IN` numeric formatting with two decimal places.
- `qty()` uses `en-IN` formatting with up to two decimal places.
- `money(currency, value)` prefixes a value with its currency code.
- Purchase reports aggregate only values with identical currencies.

### 10.4 Date handling

The module uses ISO date strings for API data and report filters.

The UI uses UTC date parsing for planned dates to avoid timezone shifts:

```javascript
new Date(iso + "T00:00:00Z")
```

Browser-local formatting is used for timestamps.

---

## 11. Schedule Calculation

Schedule status is calculated from planned dates, actual completion, current date, and cost consumed.

The algorithm distinguishes:

- Cancelled
- Completed on time
- Completed late
- On hold
- Dates not set
- Not started
- Overdue
- At risk when cost consumption exceeds elapsed time by more than 15 percentage points
- On track

Cost percentage is:

```text
cost to date / project value * 100
```

Time percentage is:

```text
elapsed planned duration / planned duration * 100
```

---

## 12. CSV and Print Behavior

CSV exports:

- Use UTF-8 BOM for spreadsheet compatibility.
- Use CRLF line endings.
- Wrap fields in quotes.
- Neutralize spreadsheet formula prefixes such as `=`, `+`, `-`, `@`, tab, and carriage return.
- Revoke object URLs after download.

Print behavior is implemented with `window.print()` and CSS `@media print`.

The print styles hide controls and reveal only project content. Print output should be validated in Chromium if layout changes.

---

## 13. Integration Points

The modules integrate with these application globals:

```javascript
window.API_BASE_URL
window.apiBaseUrl
window.API_BASE
window.showPurchaseManagement
window.showPurchaseProjects
window.showPurchaseReport
window.openPurchaseRequest
window.loadPurchaseProjectOptions
window._hubOpenPhase
window.showPurchaseReport
```

`purchase-projects-patch.js` can open an existing purchase request through:

```javascript
window.openPurchaseRequest(id, mode, preset)
```

If the Purchase Management script is not loaded, project purchase actions should remain unavailable or degrade safely.

---

## 14. Error Handling

API errors use this contract:

```javascript
{
  success: false,
  error: "Description"
}
```

The frontend:

- Parses JSON with a fallback service-unavailable message.
- Throws `Please sign in again.` when no Firebase user exists.
- Shows a retry button inside the loading panel.
- Uses a generation counter to ignore stale responses.

New code should preserve these behaviors and avoid success-shaped fallback objects.

---

## 15. Testing

### 15.1 Playwright project tests

[test/purchase-projects.cjs](test/purchase-projects.cjs) requires Playwright and Chromium.

Run:

```powershell
node test/purchase-projects.cjs
```

The test verifies:

- Project and purchase report views
- Currency aggregation
- Approval and rejection
- Initial sales value behavior
- Daily log calculations
- Soft entry removal
- Purchase-request linking
- HTML escaping
- Mobile layout
- API payload shapes

Fixtures are local and no cloud API calls are made.

### 15.2 Purchase workflow tests

[test/purchase-workflow.cjs](test/purchase-workflow.cjs) requires `jsdom`.

Run:

```powershell
node test/purchase-workflow.cjs
```

The test verifies COO/Director approval previews, rejection validation, purchase edits, deletion requests, document uploads, and pending-change locks.

### 15.3 Running browser tests with custom Chromium

```powershell
$env:CHROMIUM_EXECUTABLE_PATH="C:\Path\To\chrome.exe"
node test/purchase-projects.cjs
```

Optional screenshot locations:

```powershell
$env:PROJECT_SCREENSHOT_DIR="C:\temp\eb-project-screenshots"
$env:SALES_SCREENSHOT_DIR="C:\temp\eb-sales-screenshots"
```

### 15.4 Local dependencies

No dependency manifest is currently stored in the repository. Install test tools only in the test environment:

```powershell
npm install --save-dev playwright jsdom
npx playwright install chromium
```

Do not add dependencies to production deployment unless the application is converted to a managed Node build.

---

## 16. Deployment

The repository is deployed as static public assets.

Before deployment:

1. Update script cache-busting versions in [public/index.html](public/index.html).
2. Verify `window.API_BASE_URL` or the backend fallback URL.
3. Confirm Firebase scripts and configuration are loaded before patch scripts execute.
4. Confirm the server accepts bearer Firebase ID tokens.
5. Run the purchase tests.
6. Perform smoke tests as `purchase`, `coo`, `director`, and a non-purchase role.
7. Verify print/PDF and mobile layouts.

Deployment validation should include:

- Browser network requests
- HTTP response status
- Backend role resolution
- PDF/CSV downloads
- Script cache behavior
- Project and purchase approval transitions

---

## 17. Development Guidelines

### 17.1 Editing a patch

- Keep patches as IIFEs.
- Retain loaded guards.
- Escape dynamic values before `innerHTML`.
- Use one `mainContent` mount point.
- Invalidate stale work with `generation`.
- Keep role checks in both UI and backend.
- Keep currency values separate.
- Use soft deletion for entries and changes that require history.
- Add or update version fields for concurrent edit operations.

### 17.2 Adding a project field

Update all relevant surfaces:

1. Project form.
2. Project detail view.
3. Project list/export.
4. API payload.
5. Backend validation and persistence.
6. Approval change preview.
7. Playwright fixtures and assertions.

### 17.3 Adding a purchase stage

Update all relevant surfaces:

1. `STAGES` in Purchase Management.
2. `PSTAGES` in Purchase Projects.
3. Stage filtering and labels.
4. Allowed stage transitions on the backend.
5. Approval and overdue logic.
6. Export columns.
7. Workflow tests.

### 17.4 Adding an API endpoint

The frontend and backend should share one documented contract:

```text
method
path
authentication
authorization
request body
response body
error response
optimistic concurrency
audit activity
```

Do not add a frontend-only endpoint assumption.

---

## 18. Known Technical Constraints

- No frontend framework or state management system.
- HTML is mostly generated from large template strings.
- No repository package manifest is present.
- Backend source is not present in this workspace.
- API authorization behavior must be validated against the deployed backend.
- A fixed purchase email allowlist controls frontend routing.
- Browser local time and server time can differ; UTC parsing is used for date-only fields.
- Currency values are not converted or reconciled.
- Script initialization depends on global Firebase and DOM availability.

---

## 19. Security Review Checklist

Before release:

- Verify Firebase tokens are required for all purchase APIs.
- Verify purchase, COO, and Director roles at the backend.
- Verify project-number uniqueness and edit concurrency.
- Verify initial sales value cannot be modified after first approval.
- Verify soft-deleted entries cannot contribute to totals.
- Verify pending edits cannot change approved values before approval.
- Verify delete requests cannot directly delete data.
- Verify document uploads validate type and size.
- Verify document download and deletion authorization.
- Verify HTML escaping for all user-controlled fields.
- Verify CSV formula neutralization.
- Verify no authorization decision relies only on email address.

