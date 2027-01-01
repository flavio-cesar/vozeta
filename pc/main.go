// Vozeta no computador: guarda os roteiros e as gravações numa pasta, mostra o
// painel no navegador e conversa com o celular ligado.
package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"time"

	"github.com/flavio-cesar/vozeta/pc/interno/acervo"
	"github.com/flavio-cesar/vozeta/pc/interno/celular"
	"github.com/flavio-cesar/vozeta/pc/interno/roteiro"
	"github.com/flavio-cesar/vozeta/pc/interno/servidor"
)

//go:embed all:web/dist
var tela embed.FS

//go:embed marca.json
var marca []byte

var versao = "dev"

func main() {
	if err := rodar(); err != nil {
		fmt.Fprintln(os.Stderr, "Erro:", err)
		os.Exit(1)
	}
}

func rodar() error {
	var m struct{ Nome string }
	if err := json.Unmarshal(marca, &m); err != nil {
		return err
	}
	casa, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	config, err := os.UserConfigDir()
	if err != nil {
		return err
	}
	pasta := flag.String("pasta", filepath.Join(casa, m.Nome), "onde ficam os roteiros e as gravações")
	porta := flag.String("porta", "4817", "porta do painel, só neste computador")
	portaCelular := flag.String("celular", "4819", "porta que o celular usa")
	ligacoes := flag.String("ligacoes", filepath.Join(config, "painel-roteiros", "celulares.json"), "onde ficam os celulares ligados")
	escuta := flag.String("escuta", "", "endereço da porta do celular; vazio atende em todas as redes")
	quieto := flag.Bool("sem-navegador", false, "não abre o navegador")
	flag.Usage = func() {
		fmt.Fprintf(flag.CommandLine.Output(), "%s %s\n\n  %[3]s                    abre o painel\n  %[3]s enviar ARQUIVO.md  manda um roteiro para o painel e para o celular\n  %[3]s ligar [HORAS]      mostra um link para colar no celular; vale 48 horas, até 72\n  %[3]s ponte ENDEREÇO     usa uma ponte sua para o celular funcionar fora de casa; sem endereço, só mostra a chave; \"desligar\" volta atrás\n\n", m.Nome, versao, filepath.Base(os.Args[0]))
		flag.PrintDefaults()
	}
	flag.Parse()
	if flag.Arg(0) == "enviar" {
		return enviar(*pasta, flag.Args()[1:])
	}
	endereco := "http://127.0.0.1:" + *porta
	if flag.Arg(0) == "ligar" {
		return ligar(endereco, flag.Arg(1))
	}
	if flag.Arg(0) == "ponte" {
		return usarPonte(*ligacoes, flag.Arg(1))
	}
	l, err := net.Listen("tcp", "127.0.0.1:"+*porta)
	if err != nil {
		if jaAberto(endereco) {
			if !*quieto {
				abrir(endereco) //nolint:errcheck // o endereço está escrito abaixo
			}
			fmt.Println(m.Nome, "já está aberto em", endereco)
			return nil
		}
		return fmt.Errorf("a porta %s está com outro programa: %w", *porta, err)
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	a, err := acervo.Abrir(*pasta)
	if err != nil {
		return err
	}
	c, err := celular.Nova(*ligacoes, log, *portaCelular)
	if err != nil {
		return err
	}
	c.Escuta = *escuta
	web, err := fs.Sub(tela, "web/dist")
	if err != nil {
		return err
	}
	ctx, parar := signal.NotifyContext(context.Background(), os.Interrupt)
	defer parar()
	s := &servidor.Servidor{Acervo: a, Central: c, Log: log, Tela: web, Versao: versao, Fim: ctx.Done(), AbrirPasta: func() error { return abrir(a.Raiz) }}
	pc := &http.Server{Handler: s.Computador(), ReadHeaderTimeout: 10 * time.Second}
	cel := &http.Server{Handler: s.Celular(), ReadHeaderTimeout: 60 * time.Second, IdleTimeout: 5 * time.Minute}
	falhas := make(chan error, 2)
	go func() { falhas <- pc.Serve(l) }()
	go func() { falhas <- cel.Serve(c) }()
	c.Comecar()
	go func() {
		for range time.Tick(3 * time.Second) {
			a.Entrada(func(nome, texto string) error { return entrar(a, log, nome, texto) })
		}
	}()
	fmt.Printf("%s aberto em %s\nPasta: %s\nDeixe esta janela aberta (pode minimizar) para o celular conversar com o computador.\n", m.Nome, endereco, a.Raiz)
	if !*quieto {
		abrir(endereco) //nolint:errcheck // idem
	}
	select {
	case <-ctx.Done():
	case err = <-falhas:
	}
	c.Parar()
	fim, cancelar := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancelar()
	pc.Shutdown(fim)  //nolint:errcheck // saindo
	cel.Shutdown(fim) //nolint:errcheck // idem
	return err
}

func entrar(a *acervo.Acervo, log *slog.Logger, nome, texto string) error {
	ts, err := roteiro.Ler(texto)
	if err != nil {
		log.Warn("entrada", "arquivo", nome, "erro", err)
		return err
	}
	for _, t := range ts {
		id, dados := t.Projeto()
		if _, err := a.Guardar(id, "roteiro", 0, dados, t.Markdown()); err != nil {
			log.Error("entrada", "arquivo", nome, "erro", err)
			return err
		}
	}
	log.Info("entrada", "arquivo", nome, "roteiros", len(ts))
	return nil
}

func enviar(pasta string, arquivos []string) error {
	if len(arquivos) == 0 {
		return fmt.Errorf("faltou o arquivo .md")
	}
	for _, f := range arquivos {
		b, err := os.ReadFile(f)
		if err != nil {
			return err
		}
		ts, err := roteiro.Ler(string(b))
		if err != nil {
			return fmt.Errorf("%s: %w", f, err)
		}
		destino := filepath.Join(pasta, "Entrada")
		if err := os.MkdirAll(destino, 0o700); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(destino, filepath.Base(f)), b, 0o600); err != nil {
			return err
		}
		fmt.Printf("%s: %d roteiro(s). Aparecem em alguns segundos, se o painel estiver aberto.\n", filepath.Base(f), len(ts))
	}
	return nil
}

// ligar pede o convite ao painel aberto, para mandar o link a quem está longe do computador.
func ligar(endereco, horas string) error {
	if horas == "" {
		horas = "48"
	}
	r, err := http.NewRequest("POST", endereco+"/api/convite?horas="+url.QueryEscape(horas), nil)
	if err != nil {
		return err
	}
	r.Header.Set("X-Roteiros", "1")
	x, err := (&http.Client{Timeout: 5 * time.Second}).Do(r)
	if err != nil {
		return fmt.Errorf("abra o painel antes: %w", err)
	}
	defer x.Body.Close()
	var c struct {
		Texto, Erro string
		Ate         int64
		PelaPonte   bool
	}
	if err := json.NewDecoder(x.Body).Decode(&c); err != nil {
		return err
	}
	if c.Texto == "" {
		return errors.New(c.Erro)
	}
	onde := "só na rede deste computador"
	if c.PelaPonte {
		onde = "em qualquer internet"
	}
	fmt.Printf("%s\n\nLiga um celular só, %s. Vale até %s.\n", c.Texto, onde, time.UnixMilli(c.Ate).Format("02/01 15:04"))
	return nil
}

// usarPonte guarda o endereço da ponte e mostra a chave que ela precisa conhecer.
// Não conecta: a chave tem de entrar na lista da ponte antes, porque ela barra por
// um tempo a rede de quem insiste sem estar na lista.
func usarPonte(ligacoes, endereco string) error {
	c, err := celular.Nova(ligacoes, slog.New(slog.DiscardHandler), "")
	if err != nil {
		return err
	}
	chave, err := c.ChaveDaPonte()
	if err != nil {
		return err
	}
	pasta := filepath.Dir(ligacoes)
	switch endereco {
	case "":
	case "desligar":
		err = celular.UsarPonte(pasta, "")
	default:
		err = celular.UsarPonte(pasta, endereco)
	}
	if err != nil {
		return err
	}
	atual, err := celular.EnderecoDaPonte(pasta)
	if err != nil {
		return err
	}
	if atual == "" {
		atual = "nenhuma"
	}
	fmt.Printf("Ponte: %s\nChave pública deste computador, para a lista da ponte:\n%s\n", atual, chave)
	if endereco != "" {
		fmt.Println("Feche o painel e abra de novo para valer.")
	}
	return nil
}

func jaAberto(endereco string) bool {
	r, err := http.NewRequest("GET", endereco+"/api/estado", nil)
	if err != nil {
		return false
	}
	r.Header.Set("X-Roteiros", "1")
	x, err := (&http.Client{Timeout: 2 * time.Second}).Do(r)
	if err != nil {
		return false
	}
	defer x.Body.Close()
	var e struct{ Pasta string }
	return json.NewDecoder(x.Body).Decode(&e) == nil && e.Pasta != ""
}

func abrir(alvo string) error {
	switch runtime.GOOS {
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", alvo).Start()
	case "darwin":
		return exec.Command("open", alvo).Start()
	}
	return exec.Command("xdg-open", alvo).Start()
}
