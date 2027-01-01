package acervo

import (
	"bytes"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"time"
)

// Estado é o estado.json que fica ao lado do roteiro, para um agente acompanhar
// sem abrir .sistema. É cópia: mudar o arquivo não muda o painel.
//
// Campo novo pode aparecer sem aviso. Se algum mudar de sentido ou sumir, o
// número em Formato sobe.
type Estado struct {
	Formato   int        `json:"formato"`
	ID        string     `json:"id"`
	Titulo    string     `json:"titulo"`
	Etapa     string     `json:"etapa"`               // Escrever, Gravar, Revisar ou Aprovado
	Lugar     string     `json:"lugar"`               // painel, arquivo ou lixeira
	Data      string     `json:"data,omitempty"`      // AAAA-MM-DD, se a pessoa marcou
	Escolhida string     `json:"escolhida,omitempty"` // id da gravação da última decisão
	Gravacoes []Gravacao `json:"gravacoes"`           // da mais nova para a mais antiga
	// Descartadas é o que a pessoa pôs na Lixeira. Não use sem ela pedir.
	Descartadas []Gravacao `json:"descartadas"`
}

// Gravacao é uma tomada.
type Gravacao struct {
	ID       string    `json:"id"`
	Nome     string    `json:"nome"`
	Arquivo  string    `json:"arquivo"` // na mesma pasta; vazio enquanto o áudio não chega do celular
	Gravada  string    `json:"gravada"`
	Duracao  float64   `json:"duracao"` // do arquivo inteiro, em segundos
	Corte    Corte     `json:"corte"`   // o que a pessoa quer usar: o arquivo não vem cortado
	Estrelas int       `json:"estrelas"`
	Favorita bool      `json:"favorita"`
	Recados  []Recado  `json:"recados"`
	Decisoes []Decisao `json:"decisoes"` // da mais nova para a mais antiga
}

// Corte em segundos, contados do começo do arquivo.
type Corte struct {
	Inicio float64 `json:"inicio"`
	Fim    float64 `json:"fim"`
}

// Recado preso a um ponto da gravação, ou geral, quando Em é nulo.
type Recado struct {
	Em    *float64 `json:"em"`
	De    string   `json:"de"`
	Texto string   `json:"texto"`
}

// Decisao da pessoa depois de ouvir.
type Decisao struct {
	Decisao  string `json:"decisao"` // Aprovado, Mudança solicitada ou Recusado
	Quando   string `json:"quando"`
	Estrelas int    `json:"estrelas"`
	Opiniao  string `json:"opiniao"`
	Corte    Corte  `json:"corte"` // como estava na hora
}

// tela é o roteiro como as telas guardam.
type tela struct {
	Title        string `json:"title"`
	Status       string `json:"status"`
	Date         string `json:"date"`
	Folder       string `json:"folder"`
	DecisionTake string `json:"decisionTake"`
	Takes        []struct {
		ID       string  `json:"id"`
		Name     string  `json:"name"`
		Date     float64 `json:"date"`
		Duration float64 `json:"duration"`
		Start    float64 `json:"start"`
		End      float64 `json:"end"`
		Stars    int     `json:"stars"`
		Fav      bool    `json:"fav"`
		Deleted  bool    `json:"deleted"`
		Comments []struct {
			At   *float64 `json:"at"`
			By   string   `json:"by"`
			Body string   `json:"body"`
		} `json:"comments"`
		Decisions []struct {
			Date    float64 `json:"date"`
			Status  string  `json:"status"`
			Stars   int     `json:"stars"`
			Opinion string  `json:"opinion"`
			Start   float64 `json:"start"`
			End     float64 `json:"end"`
		} `json:"decisions"`
	} `json:"takes"`
}

func (g *guardado) estado() (Estado, error) {
	var t tela
	if err := json.Unmarshal(g.Dados, &t); err != nil {
		return Estado{}, err
	}
	e := Estado{Formato: 1, ID: g.ID, Titulo: t.Title, Etapa: t.Status, Lugar: "painel", Data: t.Date, Escolhida: t.DecisionTake, Gravacoes: []Gravacao{}, Descartadas: []Gravacao{}}
	switch t.Folder {
	case "":
	case "trash":
		e.Lugar = "lixeira"
	default:
		e.Lugar = "arquivo"
	}
	for _, x := range t.Takes {
		v := Gravacao{ID: x.ID, Nome: x.Name, Gravada: hora(x.Date), Duracao: mil(x.Duration), Corte: Corte{mil(x.Start), mil(x.End)}, Estrelas: x.Stars, Favorita: x.Fav, Recados: []Recado{}, Decisoes: []Decisao{}}
		if a := g.Audio[x.ID]; a != "" {
			v.Arquivo = filepath.Base(a)
		}
		for _, c := range x.Comments {
			if c.At != nil {
				em := mil(*c.At)
				c.At = &em
			}
			v.Recados = append(v.Recados, Recado{Em: c.At, De: c.By, Texto: c.Body})
		}
		for _, d := range x.Decisions {
			v.Decisoes = append(v.Decisoes, Decisao{Decisao: d.Status, Quando: hora(d.Date), Estrelas: d.Stars, Opiniao: d.Opinion, Corte: Corte{mil(d.Start), mil(d.End)}})
		}
		if x.Deleted {
			e.Descartadas = append(e.Descartadas, v)
		} else {
			e.Gravacoes = append(e.Gravacoes, v)
		}
	}
	return e, nil
}

// escreverEstados põe em dia o estado.json de quem mudou. Se um agente estiver
// com o arquivo aberto e o Windows não deixar trocar, fica para a próxima volta:
// a gravação da pessoa nunca espera por esta cópia.
func (a *Acervo) escreverEstados() {
	for id := range a.falta {
		g := a.itens[id]
		if g == nil || g.Apagado || g.Tipo != "roteiro" || g.Pasta == "" {
			delete(a.falta, id)
			continue
		}
		e, err := g.estado()
		if err != nil { // dados que esta versão não entende: sem cópia é melhor que cópia velha
			os.Remove(filepath.Join(a.Raiz, g.Pasta, "estado.json")) //nolint:errcheck // pode nem existir
			delete(a.falta, id)
			continue
		}
		var b bytes.Buffer
		j := json.NewEncoder(&b)
		j.SetEscapeHTML(false)
		j.SetIndent("", "  ")
		if j.Encode(e) != nil {
			delete(a.falta, id)
			continue
		}
		destino := filepath.Join(a.Raiz, g.Pasta, "estado.json")
		if velho, err := os.ReadFile(destino); err == nil && bytes.Equal(velho, b.Bytes()) {
			delete(a.falta, id)
			continue
		}
		if gravar(destino, b.Bytes()) == nil {
			delete(a.falta, id)
		}
	}
}

func hora(ms float64) string {
	if ms <= 0 {
		return ""
	}
	return time.UnixMilli(int64(ms)).Format(time.RFC3339)
}

// mil arredonda para milésimos: o arquivo é para gente e agente lerem.
func mil(s float64) float64 { return math.Round(s*1000) / 1000 }
