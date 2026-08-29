# WebSocket auth via one-time ticket

Browser and mobile clients cannot pass JWTs in the `WebSocket` constructor (no custom headers), and putting long-lived tokens in the query string leaks them into logs. Clients therefore exchange a JWT for a short-lived one-time UUID ticket (`POST /ws/ticket`, 30s Redis TTL) and connect with `?ticket=`, which the server consumes atomically (`GETDEL`) on upgrade.
