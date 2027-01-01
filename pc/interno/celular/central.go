package celular

import (
	"bufio"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/flavio-cesar/vozeta/pc/interno/ponte"
)

var (
	errRecusado = errors.New("recusado")
	b64         = base64.RawURLEncoding
)

// Aparelho ligado por código.
type Aparelho struct {
	ID       int64  `json:"id"`
	Nome     string `json:"nome"`
	CriadoEm int64  `json:"criadoEm"`
	VistoEm  int64  `json:"vistoEm"`
	// Agora diz se o aplicativo está falando com o computador neste momento.
	Agora bool `json:"agora"`
}

type conhecido struct {
	ID       int64
	Nome     string
	Token    []byte // só o resumo
	CriadoEm int64
	VistoEm  int64
}

type estado struct {
	Cert, Chave []byte
	Ultimo      int64
	Aparelhos   []conhecido
	// Convite que ainda vale. Fica guardado para sobreviver a fechar o programa.
	Codigo string
	Ate    int64
	Erros  int
	// UsadoPor é o resumo do token de quem já se ligou com este código.
	UsadoPor []byte
}

// vale diz se o código ainda liga alguém.
func (e *estado) vale() bool {
	return e.Codigo != "" && e.UsadoPor == nil && e.Erros < maxErros && time.Now().UnixMilli() < e.Ate
}

// Central atende os celulares. A porta só abre quando há um código valendo ou
// algum celular ligado; sem isso, o computador continua fechado para a rede.
type Central struct {
	Porta string
	// Escuta é o endereço da porta. Vazio atende em todas as redes da máquina.
	Escuta string
	// Despedida é quanto a porta espera para contar ao celular que ele foi desligado.
	Despedida time.Duration

	arquivo string
	log     *slog.Logger
	telas   chan net.Conn
	fim     chan struct{}
	vagas   chan struct{}

	mu      sync.Mutex
	e       estado
	digital [32]byte
	adeus   time.Time // até quando a porta espera quem acabou de ser desligado
	aberta  net.Listener
	fora    *Ponto
	parar   context.CancelFunc // encerra a ponte
	ligados map[int64]map[net.Conn]bool
}

// Nova lê o estado guardado, ou cria a identidade deste computador.
func Nova(arquivo string, log *slog.Logger, porta string) (*Central, error) {
	c := &Central{Porta: porta, Despedida: 5 * time.Minute, arquivo: arquivo, log: log, telas: make(chan net.Conn), fim: make(chan struct{}), vagas: make(chan struct{}, 24), ligados: map[int64]map[net.Conn]bool{}}
	b, err := os.ReadFile(arquivo)
	switch {
	case errors.Is(err, os.ErrNotExist):
		if c.e.Cert, c.e.Chave, err = novaIdentidade(); err == nil {
			err = c.guardar()
		}
	case err == nil:
		err = json.Unmarshal(b, &c.e)
	}
	if err != nil {
		return nil, fmt.Errorf("abrir %s: %w", arquivo, err)
	}
	c.digital = resumo(c.e.Cert)
	return c, nil
}

func (c *Central) guardar() error {
	b, err := json.Marshal(c.e)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(c.arquivo), 0o700); err != nil {
		return err
	}
	if err := os.WriteFile(c.arquivo+".novo", b, 0o600); err != nil {
		return err
	}
	return os.Rename(c.arquivo+".novo", c.arquivo)
}

// Comecar abre a porta se já houver celular ligado ou convite valendo.
func (c *Central) Comecar() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if vale := c.e.vale(); len(c.e.Aparelhos) > 0 || vale {
		if vale {
			c.vigiar(time.Until(time.UnixMilli(c.e.Ate)))
		}
		if err := c.abrir(); err != nil {
			c.log.Warn("a porta do celular não abriu", "erro", err)
		}
	}
}

// Convidar cria um código novo, que liga um aparelho só. Sem prazo pedido, vale 10 minutos.
func (c *Central) Convidar(prazo time.Duration) (Convite, error) {
	if prazo <= 0 {
		prazo = validade
	}
	prazo = min(prazo, maiorPrazo)
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.abrir(); err != nil {
		return Convite{}, fmt.Errorf("a porta %s não abriu, outro programa pode estar com ela", c.Porta)
	}
	c.e.Codigo, c.e.Ate, c.e.Erros, c.e.UsadoPor = sortear(), time.Now().Add(prazo).UnixMilli(), 0, nil
	if err := c.guardar(); err != nil {
		return Convite{}, err
	}
	c.vigiar(prazo)
	return convite(c.e.Codigo, c.digital, c.Porta, c.e.Ate, c.fora), nil
}

// vigiar olha, passado o prazo, se a porta ainda precisa ficar aberta.
func (c *Central) vigiar(prazo time.Duration) {
	time.AfterFunc(prazo+time.Second, func() {
		c.mu.Lock()
		defer c.mu.Unlock()
		c.fecharSeSobrar()
	})
}

// Desistir gasta o código que estava na tela.
func (c *Central) Desistir() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.e.Codigo = ""
	c.guardar() //nolint:errcheck // no pior caso ele vence sozinho
	c.fecharSeSobrar()
}

func (c *Central) fecharSeSobrar() {
	if c.aberta != nil && len(c.e.Aparelhos) == 0 && !c.e.vale() && time.Now().After(c.adeus) {
		c.fechar()
	}
}

func (c *Central) fechar() {
	if c.aberta != nil {
		c.aberta.Close()
		c.aberta = nil
	}
	if c.parar != nil {
		c.parar()
		c.parar = nil
	}
}

// Aparelhos ligados, o mais novo primeiro.
func (c *Central) Aparelhos() []Aparelho {
	c.mu.Lock()
	defer c.mu.Unlock()
	saida := []Aparelho{}
	for _, x := range slices.Backward(c.e.Aparelhos) {
		saida = append(saida, Aparelho{x.ID, x.Nome, x.CriadoEm, x.VistoEm, len(c.ligados[x.ID]) > 0})
	}
	return saida
}

// Desligar corta um celular na hora, inclusive o que ele tem aberto.
func (c *Central) Desligar(id int64) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.e.Aparelhos = slices.DeleteFunc(c.e.Aparelhos, func(x conhecido) bool {
		if x.ID == id && bytes.Equal(x.Token, c.e.UsadoPor) {
			c.e.Codigo = "" // senão, ele voltaria repetindo o mesmo código
		}
		return x.ID == id
	})
	for x := range c.ligados[id] {
		go x.Close()
	}
	// A porta fica mais um pouco: é nela que o celular descobre que foi desligado.
	c.adeus = time.Now().Add(c.Despedida)
	c.vigiar(c.Despedida)
	return c.guardar()
}

// Parar encerra tudo.
func (c *Central) Parar() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.fechar()
	select {
	case <-c.fim: // já parou
		return
	default:
		close(c.fim)
	}
	for _, xs := range c.ligados {
		for x := range xs {
			go x.Close()
		}
	}
	c.guardar() //nolint:errcheck // só a hora do último contato
}

func (c *Central) abrir() error {
	if c.aberta != nil {
		return nil
	}
	cert, err := abrirIdentidade(c.e.Cert, c.e.Chave)
	if err != nil {
		return err
	}
	fora, err := pontoDeFora(filepath.Dir(c.arquivo), cert)
	if err != nil {
		return err
	}
	l, err := net.Listen("tcp", net.JoinHostPort(c.Escuta, c.Porta))
	if err != nil {
		return err
	}
	c.aberta, c.fora = l, fora
	regras := &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12, SessionTicketsDisabled: true}
	go func() {
		for {
			n, err := l.Accept()
			if errors.Is(err, net.ErrClosed) {
				return
			}
			if err != nil {
				time.Sleep(100 * time.Millisecond)
				continue
			}
			c.receber(n, regras)
		}
	}()
	if fora != nil {
		naPonte, parar := context.WithCancel(context.Background())
		c.parar = parar
		falhou := false
		go ponte.Manter(naPonte, fora.Endereco, fora.chave, func(n net.Conn) { c.receber(n, regras) }, func(ligada bool, err error) {
			switch {
			case ligada:
				falhou = false
				c.log.Info("ponte ligada: o celular alcança este computador fora de casa")
			case !falhou && naPonte.Err() == nil:
				falhou = true
				c.log.Warn("ponte fora do ar, tentando de novo", "erro", err)
			}
		})
	}
	return nil
}

func (c *Central) receber(n net.Conn, regras *tls.Config) {
	select {
	case c.vagas <- struct{}{}: // quem ainda não se identificou ocupa vaga
		go c.atender(tls.Server(n, regras))
	default:
		n.Close()
	}
}

func lerLinha(r *bufio.Reader) (string, error) {
	var b []byte
	for len(b) < 600 {
		x, err := r.ReadByte()
		if err != nil {
			return "", err
		}
		if x == '\n' {
			return string(b), nil
		}
		b = append(b, x)
	}
	return "", errRecusado
}

// atender conversa com um aparelho. A primeira linha diz quem é e o que quer:
//
//	PAREAR prova nome resumo  liga um aparelho novo; o token nasce nele, e só o resumo vem
//	PAREAR prova nome         o mesmo, no aplicativo até 0.1.3: o token nasce aqui
//	TELA token                daqui em diante, HTTP
//
// Quem não se identifica não chega ao servidor.
func (c *Central) atender(n *tls.Conn) {
	defer func() { <-c.vagas }()
	passou := false
	defer func() {
		if !passou {
			n.Close()
		}
	}()
	n.SetDeadline(time.Now().Add(10 * time.Second)) //nolint:errcheck // o uso acusa
	if n.HandshakeContext(context.Background()) != nil {
		return
	}
	r := bufio.NewReader(n)
	l, err := lerLinha(r)
	if err != nil {
		return
	}
	p := strings.Fields(l)
	switch {
	case (len(p) == 3 || len(p) == 4) && p[0] == "PAREAR":
		c.parear(n, p[1:])
	case len(p) == 2 && p[0] == "TELA":
		id, ok := c.quem(p[1])
		if !ok {
			io.WriteString(n, "NAO\n") //nolint:errcheck // o celular volta para a tela de ligar
			return
		}
		x := &conexao{Conn: n, r: r}
		if x.saiu = c.anotar(id, x); x.saiu == nil { // desligado neste instante
			io.WriteString(n, "NAO\n") //nolint:errcheck // idem
			return
		}
		passou = true
		if _, err := fmt.Fprintf(n, "OK %s\n", c.lugares()); err != nil {
			x.Close()
			return
		}
		n.SetDeadline(time.Time{}) //nolint:errcheck // agora quem cuida é o servidor HTTP
		select {
		case c.telas <- x:
		case <-c.fim:
			x.Close()
		}
	}
}

// lugares onde este computador está agora: o celular guarda para a próxima vez.
func (c *Central) lugares() string {
	ips, nome := Enderecos()
	l := make([]string, 0, len(ips)+1)
	for _, ip := range ips {
		l = append(l, ip.String())
	}
	if nome != "" {
		l = append(l, nome)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.fora != nil { // depois do nome: o aplicativo antigo mostra o primeiro que não é número
		l = append(l, c.fora.noAviso())
	}
	if len(l) == 0 {
		return "-"
	}
	return strings.Join(l, ",")
}

// Motivos de um código não servir. Vão até o celular, que explica à pessoa.
const (
	foiErrado  = "errado"
	foiVencido = "vencido"
	foiUsado   = "usado"
	foiMuitos  = "muitos"
)

type chegada struct {
	prova []byte
	extra string // o que entrou na prova além do código
	hash  []byte // resumo do token deste celular
	nome  string
}

// usar confere a prova e guarda o celular, tudo ou nada: tentativa que falha não
// gasta o código. O mesmo celular pode repetir, porque a resposta às vezes se
// perde no caminho.
func (c *Central) usar(x chegada) (codigo string, novo bool, motivo string, err error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	codigo = c.e.Codigo
	switch {
	case codigo == "":
		return "", false, foiErrado, nil
	case c.e.Erros >= maxErros:
		return "", false, foiMuitos, nil
	case !hmac.Equal(x.prova, prova(codigo, "celular", c.digital, x.extra)):
		c.e.Erros++
		return "", false, foiErrado, c.guardar()
	case c.e.UsadoPor != nil:
		if !bytes.Equal(c.e.UsadoPor, x.hash) {
			motivo = foiUsado
		}
		return codigo, false, motivo, nil
	case time.Now().UnixMilli() >= c.e.Ate:
		return "", false, foiVencido, nil
	}
	antes := c.e
	c.e.Ultimo++
	c.e.Aparelhos = append(slices.Clone(c.e.Aparelhos), conhecido{c.e.Ultimo, x.nome, x.hash, time.Now().UnixMilli(), 0})
	c.e.UsadoPor = x.hash
	if err := c.guardar(); err != nil {
		c.e = antes
		return "", false, "", err
	}
	return codigo, true, "", nil
}

func (c *Central) parear(n net.Conn, p []string) {
	recebida, e1 := b64.DecodeString(p[0])
	bruto, e2 := b64.DecodeString(p[1])
	if e1 != nil || e2 != nil {
		return
	}
	x := chegada{prova: recebida}
	token := ""
	if len(p) == 3 {
		var err error
		if x.hash, err = b64.DecodeString(p[2]); err != nil || len(x.hash) != 32 {
			return
		}
		x.extra = p[2]
	} else {
		bruta := make([]byte, 32)
		rand.Read(bruta)
		token = b64.EncodeToString(bruta)
		h := sha256.Sum256([]byte(token))
		x.hash = h[:]
	}
	x.nome = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == unicode.ReplacementChar {
			return -1
		}
		return r
	}, strings.TrimSpace(string(bruto)))
	if r := []rune(x.nome); len(r) > 60 {
		x.nome = string(r[:60])
	}
	if x.nome == "" {
		x.nome = "Celular"
	}
	codigo, novo, motivo, err := c.usar(x)
	if err != nil {
		c.log.Error("guardar o celular", "erro", err)
		io.WriteString(n, "NAO painel\n") //nolint:errcheck // o celular explica
		return
	}
	if motivo != "" {
		c.log.Warn("um celular tentou se ligar e não entrou", "codigo", motivo)
		fmt.Fprintf(n, "NAO %s\n", motivo) //nolint:errcheck // idem
		return
	}
	if token != "" {
		fmt.Fprintf(n, "OK %s %s\n", token, b64.EncodeToString(prova(codigo, "painel", c.digital, token))) //nolint:errcheck // se cair aqui, o aplicativo antigo precisa de outro código
	} else { // se a resposta se perder, ele repete e recebe a mesma
		fmt.Fprintf(n, "OK %s %s\n", c.lugares(), b64.EncodeToString(prova(codigo, "painel", c.digital, x.extra))) //nolint:errcheck // idem
	}
	if novo {
		c.log.Info("celular ligado", "nome", x.nome)
	}
}

func (c *Central) quem(token string) (int64, bool) {
	h := sha256.Sum256([]byte(token))
	c.mu.Lock()
	defer c.mu.Unlock()
	for i := range c.e.Aparelhos {
		if x := &c.e.Aparelhos[i]; hmac.Equal(x.Token, h[:]) {
			x.VistoEm = time.Now().UnixMilli()
			return x.ID, true
		}
	}
	return 0, false
}

func (c *Central) anotar(id int64, x net.Conn) func() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !slices.ContainsFunc(c.e.Aparelhos, func(a conhecido) bool { return a.ID == id }) {
		return nil
	}
	if c.ligados[id] == nil {
		c.ligados[id] = map[net.Conn]bool{}
	}
	c.ligados[id][x] = true
	return func() {
		c.mu.Lock()
		defer c.mu.Unlock()
		if delete(c.ligados[id], x); len(c.ligados[id]) == 0 {
			delete(c.ligados, id)
		}
	}
}

// conexao de um celular já conhecido.
type conexao struct {
	net.Conn
	r    *bufio.Reader
	saiu func()
	uma  sync.Once
}

func (x *conexao) Read(b []byte) (int, error) { return x.r.Read(b) }
func (x *conexao) Close() error {
	x.uma.Do(x.saiu)
	return x.Conn.Close()
}

// Accept, Close e Addr entregam os celulares ao servidor HTTP.
func (c *Central) Accept() (net.Conn, error) {
	select {
	case x := <-c.telas:
		return x, nil
	case <-c.fim:
		return nil, net.ErrClosed
	}
}

// Close não faz nada: quem encerra é Parar.
func (c *Central) Close() error { return nil }

// Addr da porta do celular.
func (c *Central) Addr() net.Addr { return &net.TCPAddr{} }
