import { createServer } from "node:http";

// Synthetic records follow the Go BookingResponse, AdminBookingResponse,
// HotelResponse, and AdminUserResponse DTOs.
const userId = "00000000-0000-4000-8000-000000000001";
const booking = {
  id: 71,
  user_id: userId,
  room_id: 12,
  start_date: "2026-03-07",
  end_date: "2026-03-10",
  total_price: 387,
  status: "confirmed",
  created_at: "2026-02-20T10:00:00Z",
};
const bookingDisplay = {
  guest_name: "Fixture Guest",
  guest_email: "guest@example.test",
  hotel_name: "Fixture Harbor Hotel",
  room_name: "Fixture River King",
};
const hotel = {
  id: 21,
  owner_id: userId,
  name: "Fixture Garden Hotel",
  location: "Da Nang",
  address: "12 Fixture Street",
  city: "Da Nang",
  country: "Vietnam",
  latitude: 16.06,
  longitude: 108.23,
  amenities: ["WiFi"],
  images: ["/favicon.ico"],
  star_rating: 4,
  status: "pending",
  description: "",
  created_at: "2026-02-20T10:00:00Z",
  updated_at: "2026-02-20T10:00:00Z",
};
const user = {
  id: userId,
  email: "admin@example.test",
  full_name: "Fixture Admin",
  role: "admin",
  is_active: true,
  created_at: "2026-02-20T10:00:00Z",
};
const ownerBooking = {
  ...booking,
  start_date: "2026-03-07T00:00:00Z",
  end_date: "2026-03-10T00:00:00Z",
};

const lists = {
  "/owner/bookings": [{ ...ownerBooking, ...bookingDisplay }, { ...ownerBooking, status: "awaiting_payment" }],
  "/admin/bookings": [{ ...booking, ...bookingDisplay }, { ...booking, status: "awaiting_payment" }],
  "/admin/hotels/pending": [hotel, { ...hotel, images: [], amenities: [] }],
  "/admin/users": [user, { ...user, full_name: "" }],
};

export function startFixtureApi(port, webOrigin) {
  const server = createServer((request, response) => {
    response.setHeader("Access-Control-Allow-Origin", webOrigin);
    response.setHeader("Access-Control-Allow-Credentials", "true");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    response.setHeader("Content-Type", "application/json");
    if (request.method === "OPTIONS") {
      response.writeHead(204).end();
      return;
    }

    const path = new URL(request.url, webOrigin).pathname.replace(/^\/api\/v1/, "");
    const mode = request.headers.cookie?.match(/(?:^|; )list-fixture=(\w+)/)?.[1];
    const list = lists[path];
    if (!list) {
      response.writeHead(404).end(JSON.stringify({ success: false, error: "not found" }));
      return;
    }
    if (mode === "failed") {
      response.writeHead(500).end(JSON.stringify({ success: false, error: "internal server error" }));
      return;
    }

    const rows = mode === "empty" ? [] : [list[mode === "missing" ? 1 : 0]];
    response.end(JSON.stringify({
      success: true,
      data: rows,
      meta: { total: rows.length, page: 1, limit: 20, pages: rows.length },
    }));
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
