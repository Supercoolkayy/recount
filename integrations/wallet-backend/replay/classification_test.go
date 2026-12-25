// This optional Go overlay calls the original wallet-backend spec extractor
// and SEP-41 validator. It compiles the modules but never instantiates them.
package sep41

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"sort"
	"testing"
	"time"

	"github.com/stellar/wallet-backend/internal/indexer/types"
	"github.com/stellar/wallet-backend/internal/services"
	"github.com/stellar/wallet-backend/internal/services/wasmspec"
)

type recountModule struct {
	Hash      string   `json:"sha256"`
	Bytes     int      `json:"bytes"`
	Entries   int      `json:"specEntries"`
	Functions int      `json:"functionCount"`
	Match     bool     `json:"matchedSEP41"`
	Rejected  []string `json:"absentOrIncompatibleFunctions"`
	Topics    []string `json:"declaredFirstTopics"`
}

func TestRecountMatchWasm(t *testing.T) {
	root := os.Getenv("RECOUNT_WASM_DIR")
	if root == "" {
		t.Fatal("module input directory missing")
	}
	validator := NewValidator()
	defer validator.Close()
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	extractor := services.NewWasmSpecExtractor()
	defer extractor.Close(context.Background())
	out := map[string]recountModule{}
	groups := map[string][]wasmspec.FunctionSpec{}
	for _, spec := range requiredFunctions {
		groups[spec.Name] = append(groups[spec.Name], spec)
	}
	for _, name := range []string{"before", "after", "testnetLegacy", "testnetCurrent"} {
		raw, err := os.ReadFile(root + "/" + name + ".wasm")
		if err != nil {
			t.Fatal(err)
		}
		hash := sha256.Sum256(raw)
		h := hex.EncodeToString(hash[:])
		specs, err := extractor.ExtractSpec(ctx, raw)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		candidate := services.WasmCandidate{Hash: types.HashBytea(h), Bytecode: raw, SpecEntries: specs}
		_, matched := validator.Match([]services.WasmCandidate{candidate})[candidate.Hash]
		result := recountModule{Hash: h, Bytes: len(raw), Entries: len(specs), Match: matched,
			Topics: []string{}, Rejected: []string{}}
		for _, entry := range specs {
			if entry.FunctionV0 != nil {
				result.Functions++
			}
			if event := entry.EventV0; event != nil && len(event.PrefixTopics) > 0 {
				result.Topics = append(result.Topics, string(event.PrefixTopics[0]))
			}
		}
		// Use upstream's own allowed alternatives per function for diagnostics.
		for n, variants := range groups {
			if !wasmspec.Match(specs, variants) {
				result.Rejected = append(result.Rejected, n)
			}
		}
		sort.Strings(result.Rejected)
		sort.Strings(result.Topics)
		if result.Match != (len(result.Rejected) == 0) {
			t.Fatal("diagnostics disagree with Validator.Match")
		}
		out[name] = result
	}
	encoded, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(root+"/verdict.json", encoded, 0600); err != nil {
		t.Fatal(err)
	}
}
