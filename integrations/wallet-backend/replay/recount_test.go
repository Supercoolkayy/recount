// Go overlays this test into the pinned upstream sep41 package. No processor code
// is copied, modified or reimplemented. Only the processor's input and staged
// output cross the test boundary. No database or live wallet is involved.
package sep41

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"os"
	"testing"

	"github.com/stellar/go-stellar-sdk/network"
	"github.com/stellar/go-stellar-sdk/strkey"
	"github.com/stellar/go-stellar-sdk/xdr"
	"github.com/stellar/wallet-backend/internal/data"
	"github.com/stellar/wallet-backend/internal/indexer"
	"github.com/stellar/wallet-backend/internal/indexer/types"
	"github.com/stellar/wallet-backend/internal/services"
)

type recordedCase struct {
	Name    string
	Network string
	Token   string
	Blocks  []struct {
		Sequence uint32
		Time     int64
		Receipts []struct {
			Index  uint32
			Tx     string
			Events []string
		}
	}
}

func TestRecountRecordedEvents(t *testing.T) {
	raw, err := os.ReadFile(os.Getenv("RECOUNT_REPLAY_INPUT"))
	if err != nil {
		t.Fatal(err)
	}
	var cases []recordedCase
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) != 3 {
		t.Fatal("expected three recorded cases")
	}
	result := map[string]map[string]string{}
	for _, c := range cases {
		p := foldRecorded(t, c)
		totals := map[string]string{}
		for k, v := range p.stagedBalanceDelta {
			if k.ContractID != c.Token {
				t.Fatal("unexpected staged contract")
			}
			totals[string(k.Account)] = v.String()
		}
		if len(totals) != 2 {
			t.Fatalf("%s: expected two touched holders, saw %d", c.Name, len(totals))
		}
		result[c.Name] = totals
	}
	dataJSON, err := json.Marshal(result)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(os.Getenv("RECOUNT_REPLAY_OUTPUT"), dataJSON, 0600); err != nil {
		t.Fatal(err)
	}
}

func foldRecorded(t *testing.T, c recordedCase) *processor {
	pass := network.TestNetworkPassphrase
	if c.Network == "stellar:pubnet" {
		pass = network.PublicNetworkPassphrase
	} else if c.Network != "stellar:testnet" {
		t.Fatalf("unrecognized network %q", c.Network)
	}
	id, err := strkey.Decode(strkey.VersionByteContract, c.Token)
	if err != nil {
		t.Fatal(err)
	}
	// Explicit inclusion tests behavior after classification. It does not
	// establish that the SEP-41 validator accepts either test contract.
	tracked := []data.ProtocolContracts{{ContractID: types.HashBytea(hex.EncodeToString(id))}}
	p := newProcessor(services.ProtocolDeps{NetworkPassphrase: pass})
	for _, b := range c.Blocks {
		events := map[indexer.ContractEventKey][]xdr.ContractEvent{}
		for _, r := range b.Receipts {
			// Recount stores the zero-based tx_processing array offset.
			// Upstream's ledger reader uses one-based transaction indexes.
			key := indexer.ContractEventKey{TxIdx: r.Index + 1, OpIdx: 0}
			if _, exists := events[key]; exists {
				t.Fatalf("duplicate transaction index %d", r.Index)
			}
			for _, encoded := range r.Events {
				var event xdr.ContractEvent
				if err := xdr.SafeUnmarshalBase64(encoded, &event); err != nil {
					t.Fatalf("%s: %v", r.Tx, err)
				}
				contract, err := ContractIDString(event)
				if err != nil || contract != c.Token {
					t.Fatalf("%s: unexpected event contract", r.Tx)
				}
				events[key] = append(events[key], event)
			}
		}
		if err := p.ProcessLedger(context.Background(), services.ProtocolProcessorInput{
			LedgerSequence: b.Sequence, LedgerCloseTime: b.Time,
			ContractEvents: events, ProtocolContracts: tracked, StagingMode: services.StagingModeCurrentState,
		}); err != nil {
			t.Fatal(err)
		}
	}
	return p
}
