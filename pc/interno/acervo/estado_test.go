package acervo

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const tomada = `{"id":"tomada-1","name":"Tomada 01","date":1798800000000,"duration":12.34567,"start":0.5,"end":11,"stars":4,"fav":true,
 "comments":[{"id":"c1","at":3.00049,"by":"Você","body":"Mais <devagar> aqui"},{"id":"c2","at":null,"by":"Você","body":"Ficou boa"}],
 "decisions":[{"id":"d1","date":1798800060000,"status":"Aprovado","stars":4,"opinion":"É esta","start":0.5,"end":11,"clips":[]}]}`

func lerEstado(t *testing.T, a *Acervo, pasta string) Estado {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(a.Raiz, "Roteiros", pasta, "estado.json"))
	if err != nil {
		t.Fatal(err)
	}
	var e Estado
	if err := json.Unmarshal(b, &e); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), `\u003c`) {
		t.Error("o texto da pessoa saiu cheio de código")
	}
	return e
}

func TestEstadoAoLadoDoRoteiro(t *testing.T) {
	a, err := Abrir(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	dados := json.RawMessage(`{"title":"Um","status":"Aprovado","date":"2027-01-08","folder":"","decisionTake":"tomada-1","takes":[` + tomada + `,{"id":"tomada-0","name":"Fora","deleted":true}]}`)
	i, err := a.Guardar("roteiro-1", "roteiro", 0, dados, "x")
	if err != nil {
		t.Fatal(err)
	}
	e := lerEstado(t, a, "Um (roteiro-)")
	if e.Formato != 1 || e.Etapa != "Aprovado" || e.Lugar != "painel" || e.Escolhida != "tomada-1" || len(e.Gravacoes) != 1 || len(e.Descartadas) != 1 || e.Descartadas[0].Nome != "Fora" {
		t.Fatalf("%+v", e)
	}
	g := e.Gravacoes[0]
	if g.Arquivo != "" || g.Duracao != 12.346 || g.Corte != (Corte{0.5, 11}) || *g.Recados[0].Em != 3 || g.Recados[1].Em != nil || g.Recados[0].Texto != "Mais <devagar> aqui" || g.Decisoes[0].Opiniao != "É esta" {
		t.Fatalf("%+v", g)
	}

	// O áudio chega depois do texto, e o arquivo passa a ter nome.
	if _, err := a.Receber("roteiro-1", "tomada-1", ".wav", 0, 3, "", strings.NewReader("som")); err != nil {
		t.Fatal(err)
	}
	arquivo := lerEstado(t, a, "Um (roteiro-)").Gravacoes[0].Arquivo
	if _, err := os.Stat(filepath.Join(a.Raiz, "Roteiros", "Um (roteiro-)", arquivo)); arquivo == "" || err != nil {
		t.Fatal("arquivo", arquivo, err)
	}

	// Excluída de vez, a gravação sai da pasta do roteiro, mas ainda dá para achar.
	if i, err = a.Guardar("roteiro-1", "roteiro", i.Rev, json.RawMessage(`{"title":"Um","status":"Gravar","takes":[]}`), "x"); err != nil {
		t.Fatal(err)
	}
	if g, _ := filepath.Glob(filepath.Join(a.Raiz, "Roteiros", "*", "*.wav")); len(g) != 0 {
		t.Fatal("a excluída continua na pasta", g)
	}
	if g, _ := filepath.Glob(filepath.Join(a.Raiz, ".sistema", "apagados", "*", arquivo)); len(g) != 1 {
		t.Fatal("a excluída sumiu de vez")
	}

	// Mudou de nome e foi para a lixeira: o estado vai junto com a pasta.
	if _, err := a.Guardar("roteiro-1", "roteiro", i.Rev, json.RawMessage(`{"title":"Dois","status":"Gravar","folder":"trash","takes":[]}`), "x"); err != nil {
		t.Fatal(err)
	}
	if e := lerEstado(t, a, "Dois (roteiro-)"); e.Titulo != "Dois" || e.Lugar != "lixeira" {
		t.Fatalf("%+v", e)
	}
}

func TestEstadoNuncaSeguraAGravacao(t *testing.T) {
	a, err := Abrir(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	// Uma pasta no lugar do arquivo impede a troca, como um programa com ele aberto.
	trava := filepath.Join(a.Raiz, "Roteiros", "Um (roteiro-)", "estado.json")
	if err := os.MkdirAll(filepath.Join(trava, "x"), 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := a.Guardar("roteiro-1", "roteiro", 0, json.RawMessage(`{"title":"Um","status":"Gravar","takes":[]}`), "x"); err != nil {
		t.Fatal("a cópia segurou o roteiro:", err)
	}
	if err := os.RemoveAll(trava); err != nil {
		t.Fatal(err)
	}
	a.Entrada(func(string, string) error { return nil })
	if e := lerEstado(t, a, "Um (roteiro-)"); e.Etapa != "Gravar" {
		t.Fatalf("%+v", e)
	}
}

func TestEstadoDeQuemVemDeVersaoAntiga(t *testing.T) {
	d := t.TempDir()
	a, err := Abrir(d)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.Guardar("roteiro-1", "roteiro", 0, json.RawMessage(`{"title":"Um","status":"Revisar","takes":[]}`), "x"); err != nil {
		t.Fatal(err)
	}
	f := filepath.Join(d, "Roteiros", "Um (roteiro-)", "estado.json")
	if err := os.Remove(f); err != nil {
		t.Fatal(err)
	}
	if a, err = Abrir(d); err != nil {
		t.Fatal(err)
	}
	if e := lerEstado(t, a, "Um (roteiro-)"); e.Etapa != "Revisar" {
		t.Fatalf("%+v", e)
	}
}
