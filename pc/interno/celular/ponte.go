package celular

import (
	"crypto/ed25519"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/flavio-cesar/vozeta/pc/interno/ponte"
)

// Ponto é onde este painel atende fora da rede de casa.
type Ponto struct {
	Endereco string
	Sala     [16]byte
	chave    ed25519.PrivateKey
}

// noAviso é como o ponto vai na lista de endereços que o celular guarda.
func (p *Ponto) noAviso() string {
	return "ponte=" + p.Endereco + "/" + b64.EncodeToString(p.Sala[:])
}

// O endereço fica num arquivo ao lado das ligações: é escolha de quem instala, e o
// programa não traz nenhum de fábrica.
func arquivoDaPonte(pasta string) string { return filepath.Join(pasta, "ponte.txt") }

// EnderecoDaPonte guardado, ou vazio.
func EnderecoDaPonte(pasta string) (string, error) {
	b, err := os.ReadFile(arquivoDaPonte(pasta))
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	return strings.TrimSpace(string(b)), err
}

// UsarPonte guarda o endereço. Vazio desliga.
func UsarPonte(pasta, endereco string) error {
	if endereco == "" {
		if err := os.Remove(arquivoDaPonte(pasta)); !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	lugar, porta, err := net.SplitHostPort(endereco)
	n, e := strconv.Atoi(porta)
	if err != nil || e != nil || lugar == "" || n < 1 || n > 65535 || len(endereco) > 100 || strings.ContainsAny(endereco, " ,/=[]") {
		return errors.New("escreva o endereço assim: ponte.seusite.com:8443")
	}
	return os.WriteFile(arquivoDaPonte(pasta), []byte(endereco+"\n"), 0o600)
}

// ChaveDaPonte é a chave pública deste painel, para a lista da ponte. Só mostra:
// não abre conexão nenhuma.
func (c *Central) ChaveDaPonte() (string, error) {
	cert, err := abrirIdentidade(c.e.Cert, c.e.Chave)
	if err != nil {
		return "", err
	}
	chave, err := chaveDe(cert)
	if err != nil {
		return "", err
	}
	return ponte.Texto(chave.Public().(ed25519.PublicKey)), nil
}

func chaveDe(cert tls.Certificate) (ed25519.PrivateKey, error) {
	der, err := x509.MarshalPKCS8PrivateKey(cert.PrivateKey)
	if err != nil {
		return nil, err
	}
	return ponte.Chave(der), nil
}

func pontoDeFora(pasta string, cert tls.Certificate) (*Ponto, error) {
	endereco, err := EnderecoDaPonte(pasta)
	if endereco == "" || err != nil {
		return nil, err
	}
	chave, err := chaveDe(cert)
	if err != nil {
		return nil, err
	}
	return &Ponto{endereco, ponte.Sala(chave.Public().(ed25519.PublicKey)), chave}, nil
}
