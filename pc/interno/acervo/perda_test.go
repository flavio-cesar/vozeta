package acervo

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"strings"
)

func comAudio(t *testing.T) (*Acervo, Item, string) {
	t.Helper()
	a, err := Abrir(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	com := `{"title":"Um","status":"Revisar","takes":[{"id":"tomada-1","name":"Tomada 01"}]}`
	i, err := a.Guardar("roteiro-1", "roteiro", 0, json.RawMessage(com), "x")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.Receber("roteiro-1", "tomada-1", ".wav", 0, 3, "", strings.NewReader("som")); err != nil {
		t.Fatal(err)
	}
	return a, i, com
}

// O computador exclui de vez enquanto o celular restaura: a tomada volta, e com o áudio.
func TestTomadaQueVoltaTrazOAudio(t *testing.T) {
	a, i, com := comAudio(t)
	i, err := a.Guardar("roteiro-1", "roteiro", i.Rev, json.RawMessage(`{"title":"Um","status":"Gravar","takes":[]}`), "x")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.Audio("tomada-1"); err == nil {
		t.Fatal("a excluída ainda toca")
	}
	if a, err = Abrir(a.Raiz); err != nil { // mesmo depois de reabrir
		t.Fatal(err)
	}
	if _, err := a.Guardar("roteiro-1", "roteiro", i.Rev, json.RawMessage(strings.Replace(com, "Um", "Outro", 1)), "x"); err != nil {
		t.Fatal(err)
	}
	p, err := a.Audio("tomada-1")
	if err != nil {
		t.Fatal("voltou sem áudio:", err)
	}
	if b, _ := os.ReadFile(p); string(b) != "som" || !strings.Contains(p, "Outro (roteiro-)") {
		t.Fatal(p, string(b))
	}
}

// Disco cheio logo depois de renomear a pasta: os áudios continuam com dono.
func TestFalhaAoGuardarNaoDesligaOsAudios(t *testing.T) {
	a, i, com := comAudio(t)
	novo := json.RawMessage(strings.Replace(com, "Um", "Dois", 1))
	// roteiro.md como pasta faz a escrita falhar, como um disco cheio
	md := filepath.Join(a.Raiz, "Roteiros", "Um (roteiro-)", "roteiro.md")
	os.Remove(md)
	if err := os.MkdirAll(filepath.Join(md, "x"), 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := a.Guardar("roteiro-1", "roteiro", i.Rev, novo, "x"); err == nil {
		t.Fatal("era para falhar")
	}
	if _, err := a.Audio("tomada-1"); err != nil {
		t.Fatal("perdeu o áudio:", err)
	}
	os.RemoveAll(md)
	if _, err := a.Guardar("roteiro-1", "roteiro", i.Rev, novo, "x"); err != nil {
		t.Fatal(err)
	}
	if _, err := a.Audio("tomada-1"); err != nil {
		t.Fatal(err)
	}
	// Queda de energia no meio: a pasta mudou de nome e o registro não soube.
	if err := os.Rename(filepath.Join(a.Raiz, "Roteiros", "Dois (roteiro-)"), filepath.Join(a.Raiz, "Roteiros", "Três (roteiro-)")); err != nil {
		t.Fatal(err)
	}
	b, err := Abrir(a.Raiz)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := b.Audio("tomada-1"); err != nil {
		t.Fatal("não achou a pasta com outro nome:", err)
	}
}

// Arquivo preso na Entrada não vira um roteiro novo a cada volta.
func TestEntradaPresaEntraUmaVez(t *testing.T) {
	a, _, _ := comAudio(t)
	f := filepath.Join(a.Raiz, "Entrada", "novo.md")
	if err := os.WriteFile(f, []byte("# Oi"), 0o600); err != nil {
		t.Fatal(err)
	}
	antes := time.Now().Add(-time.Minute)
	os.Chtimes(f, antes, antes)
	// um arquivo no lugar da pasta de destino impede a mudança, como um programa com ele aberto
	trava := filepath.Join(a.Raiz, "Entrada", "Já entrou")
	if err := os.WriteFile(trava, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	n := 0
	for range 5 {
		a.Entrada(func(string, string) error { n++; return nil })
	}
	os.Remove(trava)
	a.Entrada(func(string, string) error { n++; return nil })
	if _, err := os.Stat(f); n != 1 || err == nil {
		t.Fatal("entrou", n, "vezes; ainda na Entrada:", err == nil)
	}
}
