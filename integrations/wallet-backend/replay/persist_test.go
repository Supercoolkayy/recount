// This second test overlay is enabled only by fresh_pg.py. It accepts only
// new, marked, isolated databases on a private PostgreSQL instance.
package sep41

import (
	"context"
	"encoding/json"
	"os"
	"regexp"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/stellar/wallet-backend/internal/data"
	sep41data "github.com/stellar/wallet-backend/internal/data/sep41"
	"github.com/stellar/wallet-backend/internal/indexer/types"
	"github.com/stellar/wallet-backend/internal/metrics"
)

type storedRun struct {
	Feed recordedCase
	Seed *struct {
		Account, Amount string
		Ledger          uint32
	}
}

func TestRecountFreshPostgres(t *testing.T) {
	raw, err := os.ReadFile(os.Getenv("RECOUNT_REPLAY_INPUT"))
	if err != nil {
		t.Fatal(err)
	}
	var runs []storedRun
	if err = json.Unmarshal(raw, &runs); err != nil || len(runs) != 4 {
		t.Fatal("expected four isolated databases")
	}
	nonce := os.Getenv("RECOUNT_NONCE")
	cfg, err := pgx.ParseConfig("")
	if err != nil || !regexp.MustCompile("^[a-f0-9]{24}$").MatchString(nonce) || cfg.Host != "127.0.0.1" || cfg.User != "recount_"+nonce || cfg.Password == "" || cfg.Database != "postgres" || len(cfg.Fallbacks) != 0 {
		t.Fatal("fresh private cluster required")
	}
	for i, r := range runs {
		db := cfg.Copy()
		db.Database = db.User + "_" + string(rune('a'+i))
		persistRecorded(t, db, r)
	}
}

func persistRecorded(t *testing.T, cfg *pgx.ConnConfig, r storedRun) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	conn, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		t.Fatal("cannot access private test cluster")
	}
	defer conn.Close(ctx)
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	var fresh bool
	err = tx.QueryRow(ctx, `SELECT current_database()::text=$1 AND current_user::text=$2 AND inet_server_addr()=inet '127.0.0.1'
        AND EXISTS(SELECT 1 FROM ingest_store WHERE key='recount_private_test' AND value=$1)
        AND NOT EXISTS(SELECT 1 FROM sep41_balances)
        AND NOT EXISTS(SELECT 1 FROM sep41_allowances)`, cfg.Database, cfg.User).Scan(&fresh)
	if err != nil || !fresh {
		t.Fatal("unmarked or nonempty private database")
	}
	p := foldRecorded(t, r.Feed)
	dbMetrics := metrics.NewMetrics(prometheus.NewRegistry()).DB
	p.balances = &sep41data.BalanceModel{Metrics: dbMetrics}
	p.allowances = &sep41data.AllowanceModel{Metrics: dbMetrics}
	// Only the fourth control loads the first observed pre-transfer balance.
	if r.Seed != nil {
		opening := sep41data.Balance{AccountID: types.AddressBytea(r.Seed.Account),
			ContractID: data.DeterministicContractID(r.Feed.Token), Balance: r.Seed.Amount, LedgerNumber: r.Seed.Ledger}
		if err := p.balances.BatchApplyDeltas(ctx, tx, []sep41data.Balance{opening}); err != nil {
			t.Fatal(err)
		}
	}
	if err := p.PersistCurrentState(ctx, tx); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
}
