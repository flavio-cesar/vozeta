// Package ponte leva o celular até o painel quando os dois estão em redes
// diferentes. O painel abre conexões de saída e deixa algumas prontas; a ponte
// só costura uma delas com a do celular. A conversa continua cifrada de ponta a
// ponta, com o certificado do painel: a ponte nunca vê roteiro nem áudio.
//
// É o mesmo protocolo da ponte do Aval, e o mesmo servidor atende
// os dois, cada um com a sua chave. As frases daqui não podem mudar de um lado só.
package ponte

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net"
	"strings"
	"time"
)

var b64 = base64.RawURLEncoding

// Uma linha por passo, em texto simples:
//
//	painel:  PAINEL chave-pública   -> desafio
//	         assinatura             -> OK
//	         depois, P responde P (ainda estou aqui) e VAI responde SIM
//	celular: CELULAR sala           -> OK ou FORA (o painel não está na ponte)
//
// Depois do OK e do SIM, só passam bytes cifrados.
const (
	contexto  = "painel-ponte-1:"
	ritmo     = 25 * time.Second
	paciencia = 5 * time.Second
)

// Sala é o destino de um painel na ponte. Sai da chave pública, vai no convite e
// só quem a conhece consegue tentar falar com o painel.
func Sala(publica ed25519.PublicKey) [16]byte {
	h := sha256.Sum256(append([]byte("painel-sala-1:"), publica...))
	return [16]byte(h[:16])
}

// Chave do painel na ponte, tirada de um segredo que ele já guarda.
func Chave(segredo []byte) ed25519.PrivateKey {
	h := sha256.Sum256(append([]byte("painel-ponte-chave-1:"), segredo...))
	return ed25519.NewKeyFromSeed(h[:])
}

// Texto da chave pública, para a lista da ponte.
func Texto(publica ed25519.PublicKey) string { return b64.EncodeToString(publica) }

func ler(n net.Conn, prazo time.Duration) (string, error) {
	n.SetReadDeadline(time.Now().Add(prazo)) //nolint:errcheck // o Read acusa
	var b []byte
	var x [1]byte // um por vez: o que vem depois da linha já é de outro
	for len(b) < 200 {
		if _, err := n.Read(x[:]); err != nil {
			return "", err
		}
		if x[0] == '\n' {
			return string(b), nil
		}
		b = append(b, x[0])
	}
	return "", errors.New("linha comprida demais")
}

func escrever(n net.Conn, l string) error {
	n.SetWriteDeadline(time.Now().Add(paciencia)) //nolint:errcheck // o Write acusa
	_, err := n.Write([]byte(l + "\n"))
	return err
}

func desafio() string {
	var b [32]byte
	rand.Read(b[:])
	return b64.EncodeToString(b[:])
}

func partes(l string) (string, []byte) {
	quem, resto, _ := strings.Cut(l, " ")
	b, err := b64.DecodeString(resto)
	if err != nil {
		return "", nil
	}
	return quem, b
}
