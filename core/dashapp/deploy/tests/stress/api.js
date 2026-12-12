// k6 stress test: the contact-form mutation and health, straight to the API (port 18081) so each
// virtual visitor can have its own X-Real-IP. Ramps to 100 submissions/s (far above expected traffic),
// then checks the per-IP limit still holds under load.
//   k6 run -e API_URL=http://127.0.0.1:18081 api.js
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';

const API = __ENV.API_URL || 'http://127.0.0.1:18081';
const SUBMIT = 'mutation S($input: SubmitContactInput!) { submitContact(input: $input) { __typename ... on RateLimitedError { retryAfterSeconds } } }';

export const options = {
  scenarios: {
    submissions: {
      executor: 'ramping-arrival-rate', exec: 'submit',
      startRate: 5, timeUnit: '1s', preAllocatedVUs: 50, maxVUs: 200,
      stages: [{ target: 100, duration: '30s' }, { target: 100, duration: '30s' }, { target: 0, duration: '10s' }],
    },
    health: {
      executor: 'constant-arrival-rate', exec: 'health',
      rate: 50, timeUnit: '1s', duration: '70s', preAllocatedVUs: 20,
    },
    rate_limit: {
      executor: 'per-vu-iterations', exec: 'rateLimit', vus: 1, iterations: 1, startTime: '35s',
    },
  },
  thresholds: {
    'http_req_failed{scenario:submissions}': ['rate<0.01'],
    'http_req_duration{scenario:submissions}': ['p(95)<500'],
    'http_req_duration{scenario:health}': ['p(95)<200'],
    checks: ['rate>0.99'],
  },
};

function post(input, ip) {
  return http.post(`${API}/api/graphql`, JSON.stringify({ query: SUBMIT, variables: { input } }), {
    headers: { 'content-type': 'application/json', 'x-real-ip': ip },
  });
}

function input(n) {
  return { name: 'Load Test', email: `load${n}@example.com`, company: 'k6', message: 'Stress test message, please ignore.' };
}

export function submit() {
  const n = exec.scenario.iterationInTest;
  const ip = `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`; // unique visitor per iteration
  const res = post(input(n), ip);
  check(res, { 'saved': (r) => r.status === 200 && r.json('data.submitContact.__typename') === 'SubmitContactSuccess' });
}

export function health() {
  const res = http.get(`${API}/health`);
  check(res, { 'health ok': (r) => r.status === 200 && r.json('database') === true });
}

export function rateLimit() {
  const results = [];
  for (let i = 0; i < 6; i++) results.push(post(input(`rl${i}`), '172.31.255.254').json('data.submitContact.__typename'));
  check(results, {
    'first 5 saved under load': (r) => r.slice(0, 5).every((t) => t === 'SubmitContactSuccess'),
    '6th rate limited under load': (r) => r[5] === 'RateLimitedError',
  });
}
