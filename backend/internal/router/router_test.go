package router_test

import (
	"booking-app/internal/domain"
	"booking-app/internal/handler"
	tokenpkg "booking-app/internal/infrastructure/jwt"
	"booking-app/internal/router"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
)

const (
	anonymous   = ""
	callerID    = "11111111-1111-4111-8111-111111111111"
	otherUserID = "22222222-2222-4222-8222-222222222222"
	bookingBody = `{"user_id":"` + otherUserID + `","room_id":1,"start_date":"2030-01-01","end_date":"2030-01-02"}`
)

// recordingBookingSvc records the writes that reach the booking service.
// Methods that no test should reach are left to the nil embedded interface.
type recordingBookingSvc struct {
	handler.BookingServiceInterface
	created []domain.CreateBookingInput
}

func (s *recordingBookingSvc) CreateBooking(_ context.Context, input domain.CreateBookingInput) (*domain.Booking, error) {
	s.created = append(s.created, input)
	return &domain.Booking{ID: 1, UserID: input.UserID, RoomID: input.RoomID}, nil
}

type testAPI struct {
	engine   *gin.Engine
	bookings *recordingBookingSvc
	tokens   *tokenpkg.TokenManager
}

// newTestAPI builds the production route table. Only the booking handler has a
// service behind it: every other request used here must be rejected by routing
// or middleware before a handler runs.
func newTestAPI(t *testing.T) testAPI {
	t.Helper()
	gin.SetMode(gin.TestMode)

	mr := miniredis.RunT(t)
	redisClient := redis.NewClient(&redis.Options{Addr: mr.Addr()})
	t.Cleanup(func() { _ = redisClient.Close() })

	tokens := tokenpkg.NewTokenManager("test-secret-key-32-bytes-minimum!", time.Minute, time.Hour)
	bookings := &recordingBookingSvc{}

	engine := router.New(
		handler.NewBookingHandler(bookings),
		nil, nil, nil, nil, nil, nil, nil,
		tokens,
		[]string{"http://localhost:3000"},
		nil,
		redisClient,
		1000, 1000,
		nil, nil, nil, nil,
	)

	return testAPI{engine: engine, bookings: bookings, tokens: tokens}
}

func (a testAPI) do(t *testing.T, role domain.Role, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if role != anonymous {
		token, err := a.tokens.GenerateAccessToken(callerID, string(role))
		if err != nil {
			t.Fatalf("generate token: %v", err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	a.engine.ServeHTTP(w, req)
	return w
}

func TestRouter_RemovedWriteRoutesAreNotFoundForEveryCaller(t *testing.T) {
	paths := []string{"/api/bookings", "/api/admin/init", "/api/v1/admin/init"}
	roles := []domain.Role{anonymous, domain.RoleGuest, domain.RoleOwner, domain.RoleAdmin}

	for _, path := range paths {
		for _, role := range roles {
			t.Run(path+" as "+string(role), func(t *testing.T) {
				api := newTestAPI(t)

				w := api.do(t, role, http.MethodPost, path, bookingBody)

				if w.Code != http.StatusNotFound {
					t.Errorf("expected 404, got %d: %s", w.Code, w.Body.String())
				}
				if len(api.bookings.created) != 0 {
					t.Errorf("booking service was reached: %+v", api.bookings.created)
				}
			})
		}
	}
}

// A new anonymous write route has to be added to this list deliberately.
func TestRouter_AnonymousWritesAreRejectedOutsideAuthRoutes(t *testing.T) {
	public := map[string]bool{
		"POST /api/v1/auth/register":        true,
		"POST /api/v1/auth/login":           true,
		"POST /api/v1/auth/refresh":         true,
		"POST /api/v1/auth/forgot-password": true,
		"POST /api/v1/auth/reset-password":  true,
	}
	api := newTestAPI(t)

	for _, route := range api.engine.Routes() {
		name := route.Method + " " + route.Path
		if route.Method == http.MethodGet || public[name] {
			continue
		}
		t.Run(name, func(t *testing.T) {
			path := strings.ReplaceAll(route.Path, ":id", "1")

			w := api.do(t, anonymous, route.Method, path, bookingBody)

			if w.Code != http.StatusUnauthorized {
				t.Errorf("expected 401, got %d: %s", w.Code, w.Body.String())
			}
		})
	}
}

func TestRouter_RoleScopedRoutesRejectOtherRoles(t *testing.T) {
	cases := []struct {
		prefix    string
		forbidden []domain.Role
	}{
		{prefix: "/api/v1/owner/", forbidden: []domain.Role{domain.RoleGuest, domain.RoleAdmin}},
		{prefix: "/api/v1/admin/", forbidden: []domain.Role{domain.RoleGuest, domain.RoleOwner}},
	}
	api := newTestAPI(t)

	for _, tc := range cases {
		checked := 0
		for _, route := range api.engine.Routes() {
			if !strings.HasPrefix(route.Path, tc.prefix) {
				continue
			}
			checked++
			for _, role := range tc.forbidden {
				t.Run(route.Method+" "+route.Path+" as "+string(role), func(t *testing.T) {
					path := strings.ReplaceAll(route.Path, ":id", "1")

					w := api.do(t, role, route.Method, path, "")

					if w.Code != http.StatusForbidden {
						t.Errorf("expected 403, got %d: %s", w.Code, w.Body.String())
					}
				})
			}
		}
		if checked == 0 {
			t.Errorf("no routes registered under %s", tc.prefix)
		}
	}
}

func TestRouter_CreateBookingUsesTokenIdentityNotBody(t *testing.T) {
	for _, role := range []domain.Role{domain.RoleGuest, domain.RoleOwner, domain.RoleAdmin} {
		t.Run(string(role), func(t *testing.T) {
			api := newTestAPI(t)

			w := api.do(t, role, http.MethodPost, "/api/v1/bookings", bookingBody)

			if w.Code != http.StatusCreated {
				t.Fatalf("expected 201, got %d: %s", w.Code, w.Body.String())
			}
			if len(api.bookings.created) != 1 || api.bookings.created[0].UserID != callerID {
				t.Errorf("expected one booking for %s, got %+v", callerID, api.bookings.created)
			}
		})
	}
}
