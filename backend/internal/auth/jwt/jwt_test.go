package jwt

import (
	"testing"
	"time"
)

func TestSignAndParse(t *testing.T) {
	secret := []byte("super-secret")
	token, err := Sign(secret, Claims{
		Subject: "user-1",
		Issuer:  "unit",
		Issued:  time.Now().Unix(),
		Expires: time.Now().Add(time.Minute).Unix(),
		Scope:   []string{"fhir"},
	})
	if err != nil {
		t.Fatalf("sign: %v", err)
	}

	claims, err := Parse(secret, token)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if claims.Subject != "user-1" {
		t.Fatalf("unexpected subject %s", claims.Subject)
	}
	if err := ValidateScope(claims, "fhir"); err != nil {
		t.Fatalf("validate scope: %v", err)
	}
}
