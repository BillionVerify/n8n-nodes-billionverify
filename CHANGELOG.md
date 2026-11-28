# Changelog

## 0.2.1

- The package homepage now points to the README on GitHub; the old `billionverify.com/n8n` link returned 404.

## 0.2.0

- Rebuilt on `@n8n/node-cli` with the official community node lint rules (0 errors, 0 warnings) and a GitHub Actions publish workflow with npm provenance.
- Operations are grouped by resource and follow the public API contract: Email (Verify, Verify Bulk, Check Disposable), File (Upload, Get Many, Get Status, Download Results, Resume), Account (Get Credits), Webhook (Create, Get Many, Delete), and Email Finder (Search Domain, Get Domain Search, Create Batch Search, Get Batch Search, Get Many Batch Searches, Download Batch Results).
- New BillionVerify Trigger node for `file.completed`, `file.failed`, `domain_search.completed`, and `domain_search.batch_completed`: registers and removes its webhook automatically and verifies the `X-Webhook-Signature` HMAC of every delivery.
- File > Get Many lists file jobs with Return All / Limit and a status filter. File > Get Status waits up to 90 seconds and returns early when the job is completed, completed with warning, failed, cancelled, or paused; its output includes `file_name`.
- Verify and Check Disposable keep the incoming item's fields next to the result.
- Errors are raised as `NodeApiError` with the API's own message, or `NodeOperationError` for input problems.
- Light and dark icons for the nodes and the credential.
