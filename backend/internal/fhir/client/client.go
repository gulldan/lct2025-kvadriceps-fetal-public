package client

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir"
)

// Error represents an error returned by a remote FHIR endpoint.
type Error struct {
	StatusCode int
	Outcome    fhir.OperationOutcome
	rawBody    []byte
}

// Error implements the error interface.
func (e *Error) Error() string {
	if len(e.Outcome.Issue) > 0 {
		issue := e.Outcome.Issue[0]
		return fmt.Sprintf("fhir error %d %s: %s", e.StatusCode, issue.Code, issue.Details)
	}
	if len(e.rawBody) > 0 {
		return fmt.Sprintf("fhir error %d: %s", e.StatusCode, string(e.rawBody))
	}
	return fmt.Sprintf("fhir error %d", e.StatusCode)
}

// Client provides minimal FHIR REST integration capabilities.
type Client struct {
	baseURL      string
	httpClient   *http.Client
	authProvider func(context.Context) (string, error)
}

// Option configures a Client.
type Option func(*Client)

// WithHTTPClient overrides the http.Client used for outbound requests.
func WithHTTPClient(httpClient *http.Client) Option {
	return func(c *Client) {
		c.httpClient = httpClient
	}
}

// WithStaticBearer configures a static bearer token for Authorization headers.
func WithStaticBearer(token string) Option {
	trimmed := strings.TrimSpace(token)
	return func(c *Client) {
		if trimmed == "" {
			return
		}
		c.authProvider = func(context.Context) (string, error) {
			return "Bearer " + trimmed, nil
		}
	}
}

// WithAuthProvider allows custom token retrieval for each request.
func WithAuthProvider(provider func(context.Context) (string, error)) Option {
	return func(c *Client) {
		c.authProvider = provider
	}
}

// New constructs a Client for the provided baseURL.
func New(baseURL string, opts ...Option) *Client {
	c := &Client{
		baseURL:    strings.TrimRight(baseURL, "/"),
		httpClient: &http.Client{Timeout: 10 * time.Second},
	}
	for _, opt := range opts {
		opt(c)
	}
	if c.httpClient == nil {
		c.httpClient = &http.Client{Timeout: 10 * time.Second}
	}
	return c
}

// Create stores a new resource on the remote FHIR server.
func (c *Client) Create(ctx context.Context, resourceType fhir.ResourceType, resource any) ([]byte, error) {
	payload, err := json.Marshal(resource)
	if err != nil {
		return nil, fmt.Errorf("marshal resource: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.resourceURL(resourceType, ""), bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/fhir+json")
	req.Header.Set("Accept", "application/fhir+json")
	return c.do(req)
}

// Update overwrites an existing resource identified by id.
func (c *Client) Update(ctx context.Context, resourceType fhir.ResourceType, id string, resource any) ([]byte, error) {
	payload, err := json.Marshal(resource)
	if err != nil {
		return nil, fmt.Errorf("marshal resource: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, c.resourceURL(resourceType, id), bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/fhir+json")
	req.Header.Set("Accept", "application/fhir+json")
	return c.do(req)
}

// Read fetches a resource by identifier.
func (c *Client) Read(ctx context.Context, resourceType fhir.ResourceType, id string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.resourceURL(resourceType, id), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/fhir+json")
	return c.do(req)
}

// Delete removes a resource by identifier.
func (c *Client) Delete(ctx context.Context, resourceType fhir.ResourceType, id string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, c.resourceURL(resourceType, id), nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/fhir+json")
	_, err = c.do(req)
	return err
}

// Search retrieves a bundle of resources matching provided parameters.
func (c *Client) Search(ctx context.Context, resourceType fhir.ResourceType, params map[string]string) ([]byte, error) {
	endpoint := c.resourceURL(resourceType, "")
	if len(params) > 0 {
		values := url.Values{}
		for key, value := range params {
			values.Set(key, value)
		}
		endpoint = endpoint + "?" + values.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/fhir+json")
	return c.do(req)
}

func (c *Client) resourceURL(resourceType fhir.ResourceType, id string) string {
	path := fmt.Sprintf("/fhir/%s", resourceType.String())
	if strings.TrimSpace(id) != "" {
		path = path + "/" + url.PathEscape(id)
	}
	return c.baseURL + path
}

func (c *Client) do(req *http.Request) ([]byte, error) {
	if c.authProvider != nil {
		token, err := c.authProvider(req.Context())
		if err != nil {
			return nil, fmt.Errorf("retrieve auth token: %w", err)
		}
		if token != "" {
			req.Header.Set("Authorization", token)
		}
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}

	if resp.StatusCode >= 400 {
		var outcome fhir.OperationOutcome
		if err := json.Unmarshal(body, &outcome); err != nil {
			return nil, &Error{StatusCode: resp.StatusCode, rawBody: append([]byte(nil), body...)}
		}
		return nil, &Error{StatusCode: resp.StatusCode, Outcome: outcome, rawBody: append([]byte(nil), body...)}
	}

	return body, nil
}
