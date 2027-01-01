// Package celular liga o aplicativo do celular direto a este computador: pela rede
// de casa ou, fora dela, por uma ponte que só repassa bytes cifrados. O celular prova que tem o código, e o painel prova que é o
// painel; depois disso, cada aparelho usa um token próprio, que dá para cortar.
package celular

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"math/big"
	"net"
	"os"
	"strings"
	"time"

	"rsc.io/qr"
)

const (
	validade = 10 * time.Minute
	// Para mandar o link a quem está longe.
	maiorPrazo = 72 * time.Hour
	maxErros   = 10
	// prefixo diz ao aplicativo o que é este texto e em que formato veio.
	prefixo = "ROTEIROS1"
)

var b32 = base32.StdEncoding.WithPadding(base32.NoPadding)

// Convite é o que liga um celular: o mesmo conteúdo em imagem, em texto para
// colar e na forma curta para digitar.
type Convite struct {
	Texto    string `json:"texto"`
	Endereco string `json:"endereco"`
	Codigo   string `json:"codigo"`
	Ate      int64  `json:"ate"`
	// PelaPonte diz que o código serve fora de casa também.
	PelaPonte bool `json:"pelaPonte"`
}

func convite(codigo string, digital [32]byte, porta string, ate int64, fora *Ponto) Convite {
	lugares, nome := Enderecos()
	c := Convite{Texto: montar(codigo, digital, porta, lugares, nome, fora), PelaPonte: fora != nil, Codigo: codigo[:5] + "-" + codigo[5:], Ate: ate}
	if len(lugares) > 0 {
		c.Endereco = net.JoinHostPort(lugares[0].String(), porta)
	}
	return c
}

func sortear() string {
	const letras = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
	b := make([]byte, 0, 10)
	for len(b) < 10 {
		var x [1]byte
		rand.Read(x[:])
		if int(x[0]) < 256/len(letras)*len(letras) { // sem preferência por letra nenhuma
			b = append(b, letras[int(x[0])%len(letras)])
		}
	}
	return string(b)
}

// montar põe tudo num texto só com letras maiúsculas e números: cabe num QR Code
// pequeno e sobrevive a colar em qualquer conversa.
func montar(codigo string, digital [32]byte, porta string, lugares []net.IP, nome string, fora *Ponto) string {
	var p uint16
	fmt.Sscan(porta, &p) //nolint:errcheck // a porta já abriu antes
	var b bytes.Buffer
	b.WriteString(codigo)
	b.Write(digital[:])
	binary.Write(&b, binary.BigEndian, p) //nolint:errcheck // Buffer não falha
	b.WriteByte(byte(len(lugares)))
	for _, ip := range lugares {
		b.Write(ip.To4())
	}
	b.WriteByte(byte(len(nome)))
	b.WriteString(nome)
	if fora != nil { // no fim: aplicativo antigo não lê esta parte e segue funcionando
		b.WriteByte(byte(len(fora.Endereco)))
		b.WriteString(fora.Endereco)
		b.Write(fora.Sala[:])
	}
	conta := sha256.Sum256(b.Bytes())
	b.Write(conta[:3]) // pega cópia cortada ou trocada
	return prefixo + b32.EncodeToString(b.Bytes())
}

// Desenho do QR Code: o lado, em quadradinhos, e o caminho em SVG.
func (c Convite) Desenho() (lado int, caminho string, err error) {
	q, err := qr.Encode(c.Texto, qr.M)
	if err != nil {
		return 0, "", err
	}
	var s strings.Builder
	for y := range q.Size {
		for x := 0; x < q.Size; x++ {
			n := 0
			for q.Black(x+n, y) {
				n++
			}
			if n > 0 {
				fmt.Fprintf(&s, "M%d %dh%dv1h-%dz", x, y, n, n)
				x += n
			}
		}
	}
	return q.Size, s.String(), nil
}

func resumo(der []byte) [32]byte { return sha256.Sum256(der) }

// prova mostra que quem fala tem o código sem dizer qual é. A digital do
// certificado entra na conta: quem se puser no meio usa outro certificado, e a
// prova que ele receber não serve no painel de verdade.
func prova(codigo, quem string, digital [32]byte, extra string) []byte {
	m := hmac.New(sha256.New, []byte(codigo))
	m.Write([]byte(quem))
	m.Write(digital[:])
	m.Write([]byte(extra))
	return m.Sum(nil)
}

// novaIdentidade cria o certificado deste computador. Ninguém precisa confiar
// nele de antemão: o celular guarda a digital que veio no convite.
func novaIdentidade() (cert, chave []byte, err error) {
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	serie, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 120))
	if err != nil {
		return nil, nil, err
	}
	m := &x509.Certificate{SerialNumber: serie, Subject: pkix.Name{CommonName: "roteiros"}, NotBefore: time.Now().Add(-24 * time.Hour), NotAfter: time.Now().AddDate(30, 0, 0),
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	if cert, err = x509.CreateCertificate(rand.Reader, m, m, &k.PublicKey, k); err != nil {
		return nil, nil, err
	}
	chave, err = x509.MarshalECPrivateKey(k)
	return cert, chave, err
}

func abrirIdentidade(cert, chave []byte) (tls.Certificate, error) {
	k, err := x509.ParseECPrivateKey(chave)
	return tls.Certificate{Certificate: [][]byte{cert}, PrivateKey: k}, err
}

var redeDoTunel = net.IPNet{IP: net.IPv4(100, 64, 0, 0).To4(), Mask: net.CIDRMask(10, 32)}

// Enderecos deste computador que um celular pode alcançar: a rede da casa
// primeiro, a rede privada (Tailscale e parecidas) depois. E o nome do
// computador, que continua valendo quando o roteador troca o número.
func Enderecos() ([]net.IP, string) {
	if v := os.Getenv("ROTEIROS_ENDERECO"); v != "" {
		return []net.IP{net.ParseIP(v).To4()}, ""
	}
	var casa, tunel []net.IP
	placas, _ := net.Interfaces()
	for _, p := range placas {
		if p.Flags&net.FlagUp == 0 || p.Flags&net.FlagLoopback != 0 || virtual(p.Name) {
			continue
		}
		as, _ := p.Addrs()
		for _, a := range as {
			r, ok := a.(*net.IPNet)
			if !ok {
				continue
			}
			ip := r.IP.To4()
			switch {
			case ip == nil:
			case redeDoTunel.Contains(ip):
				tunel = append(tunel, ip)
			case ip.IsPrivate():
				casa = append(casa, ip)
			}
		}
	}
	nome, _ := os.Hostname()
	nome = strings.ToLower(nome)
	if nome == "" || len(nome) > 40 || strings.ContainsFunc(nome, func(r rune) bool { return r != '-' && (r < '0' || r > '9') && (r < 'a' || r > 'z') }) {
		nome = ""
	} else {
		nome += ".local"
	}
	return append(casa[:min(len(casa), 4)], tunel[:min(len(tunel), 2)]...), nome
}

func virtual(nome string) bool {
	nome = strings.ToLower(nome)
	for _, x := range []string{"virtual", "vmware", "vethernet", "wsl", "docker", "hyper-v", "npcap", "bluetooth", "warp", "vbox", "veth", "br-"} {
		if strings.Contains(nome, x) {
			return true
		}
	}
	return false
}
