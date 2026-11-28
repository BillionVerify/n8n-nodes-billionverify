# n8n-nodes-billionverify

This is an n8n community node package for [BillionVerify](https://billionverify.com). It lets you verify email addresses in real time, clean whole lists with asynchronous file jobs, find the emails published on company domains, manage webhooks, and start workflows when a file verification job or a domain search finishes.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

- [Installation](#installation)
- [Credentials](#credentials)
- [Operations](#operations)
- [BillionVerify Trigger](#billionverify-trigger)
- [Examples](#examples)
- [Compatibility](#compatibility)
- [Resources](#resources)

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/). In the n8n editor go to **Settings > Community Nodes > Install** and enter:

```
n8n-nodes-billionverify
```

The package contains two nodes: **BillionVerify** (actions, also usable as an AI Agent tool) and **BillionVerify Trigger**.

## Credentials

1. Sign up at [billionverify.com](https://billionverify.com) and create an API key in the dashboard under **API Keys**.
2. In n8n, create a **BillionVerify API** credential and paste the key into **API Key**.
3. Keep **Base URL** at `https://api.billionverify.com`.

The key is sent in the `BV-API-KEY` header. Saving the credential runs a test against `GET /v1/credits`, which never consumes credits.

## Operations

Billing follows the public API contract: every verification result costs 1 credit, except `unknown` results, which are free. Email Finder costs 5 credits per returned email and nothing when no email is returned.

### Email

| Operation | API | Notes |
| --- | --- | --- |
| Verify | `POST /v1/verify/single` | Verifies one address. Options: **Check SMTP** (when not added, the server default applies: enabled), **Force Refresh** (skips all caches and always uses 1 credit), **Include Domain Reputation** (adds MX IP blacklist data). The result is merged onto the incoming item, so fields such as the recipient name or message body are still there for the next node. |
| Verify Bulk | `POST /v1/verify/bulk` | Up to 50 addresses per call, separated by commas, semicolons, or new lines (an expression returning an array also works). Outputs one item per email. Same options as Verify. More than 50 addresses stops with an error before any API call; use File > Upload for larger lists. |
| Check Disposable | `GET /v1/verify/disposable` | Disposable-domain lookup only. Free. |

Statuses: `valid`, `invalid`, `unknown`, `risky`, `disposable`, `catchall`, `role`. `unknown` is the only status that means no conclusion was reached; `retryable: true` tells you whether a retry with Force Refresh could change it. `risky` is deterministic (deliverable, but the domain has a confirmed abuse history) and is billed.

### File

| Operation | API | Notes |
| --- | --- | --- |
| Upload | `POST /v1/verify/file` | Uploads the CSV, XLSX, or TXT file from an input binary field (default `data`) and starts an asynchronous job. Options: **Email Column** (auto-detected when empty), **Check SMTP**, **Preserve Original Columns** (default on). Returns `task_id`. Maximum file size 20 GB. |
| Get Many | `GET /v1/verify/file` | Lists file jobs, newest first, with **Return All** (follows the cursor) or **Limit**, and an optional status filter. Each item has `task_id`, `status`, `file_name`, `progress`, counts per status, `started_at`, `completed_at`, `error_message`, `result_download_available`, and `download_url`. |
| Get Status | `GET /v1/verify/file/{job_id}` | `file_name`, progress, counts, `download_url`, and `deliverability_buckets`. **Wait for Completion (Seconds)** (0-90) long-polls: the request returns as soon as the job is `completed`, `completed_with_warning`, `failed`, `cancelled`, or `paused`, or when the time runs out, and the output is the same full object either way. Job statuses: `preparing`, `pending`, `running`, `processing`, `merging`, `paused`, `completed`, `completed_with_warning`, `failed`, `cancelled`. |
| Download Results | `GET /v1/verify/file/{job_id}/results` | Returns the results CSV as binary data. **Statuses to Include** limits the file to the chosen statuses (valid, invalid, catch-all, role, unknown, disposable, risky); leave it empty for the full result file. Use **Extract from File** to turn the CSV into items. |
| Resume | `POST /v1/jobs/{job_id}/resume` | Resumes the current paused attempt of a job. Repeating it on an already resumed job is a no-op. |

### Account

| Operation | API | Notes |
| --- | --- | --- |
| Get Credits | `GET /v1/credits` | Credit balance, consumed, and added. Free. |

### Webhook

| Operation | API | Notes |
| --- | --- | --- |
| Create | `POST /v1/webhooks` | HTTPS URL plus any of the events `file.completed`, `file.failed`, `domain_search.completed`, and `domain_search.batch_completed`. The signing `secret` is returned only in this response, so store it. |
| Get Many | `GET /v1/webhooks` | Lists webhooks with delivery health (`last_delivery_status`, `last_delivery_at`, `last_error`). Secrets are not included. |
| Delete | `DELETE /v1/webhooks/{webhook_id}` | Deletes a webhook. |

### Email Finder

| Operation | API | Notes |
| --- | --- | --- |
| Search Domain | `POST /v1/domain/search` | Starts an asynchronous search for the emails published on a company site; every returned email is verified. **Max Emails** (1-200, required) is the hard cap on the bill. Options: **Include Role-Based Emails** (default on; when off, `info@`-style addresses are dropped before they are returned or billed) and **Max Pages** (a sitemap-wide pass truncated at that many pages; it does not change the price, each page adds about 2.5-3 seconds). Returns `search_id`. |
| Get Domain Search | `GET /v1/domain/search/{search_id}` | Status and, once finished, `result.emails`, `result.crawl_report`, and `result.warnings`. Terminal states: `completed`, `completed_with_warning`, `failed`. A site that cannot be crawled ends as `completed_with_warning` with `crawl_blocked` or `crawl_failed` and is not billed. |
| Create Batch Search | `POST /v1/domain/search/batch` | Uploads a CSV of domains from an input binary field. Options: **Max Emails per Domain** (1-200, default 200), **Include Role-Based Emails**, **Max Pages**, **Domain Column** (header of the domain column; auto-detected when empty). Up to 200,000 rows and 64 MiB. Before each row runs, Max Emails x 5 credits are held and only returned emails are charged; a row that cannot be held ends as `insufficient_credits`. |
| Get Batch Search | `GET /v1/domain/search/batch/{batch_id}` | Status, progress, and `credits_charged`. |
| Get Many Batch Searches | `GET /v1/domain/search/batch` | Lists batches with **Return All** (follows the cursor) or **Limit**, and an optional status filter. |
| Download Batch Results | `GET /v1/domain/search/batch/{batch_id}/results` | Results CSV as binary data, one row per returned email (domains without emails also get a row with `row_status`). The API answers 409 until the batch has finished. |

### Use as an AI Agent tool

The BillionVerify node has `usableAsTool` enabled. Attach it to an n8n **AI Agent** as a tool and let the model fill parameters with `$fromAI()`, for example to verify an address before the agent saves a lead.

### Errors

API errors surface as n8n API errors that carry the BillionVerify message (for example `Insufficient credits` on HTTP 402 or `Rate limit exceeded` on HTTP 429). Input problems that can be caught before a request, such as more than 50 bulk emails or a non-HTTPS webhook URL, stop with an operation error. Turn on **Settings > On Error > Continue** to keep the workflow running and get the error message on the item instead.

## BillionVerify Trigger

Starts the workflow on the events you select:

| Event | Sent when |
| --- | --- |
| `file.completed` | A file verification job finished as `completed` or `completed_with_warning`. |
| `file.failed` | A file verification job failed. |
| `domain_search.completed` | A domain search (**Email Finder > Search Domain**) ended. Sent for `completed`, `completed_with_warning`, and `failed`; `data.status` tells them apart. |
| `domain_search.batch_completed` | A batch domain search (**Email Finder > Create Batch Search**) ended. Sent for `completed`, `completed_with_warning`, and `failed`; `data.status` tells them apart. |

- When the workflow is activated (or when you listen for a test event), the trigger registers its n8n webhook URL with `POST /v1/webhooks` and stores the returned webhook ID and signing secret. Deactivating the workflow deletes the webhook. If the stored webhook is missing or registered with another URL or event list, it is replaced.
- BillionVerify only delivers to HTTPS URLs. Your n8n instance must be reachable over HTTPS, with the `N8N_WEBHOOK_URL` environment variable (`WEBHOOK_URL` on older versions) set to its public `https://` address.
- Every delivery is verified before the workflow starts: `X-Webhook-Signature` must equal `sha256=` + the hex HMAC-SHA256 of `{X-Webhook-Timestamp}.{raw body}` with the stored secret, and the timestamp must be within 5 minutes. Requests that fail the check get HTTP 401 and do not start the workflow.
- A delivery that does not get a 2xx response is retried, so the same `X-Webhook-Delivery-ID` header can arrive more than once. Use it to skip duplicates if the workflow must run only once per event.

The payload contains `event`, `timestamp`, and `data`:

- File events: `job_id`, `status`, `file_name`, counts per status, `credits_used`, `download_url`, `direct_download_url`, and `error_message` for failures. Use `data.job_id` with **File > Download Results** to fetch the cleaned list.
- `domain_search.completed`: `search_id`, `status`, `domain`, `emails_returned`, `truncated`, `credits_charged`, `warnings` (for `completed_with_warning`), and `error_code` / `error_message` (for `failed`). Use `data.search_id` with **Email Finder > Get Domain Search** to get the emails.
- `domain_search.batch_completed`: `batch_id`, `status`, `total_rows`, `found_rows`, `emails_returned`, `credits_charged`, and `error_code` / `error_message` (for `failed`). Use `data.batch_id` with **Email Finder > Download Batch Results** to get the CSV.

## Examples

Verify a lead and branch on the result (paste into the n8n editor):

```json
{
  "nodes": [
    { "parameters": {}, "name": "When clicking 'Execute workflow'", "type": "n8n-nodes-base.manualTrigger", "typeVersion": 1, "position": [0, 0] },
    { "parameters": { "resource": "email", "operation": "verify", "email": "nathan@example.com" }, "name": "Verify email", "type": "n8n-nodes-billionverify.billionVerify", "typeVersion": 1, "position": [220, 0] },
    { "parameters": { "conditions": { "options": { "caseSensitive": true, "typeValidation": "strict", "version": 2 }, "conditions": [ { "id": "valid", "leftValue": "={{ $json.status }}", "rightValue": "valid", "operator": { "type": "string", "operation": "equals" } } ], "combinator": "and" }, "options": {} }, "name": "Is valid?", "type": "n8n-nodes-base.if", "typeVersion": 2.2, "position": [440, 0] }
  ],
  "connections": {
    "When clicking 'Execute workflow'": { "main": [[{ "node": "Verify email", "type": "main", "index": 0 }]] },
    "Verify email": { "main": [[{ "node": "Is valid?", "type": "main", "index": 0 }]] }
  }
}
```

Other patterns:

- **Clean a list:** Read or build a CSV, **File > Upload**, **File > Get Status** with Wait for Completion 90 (repeat with a Wait node for big lists, or use the Trigger), **File > Download Results** with Statuses to Include = Valid, then **Extract from File**.
- **React to finished jobs:** **BillionVerify Trigger** (File Completed) > **File > Download Results** with `{{ $json.data.job_id }}` > send the file to storage or a spreadsheet.
- **Find contacts:** **Email Finder > Search Domain** with Max Emails 5, then a **BillionVerify Trigger** (Domain Search Completed) workflow runs **Get Domain Search** with `{{ $json.data.search_id }}` and splits `result.emails` into items.

## Compatibility

Built with `@n8n/node-cli` 0.58 and tested on n8n 2.49.8 (self-hosted, Docker).

## Resources

- [BillionVerify API reference (OpenAPI)](https://api.billionverify.com/openapi.yaml)
- [BillionVerify documentation](https://billionverify.com/docs)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## License

[MIT](LICENSE)
