/* eslint-disable */
// Functional smoke test: drives the COMPILED node's execute() against the live API.
// Run: node scripts/smoke-test.js  (loads .env for the API key)
require('dotenv').config();
const assert = require('assert');
const { BillionVerify } = require('../dist/nodes/BillionVerify/BillionVerify.node.js');

const API_KEY = process.env.BILLIONVERIFY_API_KEY;
const BASE_URL = process.env.BILLIONVERIFY_BASE_URL || 'https://api.billionverify.com';
assert(API_KEY, 'BILLIONVERIFY_API_KEY missing in .env');

// Minimal IExecuteFunctions stand-in. httpRequestWithAuthentication is the only
// helper the node uses; we implement it with real fetch + the live key so the
// node's own request-building / envelope-unwrapping logic is exercised for real.
function makeContext(params, itemCount) {
	return {
		getInputData: () => Array.from({ length: itemCount }, () => ({ json: {} })),
		getNodeParameter: (name, _i, fallback) =>
			params[name] !== undefined ? params[name] : fallback,
		getNode: () => ({ name: 'BillionVerify Test' }),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: {
				call: async (_ctx, _credName, opts) => {
					let url = BASE_URL + opts.url;
					if (opts.qs) {
						const q = new URLSearchParams(opts.qs).toString();
						url += '?' + q;
					}
					const res = await fetch(url, {
						method: opts.method,
						headers: {
							'BILLIONVERIFY-API-KEY': API_KEY,
							'Content-Type': 'application/json',
						},
						body: opts.body ? JSON.stringify(opts.body) : undefined,
					});
					return res.json();
				},
			},
		},
	};
}

async function run() {
	const node = new BillionVerify();

	// 1) Verify single
	{
		const ctx = makeContext({ operation: 'verify', email: 'test@gmail.com', additionalOptions: { check_smtp: false } }, 1);
		const out = await node.execute.call(ctx);
		const r = out[0][0].json;
		console.log('[verify single]', JSON.stringify(r));
		assert(r.email === 'test@gmail.com', 'email echoed');
		assert(typeof r.status === 'string', 'has status');
		assert('is_deliverable' in r, 'has is_deliverable');
	}

	// 2) Verify bulk (fan-out: 2 emails -> 2 output items)
	{
		const ctx = makeContext({ operation: 'verifyBulk', emails: 'a@gmail.com, b@gmail.com', additionalOptions: { check_smtp: false } }, 1);
		const out = await node.execute.call(ctx);
		console.log('[verify bulk] item count =', out[0].length);
		assert(out[0].length === 2, 'bulk fans out to 2 items');
		assert(out[0][0].json.email && out[0][1].json.email, 'each item has email');
	}

	// 3) Check disposable (free)
	{
		const ctx = makeContext({ operation: 'checkDisposable', email: 'foo@mailinator.com' }, 1);
		const out = await node.execute.call(ctx);
		const r = out[0][0].json;
		console.log('[disposable]', JSON.stringify(r));
		assert(r.is_disposable === true, 'mailinator is disposable');
	}

	console.log('\nALL ASSERTIONS PASSED');
}

run().catch((e) => {
	console.error('TEST FAILED:', e);
	process.exit(1);
});
