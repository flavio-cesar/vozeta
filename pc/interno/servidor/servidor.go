// Package servidor atende a tela do computador e os celulares ligados.
package servidor

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/flavio-cesar/vozeta/pc/interno/acervo"
	"github.com/flavio-cesar/vozeta/pc/interno/celular"
)

// Servidor com as duas portas de entrada.
type Servidor struct {
	Acervo  *acervo.Acervo
	Central *celular.Central
	Log     *slog.Logger
	Tela    fs.FS
	Versao  string
	// AbrirPasta mostra a pasta no Explorador.
	AbrirPasta func() error
	Fim        <-chan struct{}
}

// Celular é o que um aparelho ligado enxerga: só os dados, nunca as ligações.
func (s *Servidor) Celular() http.Handler {
	m := http.NewServeMux()
	s.dados(m)
	return limites(m)
}

// Computador é a tela local. Não tem senha: só atende neste computador e só
// aceita pedido feito pela própria página.
func (s *Servidor) Computador() http.Handler {
	api := http.NewServeMux()
	s.dados(api)
	api.HandleFunc("GET /api/estado", func(w http.ResponseWriter, _ *http.Request) {
		responder(w, 200, map[string]any{"versao": s.Versao, "pasta": s.Acervo.Raiz, "aparelhos": s.Central.Aparelhos()})
	})
	api.HandleFunc("POST /api/convite", func(w http.ResponseWriter, r *http.Request) {
		horas, _ := strconv.Atoi(r.URL.Query().Get("horas"))
		c, err := s.Central.Convidar(time.Duration(horas) * time.Hour)
		if err != nil {
			responder(w, 500, map[string]string{"erro": err.Error()})
			return
		}
		lado, desenho, err := c.Desenho()
		if err != nil {
			responder(w, 500, map[string]string{"erro": err.Error()})
			return
		}
		responder(w, 200, map[string]any{"texto": c.Texto, "endereco": c.Endereco, "codigo": c.Codigo, "ate": c.Ate, "pelaPonte": c.PelaPonte, "lado": lado, "desenho": desenho})
	})
	api.HandleFunc("DELETE /api/convite", func(w http.ResponseWriter, _ *http.Request) {
		s.Central.Desistir()
		responder(w, 200, nil)
	})
	api.HandleFunc("DELETE /api/aparelhos/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err := s.Central.Desligar(id); err != nil {
			s.falhou(w, err)
			return
		}
		responder(w, 200, nil)
	})
	api.HandleFunc("DELETE /api/itens/{id}", func(w http.ResponseWriter, r *http.Request) {
		if err := s.Acervo.Apagar(r.PathValue("id")); err != nil && !errors.Is(err, acervo.ErrNaoAchei) {
			s.falhou(w, err)
			return
		}
		responder(w, 200, nil)
	})
	api.HandleFunc("POST /api/pasta", func(w http.ResponseWriter, _ *http.Request) {
		if err := s.AbrirPasta(); err != nil {
			s.falhou(w, err)
			return
		}
		responder(w, 200, nil)
	})
	arquivos := http.FileServerFS(s.Tela)
	return limites(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// O nome no pedido barra site que aponta o próprio endereço para cá.
		nome, _, _ := strings.Cut(r.Host, ":")
		if nome != "127.0.0.1" && nome != "localhost" {
			http.Error(w, "endereço não atendido", http.StatusMisdirectedRequest)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			// Outro site não consegue mandar este cabeçalho sem licença, e aqui ninguém dá licença.
			if o := r.Header.Get("Origin"); r.Header.Get("X-Roteiros") != "1" || (o != "" && o != "http://"+r.Host) {
				responder(w, 403, map[string]string{"erro": "pedido de fora"})
				return
			}
			api.ServeHTTP(w, r)
			return
		}
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self' blob: data:; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cache-Control", "no-cache")
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			h.Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		arquivos.ServeHTTP(w, r)
	}))
}

func (s *Servidor) dados(m *http.ServeMux) {
	m.HandleFunc("GET /api/mudancas", func(w http.ResponseWriter, r *http.Request) {
		desde, _ := strconv.ParseInt(r.FormValue("desde"), 10, 64)
		rev, itens := s.Acervo.Mudancas(desde)
		// Em partes: uma biblioteca grande não passa inteira de uma vez pelo celular.
		n, peso := 0, 0
		for n < len(itens) && (n == 0 || peso < 1<<20) {
			peso += len(itens[n].Dados)
			n++
		}
		mais := n < len(itens)
		if mais {
			rev = itens[n-1].Rev
		}
		responder(w, 200, map[string]any{"rev": rev, "itens": itens[:n], "mais": mais})
	})
	m.HandleFunc("GET /api/espera", func(w http.ResponseWriter, r *http.Request) {
		desde, _ := strconv.ParseInt(r.FormValue("desde"), 10, 64)
		rev, muda := s.Acervo.Rev()
		if rev <= desde {
			select {
			case <-muda:
			case <-time.After(25 * time.Second):
			case <-r.Context().Done():
				return
			case <-s.Fim:
			}
			rev, _ = s.Acervo.Rev()
		}
		responder(w, 200, map[string]any{"rev": rev})
	})
	m.HandleFunc("PUT /api/itens/{id}", func(w http.ResponseWriter, r *http.Request) {
		var p struct {
			Tipo  string          `json:"tipo"`
			Base  int64           `json:"base"`
			Dados json.RawMessage `json:"dados"`
			Texto string          `json:"texto"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<20)).Decode(&p) != nil {
			s.falhou(w, acervo.ErrRuim)
			return
		}
		i, err := s.Acervo.Guardar(r.PathValue("id"), p.Tipo, p.Base, p.Dados, p.Texto)
		switch {
		case errors.Is(err, acervo.ErrMudou):
			responder(w, 409, i)
		case err != nil:
			s.falhou(w, err)
		default:
			responder(w, 200, map[string]any{"rev": i.Rev})
		}
	})
	m.HandleFunc("GET /api/audio/{id}/tem", func(w http.ResponseWriter, r *http.Request) {
		if p, err := s.Acervo.Audio(r.PathValue("id")); err == nil {
			if x, err := os.Stat(p); err == nil {
				saida := map[string]any{"tem": x.Size(), "pronto": true}
				if r.FormValue("conferir") != "" {
					if saida["sha"], err = acervo.Resumo(p); err != nil {
						s.falhou(w, err)
						return
					}
				}
				responder(w, 200, saida)
				return
			}
		}
		responder(w, 200, map[string]any{"tem": s.Acervo.Chegando(r.PathValue("id")), "pronto": false, "fora": s.Acervo.Excluido(r.PathValue("id"))})
	})
	m.HandleFunc("PUT /api/audio/{id}", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		de, e1 := strconv.ParseInt(q.Get("de"), 10, 64)
		total, e2 := strconv.ParseInt(q.Get("total"), 10, 64)
		if e1 != nil || e2 != nil {
			s.falhou(w, acervo.ErrRuim)
			return
		}
		// Lê o pedaço inteiro antes: um celular lento não segura quem está na outra ponta.
		b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 8<<20))
		if err != nil {
			s.falhou(w, acervo.ErrRuim)
			return
		}
		tem, err := s.Acervo.Receber(q.Get("dono"), r.PathValue("id"), q.Get("ext"), de, total, q.Get("sha"), bytes.NewReader(b))
		switch {
		case errors.Is(err, acervo.ErrMudou):
			responder(w, 409, map[string]any{"tem": tem})
		case err != nil:
			s.falhou(w, err)
		default:
			saida := map[string]any{"tem": tem, "pronto": tem == total}
			if tem == total {
				saida["sha"] = q.Get("sha") // Receber só chega aqui se o arquivo inteiro bateu
			}
			responder(w, 200, saida)
		}
	})
	m.HandleFunc("GET /api/audio/{id}", func(w http.ResponseWriter, r *http.Request) {
		p, err := s.Acervo.Audio(r.PathValue("id"))
		if err != nil {
			s.falhou(w, err)
			return
		}
		f, err := os.Open(p)
		if err != nil {
			s.falhou(w, err)
			return
		}
		defer f.Close()
		x, err := f.Stat()
		if err != nil {
			s.falhou(w, err)
			return
		}
		de, _ := strconv.ParseInt(r.FormValue("de"), 10, 64)
		quer, _ := strconv.ParseInt(r.FormValue("quer"), 10, 64)
		if de < 0 || de > x.Size() {
			s.falhou(w, acervo.ErrRuim)
			return
		}
		if quer <= 0 || quer > x.Size()-de {
			quer = x.Size() - de
		}
		h := w.Header()
		h.Set("Content-Type", "application/octet-stream")
		h.Set("X-Total", strconv.FormatInt(x.Size(), 10))
		h.Set("Content-Length", strconv.FormatInt(quer, 10))
		if _, err := f.Seek(de, io.SeekStart); err == nil {
			io.CopyN(w, f, quer) //nolint:errcheck // quem pediu percebe pelo tamanho
		}
	})
}

func limites(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 17<<20)
		h.ServeHTTP(w, r)
	})
}

func (s *Servidor) falhou(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, acervo.ErrRuim):
		responder(w, 400, map[string]string{"erro": err.Error()})
	case errors.Is(err, acervo.ErrNaoAchei):
		responder(w, 404, map[string]string{"erro": err.Error()})
	case errors.Is(err, acervo.ErrApagado):
		responder(w, 410, map[string]string{"erro": err.Error()})
	default:
		s.Log.Error("pedido", "erro", err)
		responder(w, 500, map[string]string{"erro": "O computador não conseguiu guardar. Confira o espaço em disco."})
	}
}

func responder(w http.ResponseWriter, cod int, o any) {
	b, err := json.Marshal(o)
	if err != nil {
		cod, b = 500, []byte(`{}`)
	}
	h := w.Header()
	h.Set("Content-Type", "application/json; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	h.Set("Content-Length", strconv.Itoa(len(b)))
	w.WriteHeader(cod)
	w.Write(b) //nolint:errcheck // quem pediu já saiu
}
