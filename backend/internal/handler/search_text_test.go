package handler_test

import (
	"booking-app/internal/handler"
	"booking-app/internal/repository"
	"booking-app/internal/service"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/elastic/go-elasticsearch/v8"
	"github.com/gin-gonic/gin"
)

func TestSearchHandler_TextSearch(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, query := range []string{"Da Nang", "Lantern House"} {
		t.Run(query, func(t *testing.T) {
			requestBody := make(chan string, 1)
			searchIndex := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body json.RawMessage
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					http.Error(w, "invalid search body", http.StatusBadRequest)
					return
				}
				requestBody <- string(body)
				w.Header().Set("X-Elastic-Product", "Elasticsearch")
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"hits":{"total":{"value":1},"hits":[{"_source":{
					"id":1,"name":"Lantern House","city":"Da Nang","status":"approved"
				}}]}}`))
			}))
			defer searchIndex.Close()

			client, err := elasticsearch.NewClient(elasticsearch.Config{Addresses: []string{searchIndex.URL}})
			if err != nil {
				t.Fatal(err)
			}
			search := handler.NewSearchHandler(service.NewSearchService(repository.NewESSearchRepo(client), nil))
			router := gin.New()
			router.GET("/api/v1/hotels/search", search.Search)

			response := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodGet, "/api/v1/hotels/search?q="+url.QueryEscape(" "+query+" "), nil)
			router.ServeHTTP(response, request)

			if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `"name":"Lantern House"`) {
				t.Fatalf("expected 200 with the matching hotel, got %d: %s", response.Code, response.Body)
			}
			select {
			case body := <-requestBody:
				for _, clause := range []string{
					`"term":{"status":"approved"}`,
					`"multi_match":{"fields":["name^2","location"],"query":"` + query + `","type":"phrase_prefix"}`,
					`"city":{"case_insensitive":true,"value":"` + query + `"}`,
					`"minimum_should_match":1`,
				} {
					if !strings.Contains(body, clause) {
						t.Errorf("expected %s in search body %s", clause, body)
					}
				}
				if strings.Contains(body, "geo_distance") {
					t.Errorf("unexpected geo-distance clause in text-only search: %s", body)
				}
			default:
				t.Fatal("expected a search index request")
			}
		})
	}
}
