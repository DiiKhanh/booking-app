# Redis distributed lock for booking concurrency

Concurrent bookings of the same room-date must not double-book. We lock each `lock:room:{roomID}:{date}` key with Redis `SETNX` (5s TTL, 10 retries at 50ms) before writing Booking + Inventory, and release via a Lua script that atomically checks ownership and deletes. Chosen over Postgres advisory locks or optimistic versioning because the hot path is a single counter check and Redis gives sub-millisecond lock acquisition with no write-model complexity; the Lua release closes the race where an expired lock's releaser deletes someone else's key.
