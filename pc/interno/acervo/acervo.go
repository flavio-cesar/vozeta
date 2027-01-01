// Package acervo guarda roteiros, sons e gravações numa pasta comum, que a pessoa
// abre no Explorador e o agente lê sem precisar do painel.
//
//	Roteiros/<título> (<id>)/roteiro.md      o texto, só para ler: quem muda é o painel
//	Roteiros/<título> (<id>)/estado.json     etapa, corte, recados e decisões, só para ler
//	Roteiros/<título> (<id>)/<tomada>.wav    as gravações
//	Sons/                                    músicas e efeitos importados
//	Entrada/                                 um .md posto aqui vira roteiro
//	.sistema/                                estado do programa
package acervo

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

var (
	// ErrMudou diz que o item já está numa revisão mais nova.
	ErrMudou = errors.New("mudou")
	// ErrApagado diz que o item foi excluído de vez neste computador.
	ErrApagado = errors.New("apagado")
	// ErrNaoAchei diz que não existe.
	ErrNaoAchei = errors.New("não achei")
	// ErrRuim diz que o pedido não faz sentido.
	ErrRuim = errors.New("pedido inválido")

	idBom = regexp.MustCompile(`^[A-Za-z0-9_-]{4,64}$`)
)

// Item é um roteiro ou um som, inteiro, como as telas o enxergam.
type Item struct {
	ID      string          `json:"id"`
	Rev     int64           `json:"rev"`
	Tipo    string          `json:"tipo"` // roteiro ou som
	Apagado bool            `json:"apagado,omitempty"`
	Dados   json.RawMessage `json:"dados,omitempty"`
}

// ficha é o pedaço de Dados que interessa aqui.
type ficha struct {
	Title string `json:"title"`
	Name  string `json:"name"`
	Takes []struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	} `json:"takes"`
}

type guardado struct {
	Item
	Pasta string            `json:"pasta,omitempty"`
	Audio map[string]string `json:"audio,omitempty"` // tomada → arquivo, relativo à raiz
	Fora  map[string]string `json:"fora,omitempty"`  // tomada excluída de vez → arquivo em .sistema/apagados
}

// Acervo é a pasta aberta. Só um programa por vez mexe nela.
type Acervo struct {
	Raiz string

	mu    sync.Mutex
	rev   int64
	itens map[string]*guardado
	muda  chan struct{}        // fecha a cada mudança
	falta map[string]bool      // roteiros com o estado.json por escrever
	lidos map[string]time.Time // o que já entrou, mas o Windows não deixou tirar da Entrada
}

// Abrir lê a pasta, criando o que faltar.
func Abrir(raiz string) (*Acervo, error) {
	a := &Acervo{Raiz: raiz, itens: map[string]*guardado{}, muda: make(chan struct{}), falta: map[string]bool{}, lidos: map[string]time.Time{}}
	for _, p := range []string{"Roteiros", "Sons", "Entrada", ".sistema/itens", ".sistema/chegando"} {
		if err := os.MkdirAll(filepath.Join(raiz, filepath.FromSlash(p)), 0o700); err != nil {
			return nil, err
		}
	}
	fs, err := os.ReadDir(a.sistema("itens"))
	if err != nil {
		return nil, err
	}
	for _, f := range fs {
		if !strings.HasSuffix(f.Name(), ".json") {
			continue
		}
		b, err := os.ReadFile(a.sistema("itens", f.Name()))
		if err != nil {
			return nil, err
		}
		var g guardado
		if err := json.Unmarshal(b, &g); err != nil || !idBom.MatchString(g.ID) {
			return nil, fmt.Errorf("o arquivo %s está estragado: restaure de uma cópia", f.Name())
		}
		if g.Audio == nil {
			g.Audio = map[string]string{}
		}
		a.religar(&g)
		a.itens[g.ID] = &g
		a.rev = max(a.rev, g.Rev)
		a.falta[g.ID] = true // quem vem de uma versão sem estado.json ganha o seu
	}
	a.escreverEstados()
	return a, nil
}

func (a *Acervo) sistema(p ...string) string {
	return filepath.Join(append([]string{a.Raiz, ".sistema"}, p...)...)
}

// Mudancas depois da revisão pedida, da mais antiga para a mais nova.
func (a *Acervo) Mudancas(desde int64) (int64, []Item) {
	a.mu.Lock()
	defer a.mu.Unlock()
	saida := []Item{}
	for _, g := range a.itens {
		if g.Rev > desde {
			saida = append(saida, g.Item)
		}
	}
	slices.SortFunc(saida, func(x, y Item) int { return int(x.Rev - y.Rev) })
	return a.rev, saida
}

// Rev atual e um canal que fecha na próxima mudança.
func (a *Acervo) Rev() (int64, <-chan struct{}) {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.rev, a.muda
}

// Um item, com o que há de áudio dele aqui.
func (a *Acervo) Um(id string) (Item, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	g := a.itens[id]
	if g == nil {
		return Item{}, ErrNaoAchei
	}
	return g.Item, nil
}

// Guardar grava o item se quem mandou conhecia a última revisão. Quando não
// conhecia, devolve ErrMudou e o que está valendo: quem pediu junta as duas.
func (a *Acervo) Guardar(id, tipo string, base int64, dados json.RawMessage, texto string) (Item, error) {
	if !idBom.MatchString(id) || (tipo != "roteiro" && tipo != "som") || !json.Valid(dados) {
		return Item{}, ErrRuim
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	g := a.itens[id]
	if g != nil && g.Apagado {
		return g.Item, ErrApagado
	}
	if g != nil && g.Rev != base {
		if g.Tipo == tipo && bytes.Equal(g.Dados, dados) { // a resposta anterior se perdeu no caminho
			return g.Item, nil
		}
		return g.Item, ErrMudou
	}
	novo := guardado{Item: Item{ID: id, Rev: a.rev + 1, Tipo: tipo, Dados: dados}, Audio: map[string]string{}}
	if g != nil {
		if g.Tipo != tipo {
			return Item{}, ErrRuim
		}
		novo.Pasta, novo.Audio = g.Pasta, g.Audio
	}
	if g != nil {
		novo.Fora = g.Fora
	}
	if tipo != "roteiro" {
		return a.valer(&novo)
	}
	if err := a.arrumarPasta(&novo); err != nil {
		return Item{}, err
	}
	excluidas := a.acertarTomadas(&novo, g)
	err := gravar(filepath.Join(a.Raiz, novo.Pasta, "roteiro.md"), []byte(texto))
	var item Item
	if err == nil {
		item, err = a.valer(&novo)
	}
	if err != nil {
		// Não valeu: a pasta volta ao nome que o registro conhece, senão os áudios ficam sem dono.
		if g != nil && g.Pasta != "" && g.Pasta != novo.Pasta {
			os.Rename(filepath.Join(a.Raiz, novo.Pasta), filepath.Join(a.Raiz, g.Pasta)) //nolint:errcheck // Abrir acha pelo final do nome
		}
		return Item{}, err
	}
	for de, para := range excluidas {
		if os.MkdirAll(filepath.Dir(filepath.Join(a.Raiz, para)), 0o700) == nil {
			os.Rename(filepath.Join(a.Raiz, de), filepath.Join(a.Raiz, para)) //nolint:errcheck // se não der, o arquivo fica onde estava
		}
	}
	return item, nil
}

// acertarTomadas compara as tomadas desta versão com as da anterior. A que saiu
// foi excluída de vez: o áudio vai para .sistema/apagados, e a resposta diz o
// que mudar de lugar depois de valer. A que voltou, porque o outro aparelho
// ainda a queria, traz o áudio de lá.
func (a *Acervo) acertarTomadas(g, antes *guardado) map[string]string {
	var era, e ficha
	if antes == nil || json.Unmarshal(antes.Dados, &era) != nil || json.Unmarshal(g.Dados, &e) != nil {
		return nil
	}
	audio, fora, mover, fica := map[string]string{}, map[string]string{}, map[string]string{}, map[string]bool{}
	maps.Copy(audio, g.Audio)
	maps.Copy(fora, g.Fora)
	for _, t := range e.Takes {
		fica[t.ID] = true
		x := fora[t.ID]
		if x == "" || audio[t.ID] != "" {
			continue
		}
		volta := filepath.Join(g.Pasta, filepath.Base(x))
		os.Rename(filepath.Join(a.Raiz, x), filepath.Join(a.Raiz, volta)) //nolint:errcheck // pode nem ter saído da pasta
		if _, err := os.Stat(filepath.Join(a.Raiz, volta)); err == nil {
			audio[t.ID] = volta
			delete(fora, t.ID)
		}
	}
	apagados := filepath.Join(".sistema", "apagados", time.Now().Format("2006-01-02 150405 ")+curto(g.ID))
	for _, t := range era.Takes {
		if x := audio[t.ID]; x != "" && !fica[t.ID] {
			fora[t.ID] = filepath.Join(apagados, filepath.Base(x))
			mover[x] = fora[t.ID]
			delete(audio, t.ID)
		}
	}
	g.Audio, g.Fora = audio, fora
	return mover
}

// religar acha a pasta de um roteiro que mudou de nome sem o registro saber,
// numa queda de energia ou pela mão da pessoa: o final, com o id, não muda.
func (a *Acervo) religar(g *guardado) {
	if g.Tipo != "roteiro" || g.Pasta == "" || g.Apagado {
		return
	}
	if _, err := os.Stat(filepath.Join(a.Raiz, g.Pasta)); err == nil {
		return
	}
	fs, err := os.ReadDir(filepath.Join(a.Raiz, "Roteiros"))
	if err != nil {
		return
	}
	for _, f := range fs {
		if f.IsDir() && strings.HasSuffix(f.Name(), " ("+curto(g.ID)+")") {
			g.Pasta = filepath.Join("Roteiros", f.Name())
			for k, v := range g.Audio {
				g.Audio[k] = filepath.Join(g.Pasta, filepath.Base(v))
			}
			return
		}
	}
}

// arrumarPasta dá à pasta o nome do roteiro. Se o Windows não deixar renomear,
// porque há algo aberto lá dentro, fica o nome antigo.
func (a *Acervo) arrumarPasta(g *guardado) error {
	a.religar(g)
	var f ficha
	json.Unmarshal(g.Dados, &f) //nolint:errcheck // já é JSON válido; sem título, usa o padrão
	quer := filepath.Join("Roteiros", nomeDeArquivo(f.Title, "Sem título")+" ("+curto(g.ID)+")")
	if g.Pasta == quer {
		return os.MkdirAll(filepath.Join(a.Raiz, quer), 0o700)
	}
	if g.Pasta != "" {
		if os.Rename(filepath.Join(a.Raiz, g.Pasta), filepath.Join(a.Raiz, quer)) != nil {
			return os.MkdirAll(filepath.Join(a.Raiz, g.Pasta), 0o700)
		}
		novo := map[string]string{}
		for k, v := range g.Audio {
			novo[k] = filepath.Join(quer, filepath.Base(v))
		}
		g.Audio = novo
	}
	g.Pasta = quer
	return os.MkdirAll(filepath.Join(a.Raiz, quer), 0o700)
}

func (a *Acervo) valer(g *guardado) (Item, error) {
	b, err := json.Marshal(g)
	if err != nil {
		return Item{}, err
	}
	if err := gravar(a.sistema("itens", g.ID+".json"), b); err != nil {
		return Item{}, err
	}
	a.itens[g.ID] = g
	a.rev = max(a.rev, g.Rev)
	a.falta[g.ID] = true
	a.escreverEstados()
	close(a.muda)
	a.muda = make(chan struct{})
	return g.Item, nil
}

// Apagar tira o item de vez deste computador. Os arquivos vão para
// .sistema/apagados, e o registro fica para o item não voltar pelo celular.
func (a *Acervo) Apagar(id string) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	g := a.itens[id]
	if g == nil {
		return ErrNaoAchei
	}
	if g.Apagado {
		return nil
	}
	fora := a.sistema("apagados", time.Now().Format("2006-01-02 150405 ")+curto(id))
	if err := os.MkdirAll(fora, 0o700); err != nil {
		return err
	}
	if err := gravar(filepath.Join(fora, "item.json"), g.Dados); err != nil {
		return err
	}
	if g.Pasta != "" {
		if err := os.Rename(filepath.Join(a.Raiz, g.Pasta), filepath.Join(fora, "arquivos")); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	for _, x := range g.Audio {
		if g.Tipo == "som" {
			os.Rename(filepath.Join(a.Raiz, x), filepath.Join(fora, filepath.Base(x))) //nolint:errcheck // sumiu por fora
		}
	}
	_, err := a.valer(&guardado{Item: Item{ID: id, Rev: a.rev + 1, Tipo: g.Tipo, Apagado: true}, Audio: map[string]string{}})
	return err
}

// Audio diz onde está o arquivo de uma tomada ou de um som.
func (a *Acervo) Audio(id string) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, g := range a.itens {
		if x := g.Audio[id]; x != "" {
			p := filepath.Join(a.Raiz, x)
			if _, err := os.Stat(p); err == nil {
				return p, nil
			}
		}
	}
	return "", ErrNaoAchei
}

// Excluido diz se o áudio foi excluído de vez aqui e continua em .sistema/apagados.
func (a *Acervo) Excluido(id string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, g := range a.itens {
		if x := g.Fora[id]; x != "" {
			_, err := os.Stat(filepath.Join(a.Raiz, x))
			return err == nil
		}
	}
	return false
}

// Chegando diz quantos bytes de um áudio já estão guardados, para continuar daí.
func (a *Acervo) Chegando(id string) int64 {
	if !idBom.MatchString(id) {
		return 0
	}
	s, err := os.Stat(a.sistema("chegando", id))
	if err != nil {
		return 0
	}
	return s.Size()
}

// Receber guarda um pedaço de áudio. Só aceita a continuação exata do que já
// tem. Com o último pedaço, confere o SHA-256 do arquivo inteiro e só então ele
// vai para a pasta do roteiro. Se não bater, joga fora o que chegou e recomeça.
// Sem sha, que é o aplicativo até 0.1.3, vale o tamanho.
func (a *Acervo) Receber(dono, id, extensao string, de, total int64, sha string, r io.Reader) (tem int64, err error) {
	if !idBom.MatchString(id) || !idBom.MatchString(dono) || !regexp.MustCompile(`^\.[a-z0-9]{1,5}$`).MatchString(extensao) || de < 0 || total <= 0 || total > 4<<30 {
		return 0, ErrRuim
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	g := a.itens[dono]
	if g == nil {
		return 0, ErrNaoAchei
	}
	if g.Apagado {
		return 0, ErrApagado
	}
	if x := g.Audio[id]; x != "" {
		if s, err := os.Stat(filepath.Join(a.Raiz, x)); err == nil && s.Size() == total {
			if sha != "" {
				if tenho, err := Resumo(filepath.Join(a.Raiz, x)); err != nil {
					return 0, err
				} else if tenho != sha { // é outro som com o mesmo nome: nunca passa por cima
					return total, ErrMudou
				}
			}
			return total, nil
		}
	}
	parcial := a.sistema("chegando", id)
	f, err := os.OpenFile(parcial, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return 0, err
	}
	fechar := sync.OnceValue(f.Close)
	defer fechar()
	s, err := f.Stat()
	if err != nil {
		return 0, err
	}
	if s.Size() != de {
		if de == 0 && s.Size() > total { // sobra de outra tentativa
			return 0, errors.Join(f.Truncate(0), ErrMudou)
		}
		return s.Size(), ErrMudou
	}
	if _, err := f.Seek(de, io.SeekStart); err != nil {
		return de, err
	}
	n, err := io.Copy(f, io.LimitReader(r, total-de))
	if err != nil {
		return de, errors.Join(err, f.Truncate(de))
	}
	tem = de + n
	if tem < total {
		return tem, nil
	}
	if err := errors.Join(f.Sync(), fechar()); err != nil {
		return de, err
	}
	if sha != "" {
		tenho, err := Resumo(parcial)
		if err != nil {
			return de, err
		}
		if tenho != sha {
			return 0, errors.Join(os.Remove(parcial), ErrMudou)
		}
	}
	var x ficha
	json.Unmarshal(g.Dados, &x) //nolint:errcheck // já é JSON válido
	nome, pasta := nomeDeArquivo(x.Name, "Som"), "Sons"
	if g.Tipo == "roteiro" {
		nome, pasta = "Tomada", g.Pasta
		for _, t := range x.Takes {
			if t.ID == id {
				nome = nomeDeArquivo(t.Name, "Tomada")
			}
		}
	}
	destino := filepath.Join(pasta, nome+" ("+curto(id)+")"+extensao)
	if err := os.Rename(parcial, filepath.Join(a.Raiz, destino)); err != nil {
		return de, err
	}
	novo := *g
	novo.Audio = map[string]string{}
	for k, v := range g.Audio {
		novo.Audio[k] = v
	}
	novo.Audio[id] = destino
	b, err := json.Marshal(novo)
	if err != nil {
		return tem, err
	}
	// O áudio não muda a revisão: quem ouve pergunta pelo arquivo na hora.
	if err := gravar(a.sistema("itens", g.ID+".json"), b); err != nil {
		return tem, err
	}
	a.itens[dono] = &novo
	a.falta[dono] = true
	a.escreverEstados()
	return tem, nil
}

// Resumo é o SHA-256 de um arquivo, em hexadecimal.
func Resumo(arquivo string) (string, error) {
	f, err := os.Open(arquivo)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// Entrada devolve os textos postos na pasta Entrada e os tira de lá.
func (a *Acervo) Entrada(usar func(nome, texto string) error) {
	a.mu.Lock()
	a.escreverEstados() // os que ficaram para trás
	a.mu.Unlock()
	fs, _ := filepath.Glob(filepath.Join(a.Raiz, "Entrada", "*.md"))
	for _, f := range fs {
		s, err := os.Stat(f)
		if err != nil || time.Since(s.ModTime()) < 2*time.Second || s.Size() > 2<<20 { // ainda sendo escrito
			continue
		}
		pasta := "Já entrou"
		if !a.lidos[f].Equal(s.ModTime()) { // aberto em outro programa, ele não sai da Entrada: não entra duas vezes
			b, err := os.ReadFile(f)
			if err != nil {
				continue
			}
			if usar(filepath.Base(f), string(b)) != nil {
				pasta = "Não entendi"
			} else {
				a.lidos[f] = s.ModTime()
			}
		}
		if os.MkdirAll(filepath.Join(a.Raiz, "Entrada", pasta), 0o700) == nil &&
			os.Rename(f, filepath.Join(a.Raiz, "Entrada", pasta, time.Now().Format("2006-01-02 150405 ")+filepath.Base(f))) == nil {
			delete(a.lidos, f)
		}
	}
}

// NovoID no formato que as telas usam.
func NovoID() string {
	b := make([]byte, 16)
	rand.Read(b)
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	h := hex.EncodeToString(b)
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}

func curto(id string) string { return strings.ToLower(id[:min(len(id), 8)]) }

var proibidos = regexp.MustCompile(`[<>:"/\\|?*\x00-\x1f]+`)
var reservados = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com\d|lpt\d)$`)

func nomeDeArquivo(s, padrao string) string {
	s = strings.Join(strings.Fields(proibidos.ReplaceAllString(s, " ")), " ")
	if r := []rune(s); len(r) > 60 {
		s = string(r[:60])
	}
	s = strings.Trim(s, " .")
	if s == "" || reservados.MatchString(s) {
		return padrao
	}
	return s
}

// gravar troca o arquivo inteiro de uma vez: uma queda no meio deixa o antigo.
func gravar(destino string, b []byte) error {
	f, err := os.CreateTemp(filepath.Dir(destino), ".novo-*")
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	err = errors.Join(err, f.Sync(), f.Close())
	if err == nil {
		err = os.Rename(f.Name(), destino)
	}
	if err != nil {
		os.Remove(f.Name()) //nolint:errcheck // sobra sem uso
	}
	return err
}
