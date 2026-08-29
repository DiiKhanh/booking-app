# Plan: Nâng cấp Observability Stack lên LGTM

> Reference: [Building Unified Observability with the LGTM Stack](https://community.grafana.com/t/building-unified-observability-with-the-lgtm-stack/157752)

## LGTM là gì?

| Chữ cái | Công nghệ | Vai trò |
|---------|-----------|---------|
| **L** | Loki | Log aggregation |
| **G** | Grafana | Unified visualization & alerting |
| **T** | Tempo | Distributed tracing |
| **M** | Mimir | Long-term scalable metrics storage |

---

## Gap Analysis — Current vs Target

| Signal | Current | Target (LGTM) | Trạng thái |
|--------|---------|---------------|------------|
| Logs | Loki 3.0 + Promtail | Loki 3.0 + Promtail | ✅ Đã có |
| Visualization | Grafana 10.4 | Grafana 10.4+ | ✅ Đã có |
| Traces | **Jaeger** all-in-one | **Tempo** | ❌ Cần thay |
| Metrics storage | Prometheus local (15d) | **Mimir** (long-term, HA) | ❌ Cần thêm |
| Metrics → Traces | Chưa có exemplars | Exemplars qua Mimir | ❌ Cần thêm |
| Traces → Metrics | Chưa có | Service Graphs từ Tempo | ❌ Cần thêm |

---

## Phase 1 — Thêm Mimir (Long-term Metrics Storage)

### Vấn đề hiện tại
Prometheus chỉ giữ 15 ngày data, không HA, không scale, bottleneck khi query lớn.

### Mimir mang lại gì
- Lưu trữ metrics dài hạn (không giới hạn)
- Compatible hoàn toàn với Prometheus API
- Hỗ trợ exemplars (cầu nối Metrics → Traces)
- Tương lai: horizontal scaling, multi-tenancy

### Files cần tạo/sửa

```
devops/
├── mimir/
│   └── mimir-config.yml          # NEW
└── docker-compose.yml            # Thêm service mimir
devops/prometheus/prometheus.yml  # Thêm remote_write
devops/grafana/provisioning/datasources/all.yml  # Thêm Mimir datasource
```

### `devops/mimir/mimir-config.yml`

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

### Cập nhật `devops/prometheus/prometheus.yml`

Thêm vào cuối file:

```yaml
remote_write:
  - url: http://mimir:9009/api/v1/push
    send_exemplars: true   # bật để link Metrics → Traces

# Thêm flag vào prometheus command trong docker-compose:
# --enable-feature=exemplar-storage
```

### Thêm Mimir service vào `docker-compose.yml`

```yaml
mimir:
  image: grafana/mimir:2.12.0
  container_name: booking-mimir
  ports:
    - "9009:9009"
  volumes:
    - ./mimir/mimir-config.yml:/etc/mimir/config.yml:ro
    - mimir_data:/data
  command: -config.file=/etc/mimir/config.yml
  networks:
    - booking-network
```

### Thêm Mimir datasource vào Grafana

```yaml
- name: Mimir
  type: prometheus
  uid: mimir
  url: http://mimir:9009/prometheus
  isDefault: true      # Thay Prometheus làm default
  access: proxy
  jsonData:
    timeInterval: 10s
    httpMethod: POST
    exemplarTraceIdDestinations:
      - name: traceID
        datasourceUid: tempo
```

---

## Phase 2 — Thay Jaeger bằng Tempo

### Vấn đề hiện tại
Jaeger all-in-one không scale, không có TraceQL, không tích hợp service graphs native với Grafana.

### Tempo mang lại gì
- TraceQL: ngôn ngữ query mạnh hơn Jaeger
- Service Graphs tự động → đẩy metrics vào Mimir
- Native integration với Grafana (cùng Grafana Labs)
- Object-storage backend khi scale lên production

### Files cần tạo/sửa

```
devops/
├── tempo/
│   └── tempo-config.yml          # NEW
└── docker-compose.yml            # Xóa jaeger, thêm tempo
devops/grafana/provisioning/datasources/all.yml  # Xóa jaeger, thêm tempo + correlations
```

### `devops/tempo/tempo-config.yml`

```yaml
server:
  http_listen_port: 3200

distributor:
  receivers:
    otlp:
      protocols:
        http:
          endpoint: "0.0.0.0:4318"
        grpc:
          endpoint: "0.0.0.0:4317"

ingester:
  trace_idle_period: 10s
  max_block_duration: 5m

compactor:
  compaction:
    block_retention: 336h   # 14 ngày

storage:
  trace:
    backend: local
    local:
      path: /tmp/tempo/blocks
    wal:
      path: /tmp/tempo/wal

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
      - url: http://mimir:9009/api/v1/push   # Service graphs → Mimir
```

### Thay Jaeger → Tempo trong `docker-compose.yml`

Xóa:
```yaml
# jaeger: (xóa toàn bộ service này)
```

Thêm:
```yaml
tempo:
  image: grafana/tempo:2.4.0
  container_name: booking-tempo
  ports:
    - "3200:3200"   # Tempo HTTP API
    - "4317:4317"   # OTLP gRPC
    - "4318:4318"   # OTLP HTTP
  volumes:
    - ./tempo/tempo-config.yml:/etc/tempo/config.yml:ro
    - tempo_data:/tmp/tempo
  command: -config.file=/etc/tempo/config.yml
  depends_on:
    - mimir
  networks:
    - booking-network
```

### Thay Jaeger → Tempo datasource trong Grafana

Xóa datasource `Jaeger`, thêm:

```yaml
- name: Tempo
  type: tempo
  uid: tempo
  url: http://tempo:3200
  access: proxy
  jsonData:
    tracesToLogsV2:
      datasourceUid: loki
      customQuery: true
      query: '{container="booking-api"} | json | trace_id=`${__trace.traceId}`'
    tracesToMetrics:
      datasourceUid: mimir
      queries:
        - name: Request Rate
          query: 'rate(traces_spanmetrics_calls_total{$__tags}[5m])'
    serviceMap:
      datasourceUid: mimir
    nodeGraph:
      enabled: true
    traceQuery:
      timeShiftEnabled: true
      spanStartTimeShift: "-1h"
      spanEndTimeShift: "1h"
```

Cập nhật Loki derived fields (đổi `datasourceUid` từ `jaeger` → `tempo`):

```yaml
derivedFields:
  - name: TraceID
    matcherRegex: '"correlation_id":"([a-f0-9-]{36})"'
    url: "${__value.raw}"
    datasourceUid: tempo   # was: jaeger
```

---

## Phase 3 — Cập nhật Backend Instrumentation

### Thay đổi 1: Đổi endpoint Jaeger → Tempo

File: `backend/internal/observability/tracer.go`

```go
// Chỉ đổi endpoint, giữ nguyên toàn bộ OTel code
otlphttp.WithEndpoint("tempo:4318"),  // was: jaeger:4318
```

### Thay đổi 2: Thêm Exemplars vào metrics

File: `backend/internal/handler/booking_handler.go`

Thêm exemplar khi increment counter để Grafana có thể click từ metric spike → trace:

```go
import (
    "go.opentelemetry.io/otel/trace"
    "github.com/prometheus/client_golang/prometheus"
)

// Trong CreateBooking handler, sau khi booking được tạo:
span := trace.SpanFromContext(ctx)
traceID := span.SpanContext().TraceID().String()

if traceID != "" {
    BookingsCreatedTotal.With(labels).(prometheus.ExemplarAdder).AddWithExemplar(
        1,
        prometheus.Labels{"traceID": traceID},
    )
} else {
    BookingsCreatedTotal.With(labels).Inc()
}
```

Làm tương tự cho `BookingConflictsTotal`.

### Thay đổi 3: Align TraceID field trong logs

File: `backend/internal/middleware/logger.go`

Đảm bảo log field tên là `trace_id` (chuẩn OTel) thay vì `correlation_id` để Loki → Tempo correlation hoạt động chính xác:

```go
zap.String("trace_id", span.SpanContext().TraceID().String()),
```

---

## Phase 4 — Wire Correlations trong Grafana

Đây là giá trị cốt lõi của LGTM: **3 tín hiệu liên kết nhau**.

```
Metrics (Mimir)
    │ exemplar click
    ▼
Traces (Tempo) ◄──────── Logs (Loki)
    │ TraceID filter        derived field
    │
    ▼ service graphs
Metrics (Mimir)
```

| From | To | Cơ chế | Config location |
|------|----|--------|-----------------|
| Metrics → Traces | Tempo | Exemplars + `exemplarTraceIdDestinations` | Mimir datasource |
| Traces → Logs | Loki | TraceID filter `tracesToLogsV2` | Tempo datasource |
| Logs → Traces | Tempo | Derived field `correlation_id` / `trace_id` | Loki datasource |
| Traces → Metrics | Mimir | `metrics_generator` service graphs | Tempo config |

---

## Phase 5 — Thêm Dashboards mới

### Dashboard 05: Traces Overview

File: `devops/grafana/provisioning/dashboards/05-traces-overview.json`

Panels:
- Service Graph (node graph từ Tempo metrics_generator)
- P50/P95/P99 latency per service (từ `traces_spanmetrics_duration_seconds`)
- Request rate per operation (từ `traces_spanmetrics_calls_total`)
- Error rate per service
- Top slow traces (TraceQL: `{duration > 1s}`)

### Dashboard 06: Correlation Explorer

File: `devops/grafana/provisioning/dashboards/06-correlations.json`

Panels:
- Booking rate (Mimir) với exemplar scatter plot
- Error log stream (Loki) filter by time range
- Active traces panel (Tempo TraceQL)
- Split-view: metric spike → linked trace → correlated logs

### Cập nhật Dashboard 01: API Overview

Thêm vào panels hiện có:
- Exemplar mode cho `stayease_bookings_created_total` panel
- Link "View Trace" từ metric panel

---

## Thứ tự Implement

```
[x] Đọc plan này
[ ] Phase 1: Mimir
    [ ] Tạo devops/mimir/mimir-config.yml
    [ ] Cập nhật docker-compose.yml (thêm mimir service + volume)
    [ ] Cập nhật prometheus.yml (thêm remote_write + exemplar-storage flag)
    [ ] Cập nhật datasources/all.yml (thêm Mimir)
    [ ] Test: docker compose up -d mimir && curl http://localhost:9009/ready

[ ] Phase 2: Tempo
    [ ] Tạo devops/tempo/tempo-config.yml
    [ ] Cập nhật docker-compose.yml (xóa jaeger, thêm tempo + volume)
    [ ] Cập nhật datasources/all.yml (xóa jaeger, thêm tempo với correlations)
    [ ] Test: docker compose up -d tempo && curl http://localhost:3200/ready

[ ] Phase 3: Backend
    [ ] Sửa tracer.go: đổi endpoint → tempo:4318
    [ ] Sửa booking_handler.go: thêm exemplars
    [ ] Sửa logger middleware: đồng bộ field name trace_id
    [ ] Test: make server → gửi request → check Tempo UI

[ ] Phase 4: Correlations
    [ ] Verify Metrics → Traces (click exemplar trong Grafana)
    [ ] Verify Traces → Logs (click "Logs" trong trace view)
    [ ] Verify Logs → Traces (click TraceID trong log line)
    [ ] Verify Service Graph hiện trong Tempo datasource

[ ] Phase 5: Dashboards
    [ ] Tạo 05-traces-overview.json
    [ ] Tạo 06-correlations.json
    [ ] Update 01-api-overview.json (thêm exemplars)
```

---

## Ports sau khi hoàn thành

| Service | Port | URL |
|---------|------|-----|
| Grafana | 3000 | http://localhost:3000 |
| Loki | 3100 | http://localhost:3100 |
| Tempo | 3200 | http://localhost:3200 |
| Mimir | 9009 | http://localhost:9009 |
| Prometheus | 9090 | http://localhost:9090 (vẫn giữ) |
| Alertmanager | 9093 | http://localhost:9093 |

> Prometheus vẫn giữ để scrape metrics và remote_write sang Mimir. Grafana sẽ query Mimir thay vì query Prometheus trực tiếp.

---

## Rủi ro & Lưu ý

| Rủi ro | Giải pháp |
|--------|-----------|
| Mimir single-binary không production-ready | OK cho dev/demo; dùng distributed mode + object storage (S3/GCS) cho production |
| Tempo local storage mất data khi restart | Mount volume `tempo_data:/tmp/tempo` trong docker-compose |
| Exemplars cần flag đặc biệt | Thêm `--enable-feature=exemplar-storage` vào Prometheus command |
| `correlation_id` (UUID) khác `trace_id` (OTel format) | Align field name trong logger middleware — dùng `trace_id` chuẩn OTel |
| Grafana 10.4 có bug health check Jaeger datasource | Không ảnh hưởng vì xóa Jaeger |
| Tempo `metrics_generator` cần Mimir chạy trước | Thêm `depends_on: mimir` vào tempo service |

---

## Tham khảo

- [Grafana Mimir docs](https://grafana.com/docs/mimir/latest/)
- [Grafana Tempo docs](https://grafana.com/docs/tempo/latest/)
- [Exemplars in Prometheus](https://prometheus.io/docs/instrumenting/exposition_formats/#openmetrics-text-format)
- [TraceQL reference](https://grafana.com/docs/tempo/latest/traceql/)
- [Original blog post](https://community.grafana.com/t/building-unified-observability-with-the-lgtm-stack/157752)
