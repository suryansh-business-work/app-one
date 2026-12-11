// k6 stress test: static pages and health through the test proxy.
// Target: 10x the expected peak (expected peak ~20 req/s), ramping to 200 req/s.
//   k6 run -e BASE_URL=http://127.0.0.1:18080 website.js
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:18080';

export const options = {
  scenarios: {
    pages: {
      executor: 'ramping-arrival-rate',
      startRate: 10, timeUnit: '1s', preAllocatedVUs: 50, maxVUs: 300,
      stages: [
        { target: 50, duration: '20s' },
        { target: 200, duration: '40s' },
        { target: 200, duration: '30s' },
        { target: 0, duration: '10s' },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<300', 'p(99)<1000'],
    checks: ['rate>0.99'],
  },
};

const paths = ['/', '/privacy', '/health', '/sitemap-index.xml'];

export default function () {
  const path = paths[Math.floor(Math.random() * paths.length)];
  const res = http.get(`${BASE}${path}`, { tags: { path } });
  check(res, { 'status 200': (r) => r.status === 200 });
}
