package ponte

import (
	"context"
	"crypto/ed25519"
	"errors"
	"math/rand/v2"
	"net"
	"sync"
	"time"
)

// prontas é quantas conexões o painel deixa esperando na ponte. O celular usa
// três, texto, espera e áudio; com elas prontas, ninguém espera.
const prontas = 4

// Manter deixa o painel alcançável pela ponte até o contexto acabar. Se a
// internet cair, volta sozinho. Cada celular que chega vai para receber.
func Manter(ctx context.Context, endereco string, chave ed25519.PrivateKey, receber func(net.Conn), mudou func(ligada bool, err error)) {
	var g sync.WaitGroup
	var mu sync.Mutex
	dentro, avisado := 0, false
	conta := func(n int, err error) {
		mu.Lock()
		defer mu.Unlock()
		dentro += n
		if ligada := dentro > 0; n != 0 && ligada != avisado {
			avisado = ligada
			mudou(ligada, err)
		} else if n == 0 && !ligada {
			mudou(false, err)
		}
	}
	for range prontas {
		g.Go(func() {
			espera := time.Second
			for ctx.Err() == nil {
				entrou := false
				n, err := esperar(ctx, endereco, chave, func() { entrou = true; conta(1, nil) })
				if err == nil {
					conta(-1, nil)
					espera = time.Second
					go receber(n)
					continue
				}
				if ctx.Err() != nil {
					return
				}
				if entrou {
					conta(-1, err)
					espera = time.Second
				} else {
					conta(0, err)
				}
				select {
				case <-ctx.Done():
				case <-time.After(espera + rand.N(espera/2)):
				}
				espera = min(espera*2, 30*time.Second)
			}
		})
	}
	g.Wait()
}

func esperar(ctx context.Context, endereco string, chave ed25519.PrivateKey, entrou func()) (net.Conn, error) {
	d := net.Dialer{Timeout: 10 * time.Second, KeepAlive: 20 * time.Second}
	n, err := d.DialContext(ctx, "tcp", endereco)
	if err != nil {
		return nil, err
	}
	parar := context.AfterFunc(ctx, func() { n.Close() })
	ok := false
	defer func() {
		if !ok {
			parar()
			n.Close()
		}
	}()
	if err := escrever(n, "PAINEL "+Texto(chave.Public().(ed25519.PublicKey))); err != nil {
		return nil, err
	}
	sorteio, err := ler(n, 10*time.Second)
	if err != nil {
		return nil, err
	}
	if err := escrever(n, b64.EncodeToString(ed25519.Sign(chave, []byte(contexto+sorteio)))); err != nil {
		return nil, err
	}
	if l, err := ler(n, 10*time.Second); err != nil || l != "OK" {
		return nil, errors.New("a ponte não aceitou este painel")
	}
	entrou()
	for {
		l, err := ler(n, 2*ritmo+10*time.Second)
		if err != nil {
			return nil, err
		}
		switch l {
		case "P":
			err = escrever(n, "P")
		case "VAI":
			if err = escrever(n, "SIM"); err == nil {
				n.SetDeadline(time.Time{}) //nolint:errcheck // quem recebe cuida
				if ok = parar(); ok {
					return n, nil
				}
				return nil, ctx.Err()
			}
		default:
			err = errors.New("a ponte disse algo estranho")
		}
		if err != nil {
			return nil, err
		}
	}
}
