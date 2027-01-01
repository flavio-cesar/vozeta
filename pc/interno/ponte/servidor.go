package ponte

import (
	"context"
	"crypto/ed25519"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/netip"
	"os"
	"sync"
	"sync/atomic"
	"time"
)

// Limites da ponte. Ela é pequena de propósito: serve a poucos painéis.
const (
	maxTotal     = 256
	maxPorRede   = 64
	maxProntas   = 12
	porMinuto    = 240
	maxErros     = 10
	castigo      = 15 * time.Minute
	semMovimento = 4 * time.Minute
)

// Servidor da ponte, igual ao que roda no servidor. Aqui, só os testes usam. Só conhece as chaves públicas dos painéis que atende.
type Servidor struct {
	log    *slog.Logger
	salas  map[[16]byte]*sala
	total  chan struct{}
	mu     sync.Mutex
	redes  map[netip.Prefix]*rede
	varreu time.Time
}

type sala struct {
	publica ed25519.PublicKey
	fila    chan *visita
	mu      sync.Mutex
	prontas map[net.Conn]struct{}
}

type rede struct {
	abertas, chegaram, erros int
	minuto, erroAte          time.Time
}

// visita é um celular esperando uma conexão do painel.
type visita struct {
	n       net.Conn
	atendeu chan net.Conn // nulo: a conexão do painel estava morta, tente outra
}

// Nova ponte para estes painéis.
func Nova(log *slog.Logger, paineis []string) (*Servidor, error) {
	s := &Servidor{log: log, salas: map[[16]byte]*sala{}, total: make(chan struct{}, maxTotal), redes: map[netip.Prefix]*rede{}}
	for _, p := range paineis {
		b, err := b64.DecodeString(p)
		if err != nil || len(b) != ed25519.PublicKeySize {
			return nil, errors.New("chave de painel inválida na lista")
		}
		s.salas[Sala(b)] = &sala{publica: b, fila: make(chan *visita), prontas: map[net.Conn]struct{}{}}
	}
	if len(s.salas) == 0 {
		return nil, errors.New("a lista de painéis está vazia")
	}
	return s, nil
}

// Atender até o contexto acabar.
func (s *Servidor) Atender(ctx context.Context, l net.Listener) error {
	defer context.AfterFunc(ctx, func() { l.Close() })()
	for {
		n, err := l.Accept()
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			if errors.Is(err, net.ErrClosed) {
				return err
			}
			time.Sleep(100 * time.Millisecond)
			continue
		}
		select {
		case s.total <- struct{}{}:
		default:
			n.Close()
			continue
		}
		r, ok := s.entrar(n)
		if !ok {
			n.Close()
			<-s.total
			continue
		}
		go func() {
			defer func() { n.Close(); s.sair(r); <-s.total }()
			s.conversar(ctx, n, r)
		}()
	}
}

func redeDe(n net.Conn) netip.Prefix {
	a, err := netip.ParseAddrPort(n.RemoteAddr().String())
	if err != nil {
		return netip.Prefix{}
	}
	ip, bits := a.Addr().Unmap(), 32
	if ip.Is6() {
		bits = 64
	}
	p, _ := ip.WithZone("").Prefix(bits)
	return p
}

func (s *Servidor) entrar(n net.Conn) (netip.Prefix, bool) {
	p, agora := redeDe(n), time.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if agora.Sub(s.varreu) > time.Minute { // esquece quem não volta
		s.varreu = agora
		for k, x := range s.redes {
			if x.abertas == 0 && agora.After(x.erroAte) && agora.Sub(x.minuto) > time.Minute {
				delete(s.redes, k)
			}
		}
	}
	x := s.redes[p]
	if x == nil {
		if len(s.redes) > 20_000 {
			return p, false
		}
		x = &rede{}
		s.redes[p] = x
	}
	if agora.Sub(x.minuto) > time.Minute {
		x.minuto, x.chegaram = agora, 0
	}
	if agora.After(x.erroAte) && x.erros >= maxErros {
		x.erros = 0
	}
	x.chegaram++
	if x.erros >= maxErros || x.abertas >= maxPorRede || x.chegaram > porMinuto {
		return p, false
	}
	x.abertas++
	return p, true
}

func (s *Servidor) sair(p netip.Prefix) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.redes[p].abertas--
}

func (s *Servidor) errou(p netip.Prefix) {
	s.mu.Lock()
	defer s.mu.Unlock()
	x := s.redes[p]
	x.erros++
	x.erroAte = time.Now().Add(castigo)
}

func (s *Servidor) conversar(ctx context.Context, n net.Conn, r netip.Prefix) {
	l, err := ler(n, paciencia)
	if err != nil {
		return
	}
	quem, dado := partes(l)
	switch {
	case quem == "PAINEL" && len(dado) == ed25519.PublicKeySize:
		x := s.salas[Sala(dado)]
		sorteio := desafio()
		if escrever(n, sorteio) != nil {
			return
		}
		l, err := ler(n, paciencia)
		if err != nil {
			return
		}
		if ass, err := b64.DecodeString(l); err != nil || x == nil || !ed25519.Verify(x.publica, []byte(contexto+sorteio), ass) {
			s.errou(r)
			return
		}
		s.painel(ctx, x, n)
	case quem == "CELULAR" && len(dado) == 16:
		x := s.salas[[16]byte(dado)]
		if x == nil {
			s.errou(r)
			return
		}
		s.celular(ctx, x, n)
	default:
		s.errou(r)
	}
}

// painel deixa a conexão pronta até um celular precisar dela.
func (s *Servidor) painel(ctx context.Context, x *sala, n net.Conn) {
	x.mu.Lock()
	cheia := len(x.prontas) >= maxProntas
	if !cheia {
		x.prontas[n] = struct{}{}
	}
	primeira := len(x.prontas) == 1
	x.mu.Unlock()
	if cheia {
		return
	}
	largar := func() {
		x.mu.Lock()
		delete(x.prontas, n)
		vazia := len(x.prontas) == 0
		x.mu.Unlock()
		if vazia {
			s.log.Debug("painel sem conexão pronta")
		}
	}
	defer largar()
	if escrever(n, "OK") != nil {
		return
	}
	if primeira {
		s.log.Debug("painel na ponte")
	}
	pulso := time.NewTicker(ritmo)
	defer pulso.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-pulso.C:
			if escrever(n, "P") != nil {
				return
			}
			if l, err := ler(n, 2*paciencia); err != nil || l != "P" {
				return
			}
		case v := <-x.fila:
			if escrever(n, "VAI") == nil {
				if l, err := ler(n, paciencia); err == nil && l == "SIM" {
					largar()
					if escrever(v.n, "OK") == nil {
						juntar(v.n, n)
					}
					close(v.atendeu)
					return
				}
			}
			// O computador sumiu sem se despedir: as outras prontas também devem
			// estar mortas. Se não estiverem, ele abre de novo na hora.
			x.mu.Lock()
			for outra := range x.prontas {
				if outra != n {
					outra.Close()
				}
			}
			x.mu.Unlock()
			v.atendeu <- nil
			return
		}
	}
}

func (s *Servidor) celular(ctx context.Context, x *sala, n net.Conn) {
	fim := time.NewTimer(8 * time.Second)
	defer fim.Stop()
	v := &visita{n: n, atendeu: make(chan net.Conn, 1)}
	for {
		select {
		case <-ctx.Done():
			return
		case <-fim.C:
			escrever(n, "FORA") //nolint:errcheck // ele desiste de qualquer jeito
			return
		case x.fila <- v:
		}
		if _, tentar := <-v.atendeu; !tentar {
			return // juntar já cuidou de tudo
		}
	}
}

// juntar leva os bytes de um lado para o outro, sem olhar e sem guardar.
func juntar(a, b net.Conn) {
	var g sync.WaitGroup
	var andou atomic.Int64 // num aviso, só um lado fala: o silêncio que conta é o dos dois
	andou.Store(time.Now().UnixNano())
	levar := func(para, de net.Conn) {
		defer g.Done()
		buf := make([]byte, 16<<10)
		for {
			de.SetReadDeadline(time.Now().Add(semMovimento)) //nolint:errcheck // o Read acusa
			k, err := de.Read(buf)
			if k > 0 {
				andou.Store(time.Now().UnixNano())
				para.SetWriteDeadline(time.Now().Add(30 * time.Second)) //nolint:errcheck // o Write acusa
				if _, e := para.Write(buf[:k]); e != nil {
					break
				}
			}
			if errors.Is(err, io.EOF) { // acabou deste lado; o outro ainda pode terminar
				if t, ok := para.(*net.TCPConn); ok {
					t.CloseWrite() //nolint:errcheck // idem
				}
				time.AfterFunc(10*time.Second, func() { a.Close(); b.Close() })
				return
			}
			if errors.Is(err, os.ErrDeadlineExceeded) && time.Since(time.Unix(0, andou.Load())) < semMovimento {
				continue
			}
			if err != nil {
				break
			}
		}
		a.Close()
		b.Close()
	}
	g.Add(2)
	go levar(a, b)
	go levar(b, a)
	g.Wait()
}
