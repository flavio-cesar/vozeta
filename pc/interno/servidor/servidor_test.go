package servidor

import (
	"bufio"
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base32"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/flavio-cesar/vozeta/pc/interno/acervo"
	"github.com/flavio-cesar/vozeta/pc/interno/celular"
)

func montar(t *testing.T) (*Servidor, *httptest.Server) {
	t.Helper()
	t.Setenv("ROTEIROS_ENDERECO", "127.0.0.1")
	v, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_, porta, _ := net.SplitHostPort(v.Addr().String())
	v.Close()
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	d := t.TempDir()
	a, err := acervo.Abrir(filepath.Join(d, "acervo"))
	if err != nil {
		t.Fatal(err)
	}
	c, err := celular.Nova(filepath.Join(d, "ligacoes.json"), log, porta)
	if err != nil {
		t.Fatal(err)
	}
	c.Despedida = 200 * time.Millisecond
	c.Escuta = "127.0.0.1"
	s := &Servidor{Acervo: a, Central: c, Log: log, Tela: fstest.MapFS{"index.html": {Data: []byte("oi")}}, Fim: make(chan struct{}), AbrirPasta: func() error { return nil }}
	h := &http.Server{Handler: s.Celular()}
	go h.Serve(c)
	pc := httptest.NewServer(s.Computador())
	t.Cleanup(func() { pc.Close(); c.Parar(); h.Close() })
	return s, pc
}

func pedir(t *testing.T, cl *http.Client, metodo, url string, corpo any, saida any) int {
	t.Helper()
	var b []byte
	switch x := corpo.(type) {
	case []byte:
		b = x
	case nil:
	default:
		b, _ = json.Marshal(x)
	}
	r, _ := http.NewRequest(metodo, url, bytes.NewReader(b))
	r.Header.Set("X-Roteiros", "1")
	x, err := cl.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer x.Body.Close()
	tudo, _ := io.ReadAll(x.Body)
	if saida != nil {
		if p, ok := saida.(*[]byte); ok {
			*p = tudo
		} else if err := json.Unmarshal(tudo, saida); err != nil {
			t.Fatalf("%s: %q", url, tudo)
		}
	}
	return x.StatusCode
}

// aparelho imita o aplicativo de Android.
type aparelho struct {
	t       *testing.T
	porta   string
	digital []byte
	codigo  string
	token   string
}

func ler(t *testing.T, texto string) *aparelho {
	b, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.TrimPrefix(texto, "ROTEIROS1"))
	if err != nil || len(b) < 50 {
		t.Fatalf("convite ilegível: %q", texto)
	}
	return &aparelho{t: t, codigo: string(b[:10]), digital: b[10:42], porta: fmt.Sprint(binary.BigEndian.Uint16(b[42:44]))}
}

func (a *aparelho) falar(linha string) (net.Conn, *bufio.Reader, string) {
	n, err := tls.Dial("tcp", "127.0.0.1:"+a.porta, &tls.Config{InsecureSkipVerify: true})
	if err != nil {
		a.t.Fatal(err)
	}
	if h := sha256.Sum256(n.ConnectionState().PeerCertificates[0].Raw); !hmac.Equal(h[:], a.digital) {
		a.t.Fatal("outro computador")
	}
	fmt.Fprintln(n, linha)
	r := bufio.NewReader(n)
	n.SetReadDeadline(time.Now().Add(5 * time.Second))
	l, _ := r.ReadString('\n')
	n.SetReadDeadline(time.Time{})
	return n, r, strings.TrimSpace(l)
}

func (a *aparelho) conta(quem, extra string) string {
	m := hmac.New(sha256.New, []byte(a.codigo))
	m.Write([]byte(quem))
	m.Write(a.digital)
	m.Write([]byte(extra))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (a *aparelho) parear() bool {
	n, _, l := a.falar("PAREAR " + a.conta("celular", "") + " " + base64.RawURLEncoding.EncodeToString([]byte("Moto da Rafa")))
	n.Close()
	p := strings.Fields(l)
	if len(p) != 3 {
		return false
	}
	if p[2] != a.conta("painel", p[1]) {
		a.t.Fatal("o computador não provou quem é")
	}
	a.token = p[1]
	return true
}

type linhaPronta struct {
	net.Conn
	r *bufio.Reader
}

func (l linhaPronta) Read(b []byte) (int, error) { return l.r.Read(b) }

func (a *aparelho) cliente() *http.Client {
	return &http.Client{Transport: &http.Transport{Dial: func(string, string) (net.Conn, error) {
		n, r, l := a.falar("TELA " + a.token)
		if !strings.HasPrefix(l, "OK ") {
			n.Close()
			return nil, fmt.Errorf("recusado: %s", l)
		}
		return linhaPronta{n, r}, nil
	}}}
}

func roteiro(titulo string, tomadas ...string) json.RawMessage {
	t := []map[string]string{}
	for _, x := range tomadas {
		t = append(t, map[string]string{"id": x, "name": "Tomada: 01"})
	}
	b, _ := json.Marshal(map[string]any{"title": titulo, "takes": t})
	return b
}

func TestLigarEConversar(t *testing.T) {
	s, pc := montar(t)
	var v struct{ Texto, Desenho string }
	if c := pedir(t, pc.Client(), "POST", pc.URL+"/api/convite", nil, &v); c != 200 || !strings.HasPrefix(v.Desenho, "M") {
		t.Fatal("convite", c, v)
	}
	a := ler(t, v.Texto)
	falso := *a
	falso.codigo = "AAAAAAAAAA"
	if falso.parear() {
		t.Fatal("ligou com código errado")
	}
	if !a.parear() {
		t.Fatal("não ligou")
	}
	if (&aparelho{t: t, porta: a.porta, digital: a.digital, codigo: a.codigo}).parear() {
		t.Fatal("o código serviu duas vezes")
	}
	cel := a.cliente()

	// O celular grava e manda; o computador vê.
	var r struct{ Rev int64 }
	if c := pedir(t, cel, "PUT", "http://pc/api/itens/roteiro-1", map[string]any{"tipo": "roteiro", "dados": roteiro(`Preço: "alto"?`, "tomada-1"), "texto": "## 1 · Preço"}, &r); c != 200 || r.Rev != 1 {
		t.Fatal("guardar", c, r)
	}
	audio := bytes.Repeat([]byte("som "), 300_000)
	var x struct {
		Tem    int64
		Pronto bool
	}
	base := fmt.Sprintf("http://pc/api/audio/tomada-1?dono=roteiro-1&ext=.wav&total=%d&de=", len(audio))
	if c := pedir(t, cel, "PUT", base+"0", audio[:500_000], &x); c != 200 || x.Tem != 500_000 || x.Pronto {
		t.Fatal("primeiro pedaço", c, x)
	}
	// Repetir um pedaço, como depois de uma queda, não estraga nada.
	if c := pedir(t, cel, "PUT", base+"0", audio[:500_000], &x); c != 409 || x.Tem != 500_000 {
		t.Fatal("pedaço repetido", c, x)
	}
	if pedir(t, cel, "GET", "http://pc/api/audio/tomada-1/tem", nil, &x); x.Tem != 500_000 {
		t.Fatal("de onde continuar", x)
	}
	if c := pedir(t, cel, "PUT", base+"500000", audio[500_000:], &x); c != 200 || !x.Pronto {
		t.Fatal("último pedaço", c, x)
	}
	var volta []byte
	pedir(t, pc.Client(), "GET", pc.URL+"/api/audio/tomada-1?de=4&quer=8", nil, &volta)
	if string(volta) != "som som " {
		t.Fatalf("trecho %q", volta)
	}
	achou, _ := filepath.Glob(filepath.Join(s.Acervo.Raiz, "Roteiros", "Preço alto (roteiro-)", "*"))
	if len(achou) != 3 { // roteiro.md, estado.json e a gravação
		t.Fatal("arquivos na pasta", achou)
	}
	if b, _ := os.ReadFile(filepath.Join(s.Acervo.Raiz, "Roteiros", "Preço alto (roteiro-)", "Tomada 01 (tomada-1).wav")); !bytes.Equal(b, audio) {
		t.Fatal("o áudio chegou diferente")
	}

	// O computador muda; o celular, que esperava, fica sabendo e não passa por cima.
	foi := make(chan int64, 1)
	go func() {
		var e struct{ Rev int64 }
		pedir(t, a.cliente(), "GET", "http://pc/api/espera?desde=1", nil, &e)
		foi <- e.Rev
	}()
	time.Sleep(150 * time.Millisecond)
	if c := pedir(t, pc.Client(), "PUT", pc.URL+"/api/itens/roteiro-1", map[string]any{"tipo": "roteiro", "base": 1, "dados": roteiro("Outro nome", "tomada-1")}, &r); c != 200 || r.Rev != 2 {
		t.Fatal("mudar no computador", c, r)
	}
	select {
	case rev := <-foi:
		if rev != 2 {
			t.Fatal("avisou a revisão", rev)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("o celular não foi avisado")
	}
	var atual acervo.Item
	if c := pedir(t, cel, "PUT", "http://pc/api/itens/roteiro-1", map[string]any{"tipo": "roteiro", "base": 1, "dados": roteiro("Velho")}, &atual); c != 409 || atual.Rev != 2 || !strings.Contains(string(atual.Dados), "Outro nome") {
		t.Fatal("conflito", c, atual)
	}
	if _, err := s.Acervo.Audio("tomada-1"); err != nil {
		t.Fatal("o áudio se perdeu ao renomear", err)
	}

	// O celular não mexe em ligações nem apaga de vez.
	for _, p := range [][2]string{{"POST", "/api/convite"}, {"GET", "/api/estado"}, {"DELETE", "/api/aparelhos/1"}, {"DELETE", "/api/itens/roteiro-1"}, {"POST", "/api/pasta"}} {
		if c := pedir(t, cel, p[0], "http://pc"+p[1], nil, nil); c != 404 && c != 405 {
			t.Fatal("o celular alcançou", p, c)
		}
	}

	// Apagado no computador não volta pelo celular, e os arquivos ficam guardados.
	if c := pedir(t, pc.Client(), "DELETE", pc.URL+"/api/itens/roteiro-1", nil, nil); c != 200 {
		t.Fatal("apagar", c)
	}
	if c := pedir(t, cel, "PUT", "http://pc/api/itens/roteiro-1", map[string]any{"tipo": "roteiro", "base": 2, "dados": roteiro("Volta")}, nil); c != 410 {
		t.Fatal("ressuscitou", c)
	}
	if g, _ := filepath.Glob(filepath.Join(s.Acervo.Raiz, ".sistema", "apagados", "*", "arquivos", "*.wav")); len(g) != 1 {
		t.Fatal("o áudio apagado sumiu", g)
	}

	// Desligar corta na hora.
	if c := pedir(t, pc.Client(), "DELETE", pc.URL+"/api/aparelhos/1", nil, nil); c != 200 {
		t.Fatal("desligar", c)
	}
	if c, err := cel.Get("http://pc/api/mudancas?desde=0"); err == nil {
		c.Body.Close()
		t.Fatal("o celular desligado ainda conversa")
	}
	// A porta espera um pouco, para o celular saber que foi desligado, e fecha.
	for fim := time.Now().Add(4 * time.Second); ; time.Sleep(100 * time.Millisecond) {
		n, err := net.DialTimeout("tcp", "127.0.0.1:"+a.porta, time.Second)
		if err != nil {
			break
		}
		n.Close()
		if time.Now().After(fim) {
			t.Fatal("a porta ficou aberta sem ninguém ligado")
		}
	}
}

func TestReabrirMantemTudo(t *testing.T) {
	d := t.TempDir()
	a, err := acervo.Abrir(d)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.Guardar("roteiro-1", "roteiro", 0, roteiro("Um", "tomada-1"), "x"); err != nil {
		t.Fatal(err)
	}
	if _, err := a.Receber("roteiro-1", "tomada-1", ".wav", 0, 3, "", strings.NewReader("som")); err != nil {
		t.Fatal(err)
	}
	b, err := acervo.Abrir(d)
	if err != nil {
		t.Fatal(err)
	}
	if rev, i := b.Mudancas(0); rev != 1 || len(i) != 1 {
		t.Fatal(rev, i)
	}
	if _, err := b.Audio("tomada-1"); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"../fora", "a", `x\y-z`} {
		if _, err := b.Guardar(id, "roteiro", 0, roteiro("x"), ""); err == nil {
			t.Fatal("aceitou", id)
		}
	}
	if _, err := b.Receber("roteiro-1", "tomada-2", "/../x", 0, 3, "", strings.NewReader("som")); err == nil {
		t.Fatal("aceitou extensão estranha")
	}
}

func TestSoAPropriaPagina(t *testing.T) {
	_, pc := montar(t)
	for nome, mexe := range map[string]func(*http.Request){
		"sem o cabeçalho": func(r *http.Request) { r.Header.Del("X-Roteiros") },
		"outra origem":    func(r *http.Request) { r.Header.Set("Origin", "https://site.com") },
		"outro nome":      func(r *http.Request) { r.Host = "site.com" },
	} {
		r, _ := http.NewRequest("GET", pc.URL+"/api/estado", nil)
		r.Header.Set("X-Roteiros", "1")
		mexe(r)
		x, err := pc.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		x.Body.Close()
		if x.StatusCode < 400 {
			t.Error(nome, x.StatusCode)
		}
	}
}
