# StayEase

Hotel booking platform - guests book rooms, owners manage hotels, admins moderate the marketplace.

| Layer | Stack | Port |
|-------|-------|------|
| Backend | Go · Gin · PostgreSQL · Redis · Elasticsearch · RabbitMQ | `:8080` |
| Web | Next.js 15 · App Router · Zustand v5 · React Query v5 · Shadcn/UI · Tailwind v4 | `:3001` |
| Mobile | Expo SDK 54 · Expo Router v4 · NativeWind v4 | Expo Go |
| DevOps | Prometheus · Grafana · Loki · Jaeger · Alertmanager | `:9090` `:3000` |

## Documentation map

- [`CONTEXT.md`](./CONTEXT.md) - domain glossary. Read this before any feature work.
- [`docs/adr/`](./docs/adr/) - architectural decisions (distributed lock, payment saga, WS auth, ...).
- [`GOAL.md`](./GOAL.md) - development journal: what shipped, lessons learned.
- [`CLAUDE.md`](./CLAUDE.md) - agent instructions + dev commands.
- Backlog lives in [GitHub Issues](https://github.com/DiiKhanh/booking-app/issues).

## Quick start

```bash
# Backend
cd backend && make infra-up && make migrate && make server   # :8080

# Web
cd web && npm install && npm run dev                          # :3001

# Mobile
cd mobile && npm install && npm start                         # Expo Go

# Full monitoring stack (Prometheus, Grafana, Loki, Jaeger)
cd devops && docker compose up -d
```

See `CLAUDE.md` for the full command reference (single tests, DB reset, load tests).

## Architecture in one paragraph

Monorepo with a layered Go API (Handler → Service → Repository → Domain), a Next.js owner/admin portal, and an Expo guest/owner/admin app sharing the same JWT API. Double-booking is prevented by Redis distributed locks per room-date; payments run through a saga orchestrated via RabbitMQ with a transactional outbox; realtime updates ride WebSocket connections authenticated by one-time tickets. Details and rationale: `docs/adr/`.
