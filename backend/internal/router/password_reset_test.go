package router_test

import (
	"booking-app/internal/domain"
	"booking-app/internal/handler"
	tokenpkg "booking-app/internal/infrastructure/jwt"
	"booking-app/internal/observability"
	"booking-app/internal/repository"
	"booking-app/internal/router"
	"booking-app/internal/service"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
)

const (
	fixtureEmail    = "guest@example.com"
	fixturePassword = "OriginalPass123"

	outstandingToken = "outstanding-reset-token"
	expiredToken     = "expired-reset-token"
	usedToken        = "used-reset-token"
)

// The fakes embed the repository interfaces so that an unexpected call panics.
type fakeUsers struct {
	repository.UserRepository
	user domain.User
}

func (f *fakeUsers) FindUserByEmail(_ context.Context, email string) (*domain.User, error) {
	if email != f.user.Email {
		return nil, fmt.Errorf("user not found: %w", domain.ErrNotFound)
	}
	u := f.user
	return &u, nil
}

func (f *fakeUsers) UpdateUserPassword(_ context.Context, _, passwordHash string) error {
	f.user.PasswordHash = passwordHash
	return nil
}

type fakeTokens struct{ repository.TokenRepository }

func (fakeTokens) CreateRefreshToken(context.Context, *domain.RefreshToken) error { return nil }

type fakeResets struct {
	byHash map[string]*domain.PasswordReset
}

func (f *fakeResets) Create(_ context.Context, reset *domain.PasswordReset) error {
	reset.ID = int64(len(f.byHash) + 1)
	f.byHash[reset.TokenHash] = reset
	return nil
}

func (f *fakeResets) FindByTokenHash(_ context.Context, hash string) (*domain.PasswordReset, error) {
	pr, ok := f.byHash[hash]
	if !ok {
		return nil, fmt.Errorf("reset token not found: %w", domain.ErrNotFound)
	}
	return pr, nil
}

func (f *fakeResets) MarkUsed(context.Context, int64) error { return nil }

// newResetFixture builds the production router over one Guest account that has
// an outstanding, an expired and an already used reset token on record.
func newResetFixture(t *testing.T) (*gin.Engine, *fakeUsers, *fakeResets) {
	t.Helper()
	gin.SetMode(gin.TestMode)

	hash, err := bcrypt.GenerateFromPassword([]byte(fixturePassword), bcrypt.MinCost)
	if err != nil {
		t.Fatalf("hash fixture password: %v", err)
	}
	users := &fakeUsers{user: domain.User{ID: "guest-1", Email: fixtureEmail, PasswordHash: string(hash), Role: domain.RoleGuest, IsActive: true}}

	now := time.Now()
	resets := &fakeResets{byHash: map[string]*domain.PasswordReset{}}
	for raw, pr := range map[string]domain.PasswordReset{
		outstandingToken: {ExpiresAt: now.Add(time.Hour)},
		expiredToken:     {ExpiresAt: now.Add(-time.Minute)},
		usedToken:        {ExpiresAt: now.Add(time.Hour), UsedAt: &now},
	} {
		sum := sha256.Sum256([]byte(raw))
		pr.UserID, pr.TokenHash = users.user.ID, hex.EncodeToString(sum[:])
		if err := resets.Create(context.Background(), &pr); err != nil {
			t.Fatalf("seed reset token: %v", err)
		}
	}

	tokenMgr := tokenpkg.NewTokenManager("test-secret-key-32-bytes-minimum!", time.Minute, time.Hour)
	authHandler := handler.NewAuthHandler(service.NewAuthService(users, fakeTokens{}, resets, tokenMgr))

	r := router.New(nil, authHandler, nil, nil, nil, nil, nil, nil, tokenMgr,
		[]string{"http://localhost:3000"}, nil, nil, 0, 0, nil, nil, nil, nil)
	return r, users, resets
}

// captureLogs points the global logger at a file. The logger can only be bound
// to a destination through os.Stderr.
func captureLogs(t *testing.T) func() string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "log")
	f, err := os.Create(path)
	if err != nil {
		t.Fatalf("create log file: %v", err)
	}
	t.Cleanup(func() { _ = f.Close() })

	stderr := os.Stderr
	os.Stderr = f
	err = observability.Init(true)
	os.Stderr = stderr
	if err != nil {
		t.Fatalf("init logger: %v", err)
	}

	return func() string {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("read log file: %v", err)
		}
		return string(b)
	}
}

func post(r *gin.Engine, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestForgotPasswordIsUnavailable(t *testing.T) {
	logs := captureLogs(t)
	r, _, resets := newResetFixture(t)
	seeded := len(resets.byHash)

	bodies := map[string]string{}
	for name, email := range map[string]string{
		"existing account":     fixtureEmail,
		"non-existing account": "nobody@example.com",
	} {
		w := post(r, "/api/v1/auth/forgot-password", `{"email":"`+email+`"}`)

		if w.Code != http.StatusServiceUnavailable {
			t.Errorf("%s: status = %d, want 503", name, w.Code)
		}
		body := w.Body.String()
		if strings.Contains(body, `"token"`) {
			t.Errorf("%s: response exposes a reset token: %s", name, body)
		}
		if strings.Contains(body, "sent") {
			t.Errorf("%s: response claims something was sent: %s", name, body)
		}
		bodies[name] = body
	}

	if bodies["existing account"] != bodies["non-existing account"] {
		t.Errorf("responses reveal whether the account exists: %v", bodies)
	}
	if got := len(resets.byHash); got != seeded {
		t.Errorf("reset tokens on record = %d, want %d: none may be issued", got, seeded)
	}
	if out := logs(); !strings.Contains(out, "/api/v1/auth/forgot-password") {
		t.Errorf("request log was not captured: %q", out)
	}
}

func TestResetPasswordIsUnavailable(t *testing.T) {
	logs := captureLogs(t)
	r, users, _ := newResetFixture(t)

	for name, token := range map[string]string{
		"outstanding token": outstandingToken,
		"expired token":     expiredToken,
		"used token":        usedToken,
		"unknown token":     "unknown-reset-token",
	} {
		// Each token is submitted twice to cover reuse.
		for range 2 {
			w := post(r, "/api/v1/auth/reset-password", `{"token":"`+token+`","new_password":"AttackerPass123"}`)

			if w.Code != http.StatusServiceUnavailable {
				t.Errorf("%s: status = %d, want 503", name, w.Code)
			}
			if strings.Contains(w.Body.String(), token) {
				t.Errorf("%s: response echoes the token: %s", name, w.Body.String())
			}
		}
		if strings.Contains(logs(), token) {
			t.Errorf("%s: token written to logs", name)
		}
	}

	// The account owner can still sign in with the unchanged password.
	login := post(r, "/api/v1/auth/login", `{"email":"`+users.user.Email+`","password":"`+fixturePassword+`"}`)
	if login.Code != http.StatusOK {
		t.Errorf("login with original password = %d, want 200", login.Code)
	}
}
