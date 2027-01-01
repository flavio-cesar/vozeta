// Prova da ponte de verdade: faz o papel do celular, longe da rede de casa, contra
// um painel de TESTE. Lê o link na entrada.
//
//	prova [-mega 17] [-outra SALA] < link.txt
//
// Liga com o código, tenta código errado e usado, lê o roteiro, manda um áudio
// grande com a ligação cortada no meio e confere o SHA-256. Com -outra, mede ao
// mesmo tempo se outro painel da mesma ponte continua respondendo.
package main

import (
	"bufio"
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base32"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"time"
)

var b64 = base64.RawURLEncoding

type aparelho struct {
	codigo, ponte, sala, token string
	digital                    []byte
	cru                        net.Conn
}

func certo(err error) {
	if err != nil {
		fmt.Println("FALHOU:", err)
		os.Exit(1)
	}
}

func ler(texto string) *aparelho {
	b, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.TrimPrefix(strings.TrimSpace(texto), "ROTEIROS1"))
	certo(err)
	i := 45 + int(b[44])*4
	i += 1 + int(b[i])
	k := int(b[i])
	return &aparelho{codigo: string(b[:10]), digital: b[10:42], ponte: string(b[i+1 : i+1+k]), sala: b64.EncodeToString(b[i+1+k : i+17+k])}
}

func bater(ponte, sala string) (net.Conn, error) {
	n, err := net.DialTimeout("tcp", ponte, 8*time.Second)
	if err != nil {
		return nil, err
	}
	n.SetDeadline(time.Now().Add(12 * time.Second))
	fmt.Fprintf(n, "CELULAR %s\n", sala)
	b := make([]byte, 3)
	if _, err := io.ReadFull(n, b); err != nil || string(b) != "OK\n" {
		n.Close()
		return nil, fmt.Errorf("ponte: %q %v", b, err)
	}
	return n, nil
}

func (a *aparelho) falar(linha string) (net.Conn, *bufio.Reader, string, error) {
	cru, err := bater(a.ponte, a.sala)
	if err != nil {
		return nil, nil, "", err
	}
	n := tls.Client(cru, &tls.Config{InsecureSkipVerify: true, VerifyPeerCertificate: func(c [][]byte, _ [][]*x509.Certificate) error {
		if h := sha256.Sum256(c[0]); !hmac.Equal(h[:], a.digital) {
			return errors.New("outro painel")
		}
		return nil
	}})
	fmt.Fprintln(n, linha)
	r := bufio.NewReader(n)
	l, err := r.ReadString('\n')
	cru.SetDeadline(time.Time{})
	a.cru = cru
	return n, r, strings.TrimSpace(l), err
}

func (a *aparelho) conta(quem, extra string) string {
	m := hmac.New(sha256.New, []byte(a.codigo))
	m.Write([]byte(quem))
	m.Write(a.digital)
	m.Write([]byte(extra))
	return b64.EncodeToString(m.Sum(nil))
}

func (a *aparelho) parear(token string) string {
	h := sha256.Sum256([]byte(token))
	resumo := b64.EncodeToString(h[:])
	n, _, l, err := a.falar("PAREAR " + a.conta("celular", resumo) + " " + b64.EncodeToString([]byte("Prova")) + " " + resumo)
	certo(err)
	n.Close()
	if p := strings.Fields(l); len(p) == 3 && p[0] == "OK" && p[2] == a.conta("painel", resumo) {
		a.token = token
		return "OK"
	}
	return l
}

type linha struct {
	net.Conn
	r *bufio.Reader
}

func (l linha) Read(b []byte) (int, error) { return l.r.Read(b) }

func (a *aparelho) cliente() *http.Client {
	return &http.Client{Timeout: 60 * time.Second, Transport: &http.Transport{Dial: func(string, string) (net.Conn, error) {
		n, r, l, err := a.falar("TELA " + a.token)
		if err == nil && !strings.HasPrefix(l, "OK ") {
			err = errors.New(l)
		}
		return linha{n, r}, err
	}}}
}

// cortado entrega metade do pedaço e derruba a ligação.
type cortado struct {
	r     io.Reader
	fim   func()
	resta int
}

func (c *cortado) Read(b []byte) (int, error) {
	if c.resta <= 0 {
		c.fim()
		return 0, errors.New("cortei")
	}
	n, err := c.r.Read(b[:min(len(b), c.resta)])
	c.resta -= n
	return n, err
}

type resposta struct {
	Tem    int64
	Pronto bool
	Sha    string
}

func pedir(cl *http.Client, metodo, rota string, corpo io.Reader, tamanho int64, saida any) (int, error) {
	r, _ := http.NewRequest(metodo, "http://pc"+rota, corpo)
	if corpo != nil {
		r.ContentLength = tamanho
	}
	x, err := cl.Do(r)
	if err != nil {
		return 0, err
	}
	defer x.Body.Close()
	return x.StatusCode, json.NewDecoder(x.Body).Decode(saida)
}

func main() {
	mega := flag.Int("mega", 17, "tamanho do áudio")
	outra := flag.String("outra", "", "sala de outro painel da mesma ponte")
	flag.Parse()
	texto, err := io.ReadAll(os.Stdin)
	certo(err)
	a := ler(string(texto))
	bom := a.codigo
	a.codigo = "AAAAAAAAAA"
	fmt.Println("código errado:", a.parear("x"))
	a.codigo = bom
	t := time.Now()
	fmt.Println("código certo depois do errado:", a.parear("prova-1"), time.Since(t).Round(time.Millisecond))
	fmt.Println("o mesmo celular repete:", a.parear("prova-1"))
	fmt.Println("outro celular, código usado:", (&aparelho{codigo: a.codigo, digital: a.digital, ponte: a.ponte, sala: a.sala}).parear("prova-2"))

	cl := a.cliente()
	var m struct {
		Itens []struct {
			ID    string
			Dados struct{ Title string }
		}
	}
	t = time.Now()
	_, err = pedir(cl, "GET", "/api/mudancas?desde=0", nil, 0, &m)
	certo(err)
	if len(m.Itens) == 0 {
		certo(errors.New("nenhum roteiro"))
	}
	fmt.Printf("roteiro lido: %q em %v\n", m.Itens[0].Dados.Title, time.Since(t).Round(time.Millisecond))

	parar, fim := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(fim)
		if *outra == "" {
			return
		}
		certas, erradas, pior := 0, 0, time.Duration(0)
		for {
			select {
			case <-parar:
				fmt.Printf("outro painel durante o envio: %d respostas, %d falhas, pior %v\n", certas, erradas, pior.Round(time.Millisecond))
				return
			case <-time.After(time.Second):
				t := time.Now()
				if n, err := bater(a.ponte, *outra); err == nil {
					n.Close()
					certas++
				} else {
					erradas++
				}
				pior = max(pior, time.Since(t))
			}
		}
	}()

	som := make([]byte, *mega*1_000_000+77)
	rand.Read(som)
	h := sha256.Sum256(som)
	sha := hex.EncodeToString(h[:])
	id := "prova-" + sha[:12]
	const pedaco = 262144
	rota := fmt.Sprintf("/api/audio/%s?dono=%s&ext=.wav&total=%d&sha=%s&de=", id, m.Itens[0].ID, len(som), sha)
	var x resposta
	t = time.Now()
	pior, cortei := time.Duration(0), false
	for !x.Pronto {
		p := som[x.Tem:min(int(x.Tem)+pedaco, len(som))]
		var corpo io.Reader = bytes.NewReader(p)
		if !cortei && int(x.Tem) > len(som)/2 {
			cortei = true
			_, err := pedir(cl, "PUT", rota+fmt.Sprint(x.Tem), &cortado{corpo, func() { a.cru.Close() }, len(p) / 2}, int64(len(p)), &x)
			fmt.Printf("ligação cortada com %d bytes confirmados: %v\n", x.Tem, err != nil)
			antes := x.Tem
			t := time.Now()
			_, err = pedir(cl, "GET", "/api/audio/"+id+"/tem", nil, 0, &x)
			certo(err)
			fmt.Printf("voltou em %v, continua de %d, pronto: %v\n", time.Since(t).Round(time.Millisecond), x.Tem, x.Pronto)
			if x.Tem != antes || x.Pronto {
				certo(errors.New("não continuou de onde parou"))
			}
			continue
		}
		t := time.Now()
		c, err := pedir(cl, "PUT", rota+fmt.Sprint(x.Tem), corpo, int64(len(p)), &x)
		certo(err)
		if c != 200 {
			certo(fmt.Errorf("pedaço: %d %+v", c, x))
		}
		pior = max(pior, time.Since(t))
	}
	d := time.Since(t)
	fmt.Printf("áudio de %d bytes em %v, %.1f Mbps, pior pedaço %v\n", len(som), d.Round(time.Millisecond), float64(len(som))*8/1e6/d.Seconds(), pior.Round(time.Millisecond))
	_, err = pedir(cl, "GET", "/api/audio/"+id+"/tem?conferir=1", nil, 0, &x)
	certo(err)
	if x.Sha != sha {
		certo(errors.New("SHA-256 diferente"))
	}
	fmt.Println("SHA-256 confere:", sha)
	close(parar)
	<-fim
}
