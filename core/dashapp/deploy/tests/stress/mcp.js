// k6 stress test: MCP sessions and list_leads/lead_stats calls through the test proxy (20 sessions/s).
//   k6 run -e BASE_URL=http://127.0.0.1:18080 -e MCP_TOKEN=... mcp.js
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:18080';
const TOKEN = __ENV.MCP_TOKEN;

export const options = {
  scenarios: {
    operators: {
      executor: 'constant-arrival-rate', rate: 20, timeUnit: '1s', duration: '60s', preAllocatedVUs: 30, maxVUs: 100,
    },
  },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<500'], checks: ['rate>0.99'] },
};

function call(body, session) {
  const headers = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (session) headers['mcp-session-id'] = session;
  return http.post(`${BASE}/mcp`, JSON.stringify(body), { headers });
}

export default function () {
  const init = call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'k6', version: '1' } } });
  const session = init.headers['Mcp-Session-Id'];
  check(init, { 'initialized': (r) => r.status === 200 && !!session });
  call({ jsonrpc: '2.0', method: 'notifications/initialized' }, session);
  const list = call({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_leads', arguments: { limit: 50 } } }, session);
  check(list, { 'list_leads ok': (r) => r.status === 200 && r.body.includes('leads') });
  const stats = call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'lead_stats', arguments: {} } }, session);
  check(stats, { 'lead_stats ok': (r) => r.status === 200 && r.body.includes('total') });
  http.del(`${BASE}/mcp`, null, { headers: { authorization: `Bearer ${TOKEN}`, 'mcp-session-id': session } });
}
