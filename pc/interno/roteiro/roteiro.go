// Package roteiro lê o Markdown dos roteiros. Tem de dar o mesmo resultado que
// `parse`, em src/script.js: o teste compara os dois.
package roteiro

import (
	"encoding/json"
	"errors"
	"math/rand/v2"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/flavio-cesar/vozeta/pc/interno/acervo"
)

var direcoes = []string{"Sobre", "Voz", "Não esquece", "Sua opinião"}

// Bloco é um tópico.
type Bloco struct {
	ID     string            `json:"id"`
	Title  string            `json:"title"`
	Speech string            `json:"speech"`
	Dir    map[string]string `json:"dir"`
}

// Texto é o que o Markdown carrega.
type Texto struct {
	Title  string  `json:"title"`
	Notes  string  `json:"notes"`
	Blocks []Bloco `json:"blocks"`
}

var (
	fora     = regexp.MustCompile(`(?m)^# Fora`)
	video    = regexp.MustCompile(`(?m)^## \d+ · `)
	titulo   = regexp.MustCompile(`(?m)^# .+`)
	numero   = regexp.MustCompile(`^\d+ · `)
	corte    = regexp.MustCompile(`(?m)^(?:---|# .*)$`)
	topico   = regexp.MustCompile(`(?m)^###(?: |$)`)
	direcao  = regexp.MustCompile(`^- \*\*(.+?):\*\*\s*(.*)$`)
	citacao  = regexp.MustCompile(`^>\s*(?:\[!\w+\]\s*)?`)
	escapado = regexp.MustCompile(`^\\([>#\\-])`)
)

// Ler separa a folha em roteiros.
func Ler(s string) ([]Texto, error) {
	s = strings.TrimPrefix(strings.ReplaceAll(s, "\r", ""), "\ufeff")
	if i := fora.FindStringIndex(s); i != nil {
		s = s[:i[0]]
	}
	var partes []string
	is := video.FindAllStringIndex(s, -1)
	for n, i := range is {
		fim := len(s)
		if n+1 < len(is) {
			fim = is[n+1][0]
		}
		partes = append(partes, s[i[0]+3:fim])
	}
	if i := titulo.FindStringIndex(s); len(partes) == 0 && i != nil {
		partes = []string{s[i[0]+2:]}
	}
	var saida []Texto
	for _, p := range partes {
		cabeca, resto, _ := strings.Cut(p, "\n")
		t := Texto{Title: strings.TrimSpace(numero.ReplaceAllString(cabeca, "")), Blocks: []Bloco{}}
		if i := corte.FindStringIndex(resto); i != nil {
			resto = resto[:i[0]]
		}
		pedacos := topico.Split(resto, -1)
		var notas []string
		ler := func(nome, corpo string) Bloco {
			b := Bloco{ID: acervo.NovoID(), Title: nome, Dir: map[string]string{}}
			for _, d := range direcoes {
				b.Dir[d] = ""
			}
			var linhas []string
			for l := range strings.SplitSeq(corpo, "\n") {
				if m := direcao.FindStringSubmatch(strings.TrimSpace(l)); m != nil && slices.Contains(direcoes, m[1]) {
					b.Dir[m[1]] = m[2]
				} else if strings.HasPrefix(l, ">") {
					notas = append(notas, citacao.ReplaceAllString(l, ""))
				} else {
					linhas = append(linhas, escapado.ReplaceAllString(l, "$1"))
				}
			}
			b.Speech = strings.TrimSpace(strings.Join(linhas, "\n"))
			return b
		}
		inicio := ler(t.Title, pedacos[0])
		tem := inicio.Speech != "" || len(pedacos) == 1
		for _, v := range inicio.Dir {
			tem = tem || v != ""
		}
		if tem {
			t.Blocks = append(t.Blocks, inicio)
		}
		for _, x := range pedacos[1:] {
			nome, corpo, _ := strings.Cut(x, "\n")
			t.Blocks = append(t.Blocks, ler(strings.TrimSpace(nome), corpo))
		}
		t.Notes = strings.Join(notas, "\n")
		if t.Title != "" {
			saida = append(saida, t)
		}
	}
	if len(saida) == 0 {
		return nil, errors.New("nenhum roteiro no arquivo: use ## 1 · Título, ou # Título")
	}
	return saida, nil
}

// Markdown de um roteiro só, como `markdown` em src/script.js.
func (t Texto) Markdown() string {
	partes := []string{"## 1 · " + t.Title}
	if t.Notes != "" {
		partes = append(partes, "> [!note] "+strings.ReplaceAll(t.Notes, "\n", "\n> [!note] "))
	}
	for _, b := range t.Blocks {
		l := []string{"### " + b.Title}
		for _, d := range direcoes {
			if b.Dir[d] != "" {
				l = append(l, "- **"+d+":** "+b.Dir[d])
			}
		}
		partes = append(partes, strings.TrimSpace(strings.Join(append(l, "", b.Speech), "\n")))
	}
	return strings.Join(partes, "\n\n") + "\n"
}

type versao struct {
	ID string `json:"id"`
	By string `json:"by"`
	At int64  `json:"at"`
	Texto
}

// Projeto monta o roteiro novo do jeito que as telas guardam.
func (t Texto) Projeto() (id string, dados json.RawMessage) {
	id = acervo.NovoID()
	dados, _ = json.Marshal(struct {
		ID string `json:"id"`
		Texto
		Status   string   `json:"status"`
		Date     string   `json:"date"`
		Versions []versao `json:"versions"`
		Takes    []string `json:"takes"`
		Cover    int      `json:"cover"`
		Folder   string   `json:"folder"`
	}{ID: id, Texto: t, Status: "Gravar", Versions: []versao{{acervo.NovoID(), "Agente", time.Now().UnixMilli(), t}}, Takes: []string{}, Cover: 1 + rand.IntN(6)})
	return id, dados
}
