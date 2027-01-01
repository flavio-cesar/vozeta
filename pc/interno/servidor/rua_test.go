package servidor

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/flavio-cesar/vozeta/pc/interno/acervo"
	"github.com/flavio-cesar/vozeta/pc/interno/celular"
	"github.com/flavio-cesar/vozeta/pc/interno/ponte"
)

type rua struct {
	t        *testing.T
	endereco string
	chaves   []string
	parar    func()
}

func (r *rua) subir() {
	r.t.Helper()
	s, err := ponte.Nova(slog.New(slog.DiscardHandler), r.chaves)
	if err != nil {
		r.t.Fatal(err)
	}
	l, err := net.Listen("tcp", r.endereco)
	if err != nil {
		r.t.Fatal(err)
	}
	ctx, parar := context.WithCancel(r.t.Context())
	fim := make(chan struct{})
	g := &guarda{Listener: l}
	go func() { defer close(fim); s.Atender(ctx, g) }()
	r.parar = func() { parar(); <-fim; g.cortar() }
}

// guarda corta tudo o que estava aberto, como quando o serviço morre.
type guarda struct {
	net.Listener
	mu sync.Mutex
	xs []net.Conn
}

func (g *guarda) Accept() (net.Conn, error) {
	x, err := g.Listener.Accept()
	if err == nil {
		g.mu.Lock()
		g.xs = append(g.xs, x)
		g.mu.Unlock()
	}
	return x, err
}

func (g *guarda) cortar() {
	g.mu.Lock()
	defer g.mu.Unlock()
	for _, x := range g.xs {
		x.Close()
	}
}

// montarNaRua põe o computador numa rede que o celular não alcança: o endereço de
// casa que vai no convite não existe. Só a ponte leva até ele.
func montarNaRua(t *testing.T, comPonte bool) (*Servidor, *httptest.Server, *rua) {
	t.Helper()
	t.Setenv("ROTEIROS_ENDERECO", "192.0.2.1")
	livre := func() string {
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		defer l.Close()
		return l.Addr().String()
	}
	d, log := t.TempDir(), slog.New(slog.DiscardHandler)
	a, err := acervo.Abrir(filepath.Join(d, "acervo"))
	if err != nil {
		t.Fatal(err)
	}
	_, porta, _ := net.SplitHostPort(livre())
	c, err := celular.Nova(filepath.Join(d, "ligacoes.json"), log, porta)
	if err != nil {
		t.Fatal(err)
	}
	c.Escuta = "127.0.0.1"
	chave, err := c.ChaveDaPonte()
	if err != nil {
		t.Fatal(err)
	}
	r := &rua{t: t, endereco: livre(), chaves: []string{chave}}
	if comPonte {
		if err := celular.UsarPonte(d, r.endereco); err != nil {
			t.Fatal(err)
		}
		r.subir()
	}
	s := &Servidor{Acervo: a, Central: c, Log: log, Tela: fstest.MapFS{"index.html": {Data: []byte("oi")}}, Fim: make(chan struct{})}
	h := &http.Server{Handler: s.Celular()}
	go h.Serve(c)
	pc := httptest.NewServer(s.Computador())
	t.Cleanup(func() { pc.Close(); c.Parar(); h.Close() })
	return s, pc, r
}

func somDeTeste(n int) ([]byte, string) {
	b, g := make([]byte, n), rand.New(rand.NewPCG(1, 2))
	for i := range b {
		b[i] = byte(g.Uint32())
	}
	h := sha256.Sum256(b)
	return b, hex.EncodeToString(h[:])
}

// Sem a ponte, o mesmo celular no mesmo lugar não chega.
func TestSemPonteNaoChega(t *testing.T) {
	cel := ligarSimulado(t)
	_, pc, _ := montarNaRua(t, false)
	cel.pede("parear "+convidar(t, pc), "ERRO longe")
}

// Fora de casa: liga, lê, envia um áudio grande com queda no meio e o arquivo chega igual.
func TestNaRua(t *testing.T) {
	cel := ligarSimulado(t)
	s, pc, r := montarNaRua(t, true)
	v := convidar(t, pc)
	cel.pede("parear "+v, "ligado")
	cel.pede("caminho", "ponte")
	pedir(t, pc.Client(), "PUT", pc.URL+"/api/itens/roteiro-1", map[string]any{"tipo": "roteiro", "dados": roteiro("Na rua", "tomada-1")}, nil)
	cel.pede("dados GET /api/mudancas?desde=0", "200")

	som, sha := somDeTeste(5<<20 + 137)
	const pedaco = 262144
	var x struct {
		Tem    int64
		Pronto bool
		Sha    string
	}
	rota := fmt.Sprintf("/api/audio/tomada-1?dono=roteiro-1&ext=.wav&total=%d&sha=%s&de=", len(som), sha)
	caiu, quedas := false, 0
	for i := 0; !x.Pronto; i++ {
		if i == 8 { // a ponte cai com o áudio pela metade
			r.parar()
			caiu = true
			if l := cel.manda("audio PUT " + rota + "0"); !strings.HasPrefix(l, "ERRO ponte") {
				t.Fatalf("sem ponte: %q", l)
			}
			if _, err := s.Acervo.Audio("tomada-1"); err == nil {
				t.Fatal("deu o áudio por enviado pela metade")
			}
			r.subir()
		}
		if caiu { // o computador volta sozinho; o celular pergunta de onde continuar
			for fim := time.Now().Add(20 * time.Second); ; time.Sleep(300 * time.Millisecond) {
				if l := cel.manda("dados GET /api/audio/tomada-1/tem"); strings.HasPrefix(l, "200") {
					break
				}
				if quedas++; time.Now().After(fim) {
					t.Fatal("não voltou")
				}
			}
			cel.pedido("GET", "/api/audio/tomada-1/tem", nil, &x)
			if x.Tem != 8*pedaco || x.Pronto {
				t.Fatal("de onde continuar", x)
			}
			caiu = false
		}
		fim := min(int(x.Tem)+pedaco, len(som))
		if c := cel.pedido("PUT", rota+fmt.Sprint(x.Tem), som[x.Tem:fim], &x); c != 200 {
			t.Fatal("pedaço", c, x)
		}
	}
	if x.Sha != sha {
		t.Fatal("pronto sem conferir", x)
	}
	p, err := s.Acervo.Audio("tomada-1")
	if err != nil {
		t.Fatal(err)
	}
	if tenho, _ := acervo.Resumo(p); tenho != sha {
		t.Fatal("o áudio chegou diferente")
	}
	cel.pedido("GET", "/api/audio/tomada-1/tem?conferir=1", nil, &x)
	if x.Sha != sha {
		t.Fatal("conferir", x)
	}
	cel.pede("nome", "Computador") // a ponte não vira nome de computador
	// O mesmo código serve de novo para este celular, e para mais nenhum.
	cel.pede("esquecer", "ok")
	cel.pede("parear "+v, "ligado")
	ligarSimulado(t).pede("parear "+v, "ERRO usado")
	if n := len(s.Central.Aparelhos()); n != 1 {
		t.Fatal("aparelhos", n)
	}
}

// Ligado em casa pelo aplicativo 0.1.3, atualizado por cima já na rua: o celular só
// conhece o endereço de casa. Um link novo ensina a ponte, sem gastar o código, sem
// ligar de novo e sem criar outro aparelho.
func TestAtualizadoNaRua(t *testing.T) {
	cel := ligarSimulado(t)
	s, pc, _ := montarNaRua(t, true)
	a := ler(t, convidar(t, pc))
	if !a.parear() { // como o 0.1.3 fazia, em casa
		t.Fatal("não ligou")
	}
	cel.pede(fmt.Sprintf("antigo %s %s %s 192.0.2.1,meu-pc.local", a.token, base64.RawURLEncoding.EncodeToString(a.digital), a.porta), "ok")
	cel.pede("nome", "meu-pc.local")
	cel.pede("dados GET /api/mudancas?desde=0", "ERRO longe")
	v := convidar(t, pc)
	cel.pede("parear "+v, "mesmo")
	cel.pede("dados GET /api/mudancas?desde=0", "200")
	cel.pede("caminho", "ponte")
	cel.pede("rede", "ok")
	cel.pede("dados GET /api/mudancas?desde=0", "200")
	if n := len(s.Central.Aparelhos()); n != 1 {
		t.Fatal("aparelhos", n)
	}
}

// Um byte trocado no caminho: o computador recusa, e nada fica no lugar da gravação.
func TestAudioTrocadoNaoEntra(t *testing.T) {
	s, pc := montar(t)
	cl := pc.Client()
	pedir(t, cl, "PUT", pc.URL+"/api/itens/roteiro-1", map[string]any{"tipo": "roteiro", "dados": roteiro("Um", "tomada-1")}, nil)
	som, sha := somDeTeste(1000)
	rota := fmt.Sprintf("%s/api/audio/tomada-1?dono=roteiro-1&ext=.wav&total=1000&sha=%s&de=", pc.URL, sha)
	var x struct {
		Tem    int64
		Pronto bool
		Sha    string
	}
	pedir(t, cl, "PUT", rota+"0", som[:600], &x)
	ruim := append([]byte{}, som[600:]...)
	ruim[7]++
	if c := pedir(t, cl, "PUT", rota+"600", ruim, &x); c != 409 || x.Tem != 0 || x.Pronto {
		t.Fatal("aceitou um áudio trocado", c, x)
	}
	if _, err := s.Acervo.Audio("tomada-1"); err == nil {
		t.Fatal("guardou um áudio trocado")
	}
	if c := pedir(t, cl, "PUT", rota+"0", som, &x); c != 200 || !x.Pronto || x.Sha != sha {
		t.Fatal("não recomeçou", c, x)
	}
	// Outro som com o mesmo nome e tamanho não passa por cima do que já está guardado.
	outro := append([]byte{}, som...)
	outro[0]++
	h := sha256.Sum256(outro)
	if c := pedir(t, cl, "PUT", strings.Replace(rota, sha, hex.EncodeToString(h[:]), 1)+"0", outro, nil); c != 409 {
		t.Fatal("passou por cima", c)
	}
	p, _ := s.Acervo.Audio("tomada-1")
	if tenho, _ := acervo.Resumo(p); tenho != sha {
		t.Fatal("mudou o guardado")
	}
}

// contada conta as chegadas à ponte, para o limite por minuto e por rede.
type contada struct {
	net.Listener
	n chan struct{}
}

func (c contada) Accept() (net.Conn, error) {
	x, err := c.Listener.Accept()
	if err == nil {
		c.n <- struct{}{}
	}
	return x, err
}

// Aval (6 prontas) e Vozeta (4), na mesma rede, voltando de uma queda da ponte de um
// minuto inteiro: as tentativas não podem encostar no limite de 240 por minuto.
func TestVoltarDaQuedaCabeNoLimite(t *testing.T) {
	if os.Getenv("LONGO") == "" {
		t.Skip("leva um minuto; rode com LONGO=1")
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	n := make(chan struct{}, 10000)
	go func() { // recusa todo mundo na hora: é o pior caso para quem insiste
		c := contada{l, n}
		for {
			x, err := c.Accept()
			if err != nil {
				return
			}
			x.Close()
		}
	}()
	ctx, parar := context.WithTimeout(t.Context(), time.Minute)
	defer parar()
	for i := range 3 { // 3 × 4 é mais do que 6 + 4
		go ponte.Manter(ctx, l.Addr().String(), ponte.Chave([]byte{byte(i)}), func(x net.Conn) { x.Close() }, func(bool, error) {})
	}
	<-ctx.Done()
	l.Close()
	t.Logf("%d chegadas em um minuto com 12 conexões", len(n))
	if len(n) > 120 {
		t.Fatal("perto demais do limite")
	}
}
