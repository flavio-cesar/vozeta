package servidor

import (
	"bufio"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// parearNovo faz como o aplicativo atual: o token nasce no celular.
func (a *aparelho) parearNovo(token string) string {
	a.t.Helper()
	h := sha256.Sum256([]byte(token))
	resumo := base64.RawURLEncoding.EncodeToString(h[:])
	n, _, l := a.falar("PAREAR " + a.conta("celular", resumo) + " " + base64.RawURLEncoding.EncodeToString([]byte("Moto")) + " " + resumo)
	n.Close()
	if p := strings.Fields(l); len(p) == 3 && p[0] == "OK" {
		if p[2] != a.conta("painel", resumo) {
			a.t.Fatal("o computador não provou quem é")
		}
		a.token = token
		return "OK"
	}
	return l
}

func convidar(t *testing.T, pc *httptest.Server) string {
	t.Helper()
	var v struct{ Texto string }
	if c := pedir(t, pc.Client(), "POST", pc.URL+"/api/convite", nil, &v); c != 200 {
		t.Fatal("convite", c)
	}
	return v.Texto
}

func TestRepetirOMesmoCodigo(t *testing.T) {
	s, pc := montar(t)
	a := ler(t, convidar(t, pc))
	for range 3 { // a resposta se perdeu no caminho
		if l := a.parearNovo("token-do-celular"); l != "OK" {
			t.Fatalf("a tentativa repetida devolveu %q", l)
		}
	}
	xs := s.Central.Aparelhos()
	if len(xs) != 1 {
		t.Fatalf("repetir criou %d celulares", len(xs))
	}
	if c := pedir(t, a.cliente(), "GET", "http://pc/api/mudancas?desde=0", nil, nil); c != 200 {
		t.Fatal("conversar", c)
	}
	if l := a.parearNovo("token-de-outro"); l != "NAO usado" {
		t.Fatalf("outro celular com o código usado: %q", l)
	}
	if err := s.Central.Desligar(xs[0].ID); err != nil {
		t.Fatal(err)
	}
	if l := a.parearNovo("token-do-celular"); l == "OK" {
		t.Fatal("o celular desligado voltou com o código velho")
	}
}

func TestFalhaNaoGastaOCodigo(t *testing.T) {
	s, pc := montar(t)
	a := ler(t, convidar(t, pc))
	// O disco recusa: uma pasta no lugar do arquivo temporário.
	trava := filepath.Join(s.Acervo.Raiz, "..", "ligacoes.json.novo")
	if err := os.Mkdir(trava, 0o700); err != nil {
		t.Fatal(err)
	}
	if l := a.parearNovo("x"); l != "NAO painel" {
		t.Fatalf("falha ao guardar: %q", l)
	}
	if len(s.Central.Aparelhos()) != 0 {
		t.Fatal("ligou sem guardar")
	}
	os.Remove(trava)
	certo := a.codigo
	a.codigo = "AAAAAAAAAA"
	if l := a.parearNovo("x"); l != "NAO errado" {
		t.Fatalf("código errado: %q", l)
	}
	a.codigo = certo
	if l := a.parearNovo("x"); l != "OK" {
		t.Fatalf("o código se perdeu numa falha: %q", l)
	}
	b := ler(t, convidar(t, pc))
	b.codigo = "AAAAAAAAAA"
	for range 10 {
		b.parearNovo("y")
	}
	if l := b.parearNovo("y"); l != "NAO muitos" {
		t.Fatalf("depois de dez erros: %q", l)
	}
}

// simulado é o código de rede do aplicativo de verdade, em Java, fora do Android.
type simulado struct {
	t *testing.T
	e io.Writer
	s *bufio.Reader
}

// ligarSimulado precisa do JDK; sem ele, o teste é pulado.
func ligarSimulado(t *testing.T) *simulado {
	t.Helper()
	if testing.Short() {
		t.Skip("demora alguns segundos")
	}
	for _, x := range []string{"javac", "bash"} {
		if _, err := exec.LookPath(x); err != nil {
			t.Skip("falta " + x)
		}
	}
	classes := filepath.ToSlash(t.TempDir())
	if s, err := exec.Command("bash", "../../../celular/teste/montar.sh", classes).CombinedOutput(); err != nil {
		t.Fatalf("não compilou: %v\n%s", err, s)
	}
	java := exec.Command("java", "-Xmx128m", "-cp", classes, "io.github.flaviocesar.roteiros.Simula")
	entrada, _ := java.StdinPipe()
	saida, _ := java.StdoutPipe()
	java.Stderr = os.Stderr
	if err := java.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { entrada.Close(); java.Wait() })
	return &simulado{t, entrada, bufio.NewReaderSize(saida, 1<<20)}
}

func (s *simulado) manda(ordem string) string {
	s.t.Helper()
	io.WriteString(s.e, ordem+"\n")
	l, err := s.s.ReadString('\n')
	if err != nil {
		s.t.Fatalf("%.30s: %v", ordem, err)
	}
	return strings.TrimSpace(l)
}

func (s *simulado) pede(ordem, espera string) {
	s.t.Helper()
	if l := s.manda(ordem); !strings.HasPrefix(l, espera) {
		s.t.Fatalf("%.30s: %.200q, esperava %q", ordem, l, espera)
	}
}

func (s *simulado) pedido(metodo, rota string, corpo []byte, saida any) int {
	s.t.Helper()
	var cod, total int
	var b string
	l := s.manda("audio " + metodo + " " + rota + " " + base64.StdEncoding.EncodeToString(corpo))
	if n, _ := fmt.Sscan(l, &cod, &total, &b); n < 2 {
		s.t.Fatalf("%s: %.200q", rota, l)
	}
	bruto, _ := base64.StdEncoding.DecodeString(b)
	if p, ok := saida.(*[]byte); ok {
		*p = bruto
	} else if saida != nil {
		if err := json.Unmarshal(bruto, saida); err != nil {
			s.t.Fatalf("%s: %.200q", rota, bruto)
		}
	}
	return cod
}

func TestAplicativo(t *testing.T) {
	cel := ligarSimulado(t)
	s, pc := montar(t)
	v := convidar(t, pc)
	cel.pede("parear oi", "codigo")
	cel.pede("parear "+v, "ligado")
	const tudo = "dados GET /api/mudancas?desde=0"
	cel.pede(tudo, "200")
	cel.pede("parear "+v, "mesmo") // tocar em Colar outra vez não recomeça nada
	cel.pede("rede", "ok")
	cel.pede(tudo, "200")
	cel.pede("esquecer", "ok")
	cel.pede(tudo, "ERRO")
	cel.pede("parear "+v, "ligado") // o mesmo celular, com o mesmo código
	cel.pede("caminho-velho", "ok")
	cel.pede(tudo, "200")
	xs := s.Central.Aparelhos()
	if len(xs) != 1 {
		t.Fatalf("ficaram %d celulares", len(xs))
	}
	if err := s.Central.Desligar(xs[0].ID); err != nil {
		t.Fatal(err)
	}
	cel.pede(tudo, "ERRO cortado")
	cel.pede("parear "+v, "ERRO errado") // desligado lá, o código velho não traz de volta
	cel.pede("parear "+convidar(t, pc), "ligado")
	cel.pede(tudo, "200")
	pc.Close()
	s.Central.Parar()
	time.Sleep(1600 * time.Millisecond)
	cel.pede(tudo, "ERRO fechado")
}

// Quem se ligou com o aplicativo antigo atualiza por cima e continua ligado.
func TestLigadoPeloAplicativoAntigo(t *testing.T) {
	s, pc := montar(t)
	a := ler(t, convidar(t, pc))
	if !a.parear() {
		t.Fatal("o aplicativo antigo não ligou")
	}
	if (&aparelho{t: t, porta: a.porta, digital: a.digital, codigo: a.codigo}).parear() {
		t.Fatal("o código serviu para outro")
	}
	if c := pedir(t, a.cliente(), "GET", "http://pc/api/mudancas?desde=0", nil, nil); c != 200 {
		t.Fatal(c)
	}
	if len(s.Central.Aparelhos()) != 1 {
		t.Fatal("celulares demais")
	}
}
