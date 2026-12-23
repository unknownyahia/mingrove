# Performance results

Measured on 22 December 2026 against the standard benchmark dataset (1,000 members, 20,000 posts, 100,000 replies, 200,000 likes, 20,000 follows; `npm run db:seed:benchmark`), with the D-26 request mix. Targets are from PLAN section 10.

## Environment

These numbers come from a development container, not the reference VM. Everything ran on the same machine: one Intel Xeon at 2.1 GHz with **2 vCPUs** and 8 GiB RAM shared by PostgreSQL 16, the production build (`next start`, Node.js 22.23.5) and the load generator. The pinned runtime is Node.js 24 LTS; every test suite passes on both, and the load test was run on 22. The reference VM (2 vCPU, 4 GiB) runs the load generator elsewhere, so these results are conservative. PostgreSQL 17 on the reference VM is still to be measured (a step for the person who provisions it).

The load generator is `tests/performance/run.mjs`, the Node.js twin of the k6 script `tests/performance/mix.js` (k6 itself could not be installed here). It has the same mix, 25 virtual users and 0.5–1.5 s think time. The server ran with raised per-member write limits, as the k6 script requires, so the test measures the application rather than rate limiting.

## Steady state: 25 virtual users, 10 minutes

19,667 requests in 601 s (32.7 requests/s), **0.00% server errors**. First feed page: 7,845 bytes (target ≤ 100 KiB).

| Operation | Samples | p50 (ms) | p95 (ms) | p99 (ms) | Target p95 (ms) | Result | p95 in the 50-user burst (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| Following feed (first page) | 5769 | 9.4 | 15.1 | 27.9 | 300 | Met | 18.2 |
| Post detail | 2216 | 7.7 | 12.3 | 24.2 | 300 | Met | 14.3 |
| Profile | 1487 | 7.5 | 12.1 | 22.0 | 300 | Met | 14.7 |
| People search | 770 | 13.4 | 21.7 | 37.0 | 300 | Met | 23.2 |
| Like or unlike | 1519 | 13.3 | 21.4 | 31.1 | 400 | Met | 26.0 |
| Follow or unfollow | 740 | 9.0 | 15.4 | 28.8 | 400 | Met | 20.1 |
| Reply | 772 | 16.1 | 25.5 | 50.1 | 400 | Met | 36.0 |
| New post | 747 | 12.9 | 20.3 | 29.7 | 400 | Met | 27.8 |
| Statistics (snapshot) | 472 | 5.0 | 8.3 | 12.2 | 50 | Met | 9.8 |
| Image delivery | 305 | 6.7 | 11.3 | 28.6 | 300 | Met | 49.4 |

## Burst: 50 virtual users, 1 minute

3,915 requests in 61 s (63.8 requests/s), 0.00% server errors. Every p95 target still holds (last column above); p99 rises to 200–470 ms as the two vCPUs saturate.

## Live notifications

`tests/performance/notify-latency.mjs`: five members hold inbox streams while others like their posts. 100 of 100 signals arrived; from the committed like to the event in the stream, p50 1.7 ms, p95 3.5 ms, max 7.5 ms (target p95 ≤ 2 s).

This test found a real defect: `next start` compresses responses, which buffered the event stream until it filled, so no event reached the browser. The stream now sends `Cache-Control: no-transform` and flushes each event, Caddy only compresses documents and JSON, and the end-to-end suite checks that the first event arrives at once.

## Queries

[query-report.md](query-report.md) explains every statement the services send for each operation, with real parameters. Every member-facing read uses index scans for the large tables and finishes in under 16 ms of database time; the only sequential scans touch the 1,000-row member table inside hash joins, which the planner prefers at this size. The statistics refresh (about 0.7 s) runs in the worker every 60 seconds, and members read its snapshot in 0.01 ms (D-12).

## Reproducing

```sh
# disposable database whose name contains "bench"
DATABASE_URL=postgresql://.../mingrove_bench npm run db:seed:benchmark
# server with the same keys and raised member write limits (see tests/performance/mix.js)
npm run build && npm start
k6 run tests/performance/mix.js                      # or: node tests/performance/run.mjs --duration 600
node tests/performance/run.mjs --vus 50 --duration 60
node tests/performance/notify-latency.mjs --events 100
DATABASE_URL=postgresql://.../mingrove_bench npx tsx scripts/perf/explain-report.ts > docs/performance/query-report.md
```

Raw results are in [results/](results/).
