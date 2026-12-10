import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import { Counter } from 'k6/metrics';

// Custom counters for clear reporting
const successBookings = new Counter('successful_bookings');
const conflictBookings = new Counter('conflict_bookings');
const serverErrors = new Counter('server_errors');

// Runs against an isolated test database only. Before running:
//   - register a guest account;
//   - as the hotel owner, set inventory = 1 for the room and dates under test
//     (PUT /api/v1/owner/rooms/:id/inventory).
// The booking routes allow RATE_LIMIT_AUTH requests per minute (default 30),
// so wait a minute between runs.
//
// k6 run -e GUEST_EMAIL=... -e GUEST_PASSWORD=... \
//        -e START_DATE=YYYY-MM-DD -e END_DATE=YYYY-MM-DD tests/k6/load_test.js
const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const ROOM_ID = Number(__ENV.ROOM_ID || 1);

export let options = {
  // Scenario: 20 concurrent users attempt to book the SAME room for the SAME date.
  // With inventory = 1, exactly 1 should succeed.
  vus: 20,
  iterations: 20, // Each VU fires exactly 1 request — total 20 concurrent attempts
};

// Log in once; every VU books with the same guest token.
export function setup() {
  const missing = ['GUEST_EMAIL', 'GUEST_PASSWORD', 'START_DATE', 'END_DATE'].filter(
    (name) => !__ENV[name],
  );
  if (missing.length > 0) {
    fail(`missing environment variables: ${missing.join(', ')}`);
  }

  const res = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: __ENV.GUEST_EMAIL, password: __ENV.GUEST_PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  if (res.status !== 200) {
    fail(`guest login failed with status ${res.status}`);
  }

  return { token: res.json('data.access_token') };
}

export default function (data) {
  const payload = JSON.stringify({
    room_id: ROOM_ID,
    start_date: __ENV.START_DATE,
    end_date: __ENV.END_DATE,
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.token}`,
    },
  };

  let res = http.post(`${BASE_URL}/api/v1/bookings`, payload, params);

  // Track results
  if (res.status === 201) {
    successBookings.add(1);
  } else if (res.status === 409) {
    conflictBookings.add(1);
  } else if (res.status === 500) {
    serverErrors.add(1);
  }

  check(res, {
    'status is 201 (Booked!)': (r) => r.status === 201,
    'status is 409 (Conflict - Expected)': (r) => r.status === 409,
    'status is 500 (Server Error - Bug!)': (r) => r.status === 500,
  });

  // Log each response for debugging
  console.log(`VU ${__VU}: status=${res.status} body=${res.body}`);
}

// Summary handler — print clear pass/fail at the end
export function handleSummary(data) {
  const success = data.metrics.successful_bookings
    ? data.metrics.successful_bookings.values.count
    : 0;
  const conflicts = data.metrics.conflict_bookings
    ? data.metrics.conflict_bookings.values.count
    : 0;
  const errors = data.metrics.server_errors
    ? data.metrics.server_errors.values.count
    : 0;

  console.log('\n========================================');
  console.log('  BOOKING CONCURRENCY TEST RESULTS');
  console.log('========================================');
  console.log(`  ✅ Successful Bookings: ${success}`);
  console.log(`  🚫 Conflict (409):      ${conflicts}`);
  console.log(`  ❌ Server Errors (500):  ${errors}`);
  console.log('----------------------------------------');

  if (success === 1 && errors === 0) {
    console.log('  🎉 PASS: Exactly 1 booking succeeded!');
    console.log('     Distributed locking is working!');
  } else if (success > 1) {
    console.log('  🐛 FAIL: OVERBOOKING DETECTED!');
    console.log(`     ${success} bookings succeeded, but only 1 should!`);
  } else if (success === 0) {
    console.log('  ⚠️  WARNING: No bookings succeeded.');
    console.log('     Check if the server is running and DB is seeded.');
  }

  console.log('========================================\n');

  return {};
}
