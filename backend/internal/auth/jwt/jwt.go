package jwt

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Claims represents the JWT claims supported by the backend.
type Claims struct {
	Subject string   `json:"sub"`
	Issuer  string   `json:"iss"`
	Issued  int64    `json:"iat"`
	Expires int64    `json:"exp"`
	Scope   []string `json:"scope"`
}

// Sign issues a HS256 JWT.
func Sign(secret []byte, claims Claims) (string, error) {
	header := map[string]string{"alg": "HS256", "typ": "JWT"}
	headerJSON, err := json.Marshal(header)
	if err != nil {
		return "", err
	}
	payloadJSON, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}

	headerEncoded := encodeSegment(headerJSON)
	payloadEncoded := encodeSegment(payloadJSON)

	signature := sign(secret, headerEncoded+"."+payloadEncoded)
	return headerEncoded + "." + payloadEncoded + "." + signature, nil
}

// Parse validates signature and expiration.
func Parse(secret []byte, token string) (Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return Claims{}, errors.New("malformed token")
	}
	unsigned := parts[0] + "." + parts[1]
	expected := sign(secret, unsigned)
	if !hmac.Equal([]byte(expected), []byte(parts[2])) {
		return Claims{}, errors.New("invalid signature")
	}

	payload, err := decodeSegment(parts[1])
	if err != nil {
		return Claims{}, err
	}
	var claims Claims
	if err := json.Unmarshal(payload, &claims); err != nil {
		return Claims{}, err
	}
	if claims.Expires != 0 && time.Now().Unix() > claims.Expires {
		return Claims{}, errors.New("token expired")
	}
	return claims, nil
}

func encodeSegment(seg []byte) string {
	return strings.TrimRight(base64.URLEncoding.EncodeToString(seg), "=")
}

func decodeSegment(seg string) ([]byte, error) {
	padding := 4 - (len(seg) % 4)
	if padding != 4 {
		seg += strings.Repeat("=", padding)
	}
	return base64.URLEncoding.DecodeString(seg)
}

func sign(secret []byte, data string) string {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(data))
	return encodeSegment(mac.Sum(nil))
}

// BearerFromHeader extracts token from Authorization header.
func BearerFromHeader(header string) (string, error) {
	if header == "" {
		return "", errors.New("authorization header missing")
	}
	parts := strings.SplitN(header, " ", 2)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "bearer") {
		return "", errors.New("invalid authorization header")
	}
	if strings.TrimSpace(parts[1]) == "" {
		return "", errors.New("token missing")
	}
	return parts[1], nil
}

// ValidateScope ensures claim contains required scope.
func ValidateScope(claims Claims, required string) error {
	for _, scope := range claims.Scope {
		if scope == required {
			return nil
		}
	}
	return fmt.Errorf("missing scope %s", required)
}
