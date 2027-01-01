// Mostra em JSON o que o leitor entendeu, para tests/juntar.mjs conferir.
package main

import (
	"encoding/json"
	"log"
	"os"

	"github.com/flavio-cesar/vozeta/pc/interno/roteiro"
)

func main() {
	b, err := os.ReadFile(os.Args[1])
	if err != nil {
		log.Fatal(err)
	}
	t, err := roteiro.Ler(string(b))
	if err != nil {
		log.Fatal(err)
	}
	json.NewEncoder(os.Stdout).Encode(t)
}
