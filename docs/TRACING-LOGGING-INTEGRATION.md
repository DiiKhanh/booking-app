# Distributed Tracing & Logging Integration Guide

> **Tổng hợp từ**: source code thực tế tại `booking-app/web` (branch `master`, các file changed/untracked tính đến 2026-06-18)  
> **Áp dụng cho**: Next.js App Router + LGTM Stack (Loki · Grafana · Tempo · Mimir)  
> **Audience**: Team developer cần tích hợp tracing/log vào dự án công ty

---

## Mục lục

1. [Kiến trúc tổng quan](#1-kiến-trúc-tổng-quan)
2. [Dependencies cần cài](#2-dependencies-cần-cài)
3. [Cấu hình Telemetry](#3-cấu-hình-telemetry)
4. [Khởi tạo SDK (initTelemetry)](#4-khởi-tạo-sdk-inittelemetry)
5. [TelemetryProvider — wiring vào React tree](#5-telemetryprovider--wiring-vào-react-tree)
6. [Server-side Proxy — giải quyết vấn đề self-signed cert](#6-server-side-proxy--giải-quyết-vấn-đề-self-signed-cert)
7. [API Proxy — forward traceparent header](#7-api-proxy--forward-traceparent-header)
8. [Utility helpers](#8-utility-helpers)
9. [Demo page — kiểm tra trace end-to-end](#9-demo-page--kiểm-tra-trace-end-to-end)
10. [Next.config — Turbopack compatibility](#10-nextconfig--turbopack-compatibility)
11. [Middleware / Router — mở public path cho demo](#11-middleware--router--mở-public-path-cho-demo)
12. [Infra — LGTM Stack (Tempo + Mimir)](#12-infra--lgtm-stack-tempo--mimir)
13. [Luồng dữ liệu end-to-end](#13-luồng-dữ-liệu-end-to-end)
14. [Checklist tích hợp vào dự án công ty](#14-checklist-tích-hợp-vào-dự-án-công-ty)
15. [Troubleshooting thường gặp](#15-troubleshooting-thường-gặp)

---

## 1. Kiến trúc tổng quan

```
Browser (Next.js)
    │
    │  ① OTel SDK tạo spans cho document-load, click, fetch
    │
    ▼
/api/otel-collector   (Next.js Route Handler — server-side)
    │
    │  ② Forward span qua HTTPS (bỏ qua self-signed cert ở dev)
    │
    ▼
Tempo :4318           (OTLP HTTP receiver)
    │
    │  ③ Tempo lưu trace, metrics_generator đẩy service graph → Mimir
    │
    ▼
Grafana (Explore → Tempo → Search by Trace ID)
    │
    │  ④ Click exemplar → nhảy sang trace
    │     Click TraceID trong Loki log → nhảy sang trace
    │
    ▼
Loki (log aggregation) ←── Promtail ←── stdout container logs
```

**Tại sao cần proxy server-side?**  
Browser không thể bỏ qua TLS certificate lỗi. Next.js Route Handler chạy Node.js nên có thể dùng `https.Agent({ rejectUnauthorized: false })` ở môi trường dev. Production nên cài cert hợp lệ và remove agent này.

---

## 2. Dependencies cần cài

```bash
npm install \
  @opentelemetry/api@^1.9.1 \
  @opentelemetry/core@^2.8.0 \
  @opentelemetry/exporter-trace-otlp-http@^0.219.0 \
  @opentelemetry/instrumentation@^0.219.0 \
  @opentelemetry/instrumentation-document-load@^0.64.0 \
  @opentelemetry/instrumentation-fetch@^0.219.0 \
  @opentelemetry/instrumentation-user-interaction@^0.63.0 \
  @opentelemetry/instrumentation-xml-http-request@^0.219.0 \
  @opentelemetry/resources@^2.8.0 \
  @opentelemetry/sdk-trace-base@^2.8.0 \
  @opentelemetry/sdk-trace-web@^2.8.0 \
  @opentelemetry/semantic-conventions@^1.41.1
```

> **Lưu ý version**: SDK 2.x (`sdk-trace-web`, `sdk-trace-base`, `resources`, `core`) breaking change so với 1.x — `spanProcessors` được pass qua constructor thay vì gọi `addSpanProcessor()`. Xem chi tiết ở [Section 4](#4-khởi-tạo-sdk-inittelemetry).

---

## 3. Cấu hình Telemetry

**File**: `web/lib/telemetry/config.ts`

```typescript
export const TELEMETRY_CONFIG = {
  // Tên service hiển thị trong Grafana Tempo
  serviceName: process.env.NEXT_PUBLIC_OTEL_SERVICE_NAME ?? 'your-app-frontend',

  // Version để phân biệt release trong traces
  serviceVersion: process.env.NEXT_PUBLIC_APP_VERSION ?? '0.1.0',

  // Environment tag (dev | staging | production)
  environment: process.env.NEXT_PUBLIC_ENV ?? 'dev',

  // Endpoint Tempo (OTLP HTTP) — KHÔNG dùng trực tiếp từ browser
  // Browser gọi /api/otel-collector (proxy), proxy mới forward sang đây
  otlpEndpoint:
    process.env.NEXT_PUBLIC_OTLP_ENDPOINT ??
    'https://tempo.your-company.internal/v1/traces',

  // Domains mà FE sẽ tự động inject header traceparent
  // Phải là regex hoặc string match URL của backend/gateway
  propagateTraceHeaderUrls: [
    /your-api-gateway\.company\.com/,
    /localhost/,
  ],
} as const;
```

**Biến môi trường** (`.env.local` hoặc CI/CD secrets):

```env
NEXT_PUBLIC_OTEL_SERVICE_NAME=cs-web-frontend
NEXT_PUBLIC_APP_VERSION=1.2.3
NEXT_PUBLIC_ENV=production
NEXT_PUBLIC_OTLP_ENDPOINT=https://tempo.internal/v1/traces

# Server-side only (không có NEXT_PUBLIC_)
TEMPO_ENDPOINT=https://tempo.internal/v1/traces
```

---

## 4. Khởi tạo SDK (initTelemetry)

**File**: `web/lib/telemetry/index.ts`

```typescript
'use client';

import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch';
import { XMLHttpRequestInstrumentation } from '@opentelemetry/instrumentation-xml-http-request';
import { DocumentLoadInstrumentation } from '@opentelemetry/instrumentation-document-load';
import { UserInteractionInstrumentation } from '@opentelemetry/instrumentation-user-interaction';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  SEMRESATTRS_SERVICE_NAME,
  SEMRESATTRS_SERVICE_VERSION,
  SEMRESATTRS_DEPLOYMENT_ENVIRONMENT,
} from '@opentelemetry/semantic-conventions';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { TELEMETRY_CONFIG } from './config';

let initialized = false;

export function initTelemetry(): void {
  // Guard: chỉ chạy 1 lần, chỉ chạy trên browser (không phải SSR)
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Resource tags — hiển thị trong Grafana Tempo service inventory
  const resource = resourceFromAttributes({
    [SEMRESATTRS_SERVICE_NAME]: TELEMETRY_CONFIG.serviceName,
    [SEMRESATTRS_SERVICE_VERSION]: TELEMETRY_CONFIG.serviceVersion,
    [SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: TELEMETRY_CONFIG.environment,
  });

  // ⚠️ Gửi về /api/otel-collector (proxy local), KHÔNG gửi thẳng sang Tempo
  // Lý do: browser không bỏ qua TLS lỗi, proxy server-side mới làm được
  const otlpUrl = `${window.location.origin}/api/otel-collector`;
  const exporter = new OTLPTraceExporter({ url: otlpUrl });

  // ⚠️ SDK 2.x: spanProcessors được pass qua constructor
  // (API cũ addSpanProcessor() đã bị xóa)
  const provider = new WebTracerProvider({
    resource,
    spanProcessors: [new SimpleSpanProcessor(exporter)],
    // Production: dùng BatchSpanProcessor để giảm số lượng HTTP calls
    // spanProcessors: [new BatchSpanProcessor(exporter)],
  });

  // W3C traceparent header (tiêu chuẩn OpenTelemetry)
  provider.register({
    propagator: new W3CTraceContextPropagator(),
  });

  // Auto-instrumentation — tự động tạo spans cho các event sau:
  registerInstrumentations({
    instrumentations: [
      // Span cho mỗi page load (navigation timing)
      new DocumentLoadInstrumentation(),

      // Span cho click và form submit
      new UserInteractionInstrumentation({
        eventNames: ['click', 'submit'],
      }),

      // Span cho mỗi fetch() call + tự inject traceparent header
      new FetchInstrumentation({
        propagateTraceHeaderCorsUrls: [...TELEMETRY_CONFIG.propagateTraceHeaderUrls],
        clearTimingResources: true,
      }),

      // Span cho XMLHttpRequest (axios, jQuery.ajax)
      new XMLHttpRequestInstrumentation({
        propagateTraceHeaderCorsUrls: [...TELEMETRY_CONFIG.propagateTraceHeaderUrls],
      }),
    ],
  });
}
```

**SimpleSpanProcessor vs BatchSpanProcessor:**

| | SimpleSpanProcessor | BatchSpanProcessor |
|--|--|--|
| Latency | Gửi ngay sau mỗi span | Gửi theo batch (mặc định 512 spans hoặc 5s) |
| Dev | ✅ Dùng để debug — thấy spans ngay | |
| Production | ❌ Tạo nhiều HTTP requests | ✅ Recommend |

---

## 5. TelemetryProvider — wiring vào React tree

**File**: `web/app/providers/TelemetryProvider.tsx`

```tsx
'use client';

import { useEffect } from 'react';
import { initTelemetry } from '@/lib/telemetry';

export function TelemetryProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    // useEffect chỉ chạy trên client, sau khi hydration xong
    // -> đảm bảo initTelemetry() không chạy trên server
    initTelemetry();
  }, []); // empty deps = chỉ chạy 1 lần khi mount

  return <>{children}</>;
}
```

**Wiring vào Providers** (`web/components/providers.tsx`):

```tsx
import { TelemetryProvider } from "@/app/providers/TelemetryProvider";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    // ⬇️ TelemetryProvider bọc ngoài cùng để tất cả components đều được trace
    <TelemetryProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider ...>
          {children}
          <Toaster />
        </ThemeProvider>
      </QueryClientProvider>
    </TelemetryProvider>
  );
}
```

> **Thứ tự wrap quan trọng**: `TelemetryProvider` phải ở **ngoài cùng** để OTel SDK được khởi tạo trước khi bất kỳ component nào render — đảm bảo document-load span được capture ngay từ đầu.

---

## 6. Server-side Proxy — giải quyết vấn đề self-signed cert

**File**: `web/app/api/otel-collector/route.ts`

```typescript
import https from 'node:https';
import { type NextRequest, NextResponse } from 'next/server';

const TEMPO_ENDPOINT =
  process.env.TEMPO_ENDPOINT ?? 'https://tempo.your-company.internal/v1/traces';

// ⚠️ Dev only: Tempo dùng self-signed cert
// Tạo agent scoped trong file này, không ảnh hưởng global Node.js
const devAgent = new https.Agent({ rejectUnauthorized: false });

export async function POST(request: NextRequest): Promise<NextResponse> {
  const rawBody = await request.arrayBuffer();
  const contentType = request.headers.get('content-type') ?? 'application/json';

  const url = new URL(TEMPO_ENDPOINT);

  return new Promise<NextResponse>((resolve) => {
    const options: https.RequestOptions = {
      hostname: url.hostname,
      port: Number(url.port) || 443,
      path: url.pathname,
      method: 'POST',
      // ⚠️ Chỉ dùng devAgent ở môi trường dev
      // Production: bỏ dòng agent này hoặc dùng cert hợp lệ
      agent: process.env.NODE_ENV === 'production' ? undefined : devAgent,
      headers: {
        'Content-Type': contentType,
        'Content-Length': rawBody.byteLength,
      },
    };

    const req = https.request(options, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        resolve(
          new NextResponse(body.length > 0 ? body : null, {
            status: res.statusCode ?? 200,
          }),
        );
      });
    });

    req.on('error', (err) => {
      console.error('[otel-collector] forward error:', err.message);
      resolve(NextResponse.json({ error: err.message }, { status: 502 }));
    });

    req.write(Buffer.from(rawBody));
    req.end();
  });
}
```

> **Tại sao không dùng `fetch()` trong route handler?**  
> `fetch()` trong Node.js không có cách dễ dàng để disable TLS verification. Dùng `https.request` cho phép control agent level.

---

## 7. API Proxy — forward traceparent header

Đây là mấu chốt của distributed tracing: header `traceparent` phải được forward từ browser → Next.js proxy → APISIX/Backend.

**File**: `web/app/api/proxy/route.ts`

```typescript
import { type NextRequest, NextResponse } from 'next/server';

const GATEWAY_BASE = process.env.GATEWAY_BASE_URL ?? 'https://your-api-gateway.company.com';

// Danh sách headers được forward sang upstream
const FORWARD_HEADERS = [
  'authorization',
  'content-type',
  'x-app',          // App identifier
  'x-cid',          // Company/tenant ID
  'x-lang',         // Language
  // ⬇️ W3C Trace Context — KEY của distributed tracing
  'traceparent',    // format: 00-{traceId}-{spanId}-{flags}
  'tracestate',     // vendor-specific trace state
];

async function proxyRequest(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  const path = searchParams.get('path');

  if (!path) {
    return NextResponse.json({ error: 'Missing ?path= parameter' }, { status: 400 });
  }

  const upstreamUrl = `${GATEWAY_BASE}${path}`;

  const headers = new Headers({
    origin: process.env.NEXT_PUBLIC_APP_URL ?? 'https://your-app.company.com',
    referer: `${process.env.NEXT_PUBLIC_APP_URL ?? 'https://your-app.company.com'}/`,
    accept: 'application/json',
  });

  // Forward các headers từ browser, bao gồm traceparent
  for (const key of FORWARD_HEADERS) {
    const val = request.headers.get(key);
    if (val) headers.set(key, val);
  }

  const body =
    request.method !== 'GET' && request.method !== 'HEAD'
      ? await request.text()
      : undefined;

  const upstream = await fetch(upstreamUrl, {
    method: request.method,
    headers,
    body,
  });

  const data = await upstream.text();

  return new NextResponse(data, {
    status: upstream.status,
    headers: {
      'content-type': upstream.headers.get('content-type') ?? 'application/json',
      // Expose traceparent từ upstream response (nếu backend trả về)
      ...(upstream.headers.get('traceparent')
        ? { traceparent: upstream.headers.get('traceparent')! }
        : {}),
    },
  });
}

// Export tất cả HTTP methods
export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
```

**Cách sử dụng từ frontend component:**

```typescript
// Thay vì gọi thẳng gateway:
// fetch('https://api-gateway.company.com/v1/me/profile')

// Gọi qua proxy (traceparent tự động được inject bởi FetchInstrumentation):
fetch(`/api/proxy?path=${encodeURIComponent('/v1/me/profile')}`, {
  headers: {
    'Authorization': `Bearer ${token}`,
    'x-app': 'your-app',
    'x-cid': companyId,
  },
});
```

---

## 8. Utility helpers

**File**: `web/lib/telemetry/utils.ts`

```typescript
import { trace, context } from '@opentelemetry/api';

/**
 * Lấy traceId của span hiện tại (nếu đang trong một active span).
 * Dùng để log ra console hoặc hiển thị cho user khi báo bug.
 */
export function getCurrentTraceId(): string | undefined {
  return trace.getSpan(context.active())?.spanContext().traceId;
}

/**
 * Log lỗi kèm traceId — dùng trong Error Boundary hoặc toast notification.
 * User có thể copy traceId và paste vào Grafana Tempo để support team debug.
 *
 * @returns traceId để hiển thị trong UI (có thể undefined nếu OTel chưa init)
 */
export function logErrorWithTrace(error: unknown): string | undefined {
  const traceId = getCurrentTraceId();
  console.error('[Error]', { traceId, error });
  return traceId;
}
```

**Ví dụ tích hợp vào Error Boundary:**

```tsx
import { logErrorWithTrace } from '@/lib/telemetry/utils';

class AppErrorBoundary extends React.Component {
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    const traceId = logErrorWithTrace(error);

    // Hiển thị cho user
    toast.error(
      `Đã xảy ra lỗi${traceId ? `. Mã lỗi: ${traceId.slice(0, 8)}` : ''}`,
      { description: 'Vui lòng thử lại hoặc liên hệ support.' }
    );
  }
}
```

**Tạo span thủ công cho business logic quan trọng:**

```typescript
import { trace } from '@opentelemetry/api';

const tracer = trace.getTracer('your-app-frontend');

async function createBooking(data: BookingData) {
  const span = tracer.startSpan('booking.create', {
    attributes: {
      'booking.service_id': data.serviceId,
      'booking.user_id': data.userId,
    },
  });

  try {
    const result = await fetch('/api/proxy?path=/v1/bookings', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    span.setAttribute('http.status_code', result.status);
    return result;
  } catch (err) {
    span.recordException(err as Error);
    span.setStatus({ code: SpanStatusCode.ERROR });
    throw err;
  } finally {
    span.end(); // PHẢI gọi end() để span được export
  }
}
```

---

## 9. Demo page — kiểm tra trace end-to-end

Project có sẵn một trang demo tại `/trace-demo` để kiểm tra toàn bộ pipeline trước khi integrate vào production code.

**File**: `web/app/trace-demo/page.tsx`

Trang này cho phép:
1. **Login PKCE flow** → lấy access_token
2. **Gọi API thật** → xem traceparent được inject tự động
3. **Gọi lỗi có chủ ý** (401, 404) → verify error spans trong Tempo
4. **Hiển thị Trace ID** ngay trên UI → copy paste vào Grafana Tempo

**Cách sử dụng demo page:**

```
1. Truy cập http://localhost:3000/trace-demo
2. Nhập credentials và click Login
3. Click nút "GET /api/me/profile" (hoặc bất kỳ API nào)
4. Bảng Request Log hiện Trace ID
5. Mở Grafana → Explore → Tempo → Search by Trace ID → paste
6. Expect thấy spans: FE span + Backend spans cùng Trace ID
```

**Verify trong DevTools:**
```
Network tab → request tới /api/proxy → Request Headers
traceparent: 00-{32 hex chars}-{16 hex chars}-01
              version-{traceId}   -{spanId}     -{flags}
```

---

## 10. Next.config — Turbopack compatibility

**File**: `web/next.config.ts`

```typescript
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone", // Docker deployment

  // Next.js 15+ dùng Turbopack mặc định.
  // OTel SDK có dùng Node.js built-ins (node:https, node:crypto) —
  // Turbopack handle tự động, không cần webpack fallback như Next.js < 15.
  turbopack: {},
};

export default nextConfig;
```

> **Nếu dùng Next.js 14 (webpack)**: cần thêm webpack fallback cho Node.js built-ins:
> ```typescript
> webpack: (config, { isServer }) => {
>   if (!isServer) {
>     config.resolve.fallback = {
>       ...config.resolve.fallback,
>       https: false,
>       http: false,
>       crypto: false,
>     };
>   }
>   return config;
> },
> ```

---

## 11. Middleware / Router — mở public path cho demo

**File**: `web/proxy.ts` (Next.js middleware)

```typescript
// Thêm path demo vào PUBLIC_PATHS để không bị redirect về login
const PUBLIC_PATHS = ["/", "/login", "/register", "/forgot-password", "/trace-demo"];
```

---

## 12. Infra — LGTM Stack (Tempo + Mimir)

### Tempo config (`devops/tempo/tempo-config.yml`)

```yaml
server:
  http_listen_port: 3200

distributor:
  receivers:
    otlp:
      protocols:
        http:
          endpoint: "0.0.0.0:4318"  # Frontend proxy gửi về đây
        grpc:
          endpoint: "0.0.0.0:4317"  # Backend Go OTel SDK dùng gRPC

ingester:
  trace_idle_period: 10s
  max_block_duration: 5m

compactor:
  compaction:
    block_retention: 336h  # 14 ngày

storage:
  trace:
    backend: local
    local:
      path: /tmp/tempo/blocks
    wal:
      path: /tmp/tempo/wal

# Tự động generate service graph metrics từ traces
metrics_generator:
  enabled: true
  processor:
    service_graphs:
      dimensions: [http.method, http.status_code]
    span_metrics:
      dimensions: [http.method, http.route]
  storage:
    path: /tmp/tempo/generator/wal
    remote_write:
      - url: http://mimir:9009/api/v1/push
```

### docker-compose service

```yaml
tempo:
  image: grafana/tempo:2.4.0
  container_name: app-tempo
  ports:
    - "3200:3200"  # Tempo HTTP API
    - "4317:4317"  # OTLP gRPC (backend)
    - "4318:4318"  # OTLP HTTP (frontend proxy)
  volumes:
    - ./tempo/tempo-config.yml:/etc/tempo/config.yml:ro
    - tempo_data:/tmp/tempo
  command: -config.file=/etc/tempo/config.yml
  depends_on:
    - mimir
  networks:
    - app-network
```

### Grafana datasource — Tempo với correlations

```yaml
- name: Tempo
  type: tempo
  uid: tempo
  url: http://tempo:3200
  access: proxy
  jsonData:
    # Traces → Logs: click "Logs" trong trace view → nhảy sang Loki
    tracesToLogsV2:
      datasourceUid: loki
      customQuery: true
      query: '{container="your-api"} | json | trace_id=`${__trace.traceId}`'

    # Traces → Metrics: xem span metrics trong Mimir
    tracesToMetrics:
      datasourceUid: mimir
      queries:
        - name: Request Rate
          query: 'rate(traces_spanmetrics_calls_total{$__tags}[5m])'

    # Service Map từ metrics_generator
    serviceMap:
      datasourceUid: mimir

    nodeGraph:
      enabled: true
```

### Grafana datasource — Loki với derived field → Tempo

```yaml
- name: Loki
  type: loki
  uid: loki
  url: http://loki:3100
  jsonData:
    derivedFields:
      - name: TraceID
        # Regex match trace_id field trong JSON log
        matcherRegex: '"trace_id":"([a-f0-9]{32})"'
        url: "${__value.raw}"
        datasourceUid: tempo  # Click TraceID → mở Tempo
```

### Mimir config (`devops/mimir/mimir-config.yml`)

```yaml
target: all
multitenancy_enabled: false

server:
  http_listen_port: 9009

blocks_storage:
  backend: filesystem
  filesystem:
    dir: /data/blocks

ingester:
  ring:
    replication_factor: 1

store_gateway:
  sharding_ring:
    replication_factor: 1

compactor:
  data_dir: /data/compactor

ruler_storage:
  backend: filesystem
  filesystem:
    dir: /data/rules
```

### Prometheus remote_write → Mimir

```yaml
# devops/prometheus/prometheus.yml
remote_write:
  - url: http://mimir:9009/api/v1/push
    send_exemplars: true  # Metrics → Traces correlation

# Thêm flag vào prometheus command:
# --enable-feature=exemplar-storage
```

---

## 13. Luồng dữ liệu end-to-end

```
① User click button
       │
       ▼
② UserInteractionInstrumentation tạo span "click /booking/confirm"
       │
       ▼
③ FetchInstrumentation tạo child span cho fetch() → inject header:
   traceparent: 00-abc123-def456-01
       │
       ▼
④ Request: Browser → /api/proxy?path=/v1/bookings (Next.js)
       │
       │  proxy.ts forward header traceparent
       ▼
⑤ Request: Next.js → APISIX Gateway
   Header: traceparent: 00-abc123-def456-01
       │
       │  APISIX propagate traceparent sang backend
       ▼
⑥ Request: APISIX → Backend (Go)
   tracer.go extract traceparent → tạo child span
   logger.go ghi log: {"trace_id": "abc123", "msg": "booking created"}
       │
       ▼
⑦ Spans được export:
   - FE spans → /api/otel-collector → Tempo:4318
   - BE spans → Tempo:4317 (gRPC)
       │
       ▼
⑧ Grafana Tempo: search by traceId "abc123"
   → Thấy span tree: FE click → FE fetch → BE handler → DB query
       │
       ▼
⑨ Click "Logs" trong trace view
   → Grafana Loki: filter {trace_id="abc123"}
   → Thấy log lines từ backend với cùng traceId
```

---

## 14. Checklist tích hợp vào dự án công ty

### A. Frontend (Next.js)

- [ ] Cài 12 packages OpenTelemetry (xem [Section 2](#2-dependencies-cần-cài))
- [ ] Tạo `lib/telemetry/config.ts` — cập nhật `serviceName`, `propagateTraceHeaderUrls`
- [ ] Tạo `lib/telemetry/index.ts` — `initTelemetry()` function
- [ ] Tạo `lib/telemetry/utils.ts` — `logErrorWithTrace()`, `getCurrentTraceId()`
- [ ] Tạo `app/providers/TelemetryProvider.tsx`
- [ ] Wrap `TelemetryProvider` vào root providers
- [ ] Tạo `app/api/otel-collector/route.ts` — server-side proxy
- [ ] Tạo `app/api/proxy/route.ts` — forward `traceparent` header (nếu cần proxy)
- [ ] Cập nhật `next.config.ts` — thêm `turbopack: {}` (Next.js 15+)
- [ ] Cập nhật middleware — thêm `/trace-demo` vào PUBLIC_PATHS (nếu có demo page)
- [ ] Thêm env vars vào `.env.local` và CI/CD secrets
- [ ] Verify: DevTools → Network → request headers có `traceparent`

### B. Backend (Go / Node.js)

- [ ] Cập nhật OTLP endpoint: `jaeger:4318` → `tempo:4318`
- [ ] Đổi log field từ `correlation_id` → `trace_id` (chuẩn OTel)
- [ ] Thêm exemplar vào Prometheus counters quan trọng (booking, error)
- [ ] Verify: logs có `trace_id` field → Loki derived field hoạt động

### C. Infrastructure

- [ ] Deploy Tempo (xem [Section 12](#12-infra--lgtm-stack-tempo--mimir))
- [ ] Deploy Mimir
- [ ] Cập nhật Grafana datasources (Tempo, Mimir, Loki)
- [ ] Cấu hình correlations (Traces↔Logs, Metrics↔Traces)
- [ ] Cập nhật Prometheus remote_write → Mimir + bật exemplar-storage flag
- [ ] Test: `curl http://tempo:3200/ready` trả `ready`
- [ ] Test: `curl http://mimir:9009/ready` trả `ready`

### D. Verify end-to-end

- [ ] Mở `/trace-demo` (hoặc trang thật), thực hiện 1 action
- [ ] Copy Trace ID từ UI (hoặc DevTools → Network → traceparent header)
- [ ] Grafana → Explore → Tempo → Search by Trace ID → Run query
- [ ] Confirm thấy spans từ **cả FE và Backend** với cùng Trace ID
- [ ] Click "Logs" trong trace view → confirm Loki hiện logs cùng `trace_id`
- [ ] Click exemplar trong metric graph → confirm nhảy sang Tempo trace

---

## 15. Troubleshooting thường gặp

### ❌ Spans không hiện trong Tempo

**Nguyên nhân thường gặp:**
1. `initTelemetry()` không được gọi (TelemetryProvider chưa wrap)
2. `/api/otel-collector` route bị lỗi → check Next.js server logs
3. Tempo chưa sẵn sàng → `curl http://tempo:3200/ready`
4. Self-signed cert → kiểm tra `rejectUnauthorized: false` ở dev

**Debug:**
```typescript
// Thêm vào initTelemetry() để verify SDK khởi tạo thành công
console.log('[OTel] Telemetry initialized, sending to:', otlpUrl);

// Kiểm tra span được tạo
const span = trace.getTracer('debug').startSpan('test-span');
console.log('[OTel] Test span traceId:', span.spanContext().traceId);
span.end();
```

### ❌ traceparent không xuất hiện trong request headers

**Nguyên nhân:** Domain chưa được thêm vào `propagateTraceHeaderUrls`

```typescript
// Kiểm tra regex có match URL đang dùng không
const url = 'https://your-api-gateway.company.com/v1/me';
const patterns = TELEMETRY_CONFIG.propagateTraceHeaderUrls;
console.log(patterns.some(p => p.test(url))); // phải là true
```

### ❌ Loki không tìm thấy log khi click "Logs" trong trace view

**Nguyên nhân:** Backend log `trace_id` format khác với OTel format

- OTel traceId: 32 hex characters lowercase (ví dụ: `4bf92f3577b34da6a3ce929d0e0e4736`)
- Kiểm tra log thực tế: `docker logs booking-api 2>&1 | grep trace_id | head -5`
- Cập nhật `derivedFields.matcherRegex` trong Loki datasource config cho đúng field name

### ❌ TypeError: Cannot read properties of undefined (reading 'spanProcessors')

**Nguyên nhân:** Dùng API cũ của SDK 1.x với SDK 2.x

```typescript
// ❌ SDK 1.x (cũ)
const provider = new WebTracerProvider({ resource });
provider.addSpanProcessor(new SimpleSpanProcessor(exporter));

// ✅ SDK 2.x (mới)
const provider = new WebTracerProvider({
  resource,
  spanProcessors: [new SimpleSpanProcessor(exporter)],
});
```

### ❌ Module not found: Can't resolve 'https'

**Nguyên nhân:** Next.js 14 webpack cần fallback, Next.js 15+ Turbopack không cần

- Nếu dùng Next.js 14: thêm webpack fallback (xem [Section 10](#10-nextconfig--turbopack-compatibility))
- Nếu dùng Next.js 15+: thêm `turbopack: {}` vào `next.config.ts`

---

## Ports tham khảo (local dev)

| Service | Port | Endpoint |
|---------|------|----------|
| Next.js (dev) | 3000 | http://localhost:3000 |
| Grafana | 3000 | http://localhost:3000 |
| Loki | 3100 | http://localhost:3100 |
| Tempo | 3200 | http://localhost:3200 |
| Mimir | 9009 | http://localhost:9009 |
| Prometheus | 9090 | http://localhost:9090 |
| Tempo OTLP HTTP | 4318 | http://localhost:4318/v1/traces |
| Tempo OTLP gRPC | 4317 | http://localhost:4317 |

> ⚠️ Nếu Grafana và Next.js dev server đều dùng port 3000, đổi một trong hai (Grafana thường để 3001 trong dev).

---

## Tài liệu tham khảo

- [OpenTelemetry JS SDK — Web](https://opentelemetry.io/docs/languages/js/getting-started/browser/)
- [OTel SDK 2.x Migration Guide](https://github.com/open-telemetry/opentelemetry-js/blob/main/CHANGELOG.md)
- [Grafana Tempo docs](https://grafana.com/docs/tempo/latest/)
- [Grafana Mimir docs](https://grafana.com/docs/mimir/latest/)
- [TraceQL reference](https://grafana.com/docs/tempo/latest/traceql/)
- [W3C Trace Context spec](https://www.w3.org/TR/trace-context/)
- [Exemplars in Prometheus](https://prometheus.io/docs/instrumenting/exposition_formats/#openmetrics-text-format)
- [Building Unified Observability with LGTM Stack](https://community.grafana.com/t/building-unified-observability-with-the-lgtm-stack/157752)
