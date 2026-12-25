"""Run the optional persistence experiment in an automatically created local cluster."""
import argparse
from contextlib import contextmanager
from pathlib import Path
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import uuid

import psycopg
from psycopg import sql
from replay import HERE, ROOT, COMMIT, PACKAGE, check, checkout, load_cases, read

ADAPTER = HERE.parent
sys.path.insert(0, str(ADAPTER))
from export import CURSOR, strkey

MIGRATIONS = (
    "2024-05-22.0-ingest.sql",
    "2025-06-10.0-create_function_refresh_updated_at_column.sql",
    "2025-06-13.0-contract_tokens.sql",
    "2026-03-09.0-protocols.sql",
    "2026-03-09.1-protocol_wasms_and_contracts.sql",
    "2026-04-17.0-sep41_balances.sql",
    "2026-04-17.1-sep41_allowances.sql",
)


@contextmanager
def private_cluster(folder, pg_bin):
    # This subprocess and its children never connect using inherited credentials.
    for key in list(os.environ):
        if key.upper().startswith("PG"):
            del os.environ[key]
    directory = folder / "cluster"
    nonce = secrets.token_hex(12)
    role = "recount_" + nonce
    password = secrets.token_urlsafe(32)
    pwfile = folder / "init-password"
    pwfile.write_text(password + "\n", encoding="ascii")
    pwfile.chmod(0o600)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]

    def pg(name, *args):
        tool = pg_bin / (name + ".exe" if os.name == "nt" else name)
        subprocess.run([tool, *args], check=True, stdout=subprocess.DEVNULL,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    pg("initdb", "-D", directory, "-U", role, "-A", "scram-sha-256",
       "--pwfile", pwfile, "-E", "UTF8", "--locale=C", "--no-sync")
    options = f"-h 127.0.0.1 -p {port}"
    if os.name != "nt":
        options += " -c unix_socket_directories=''"
    pg("pg_ctl", "-D", directory, "-l", folder / "postgres.log", "-o", options, "-w", "start")
    try:
        os.environ.update(PGHOST="127.0.0.1", PGPORT=str(port), PGUSER=role, PGDATABASE="postgres",
                          PGPASSWORD=password, PGSSLMODE="disable", PGCONNECT_TIMEOUT="6")
        with psycopg.connect(autocommit=True) as conn:
            actual = conn.execute("SHOW data_directory").fetchone()[0]
            check(Path(actual).samefile(directory), "server is not the new temporary cluster")
            for suffix in "abcd":
                conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(role+"_"+suffix)))
        yield nonce
    finally:
        pg("pg_ctl", "-D", directory, "-w", "-m", "fast", "stop")


def setup(name, ddl, request):
    with psycopg.connect(dbname=name, autocommit=True) as conn, conn.transaction():
        check(conn.info.host == "127.0.0.1" and conn.info.dbname == name and
              not conn.execute("SELECT 1 FROM pg_catalog.pg_tables WHERE schemaname='public'").fetchone(),
              "fresh private database required")
        for migration in ddl:
            conn.execute(migration)
        # Only classification metadata and cursors are fixtures. All closing
        # amounts are written by upstream Go, never by this setup routine.
        token, version = request["token"], bytes.fromhex(request["version"])
        cid = uuid.uuid5(uuid.uuid5(uuid.NAMESPACE_DNS, "contract_tokens"), token)
        conn.execute("INSERT INTO protocols(id,classification_status,current_state_migration_status) "
                     "VALUES ('SEP41','success','success')")
        conn.execute("INSERT INTO protocol_wasms(wasm_hash,protocol_id) VALUES (%s,'SEP41')", (version,))
        conn.execute("INSERT INTO protocol_contracts(contract_id,wasm_hash) VALUES (%s,%s)",
                     (strkey(token)[1:], version))
        conn.execute("INSERT INTO contract_tokens (id,contract_id,type,decimals) VALUES (%s,%s,'sep41',%s)",
                     (cid, token, request["decimals"]))
        conn.execute("INSERT INTO ingest_store VALUES ('recount_private_test',%s)", (name,))
        for cursor in (CURSOR, "latest_ingest_ledger"):
            conn.execute("INSERT INTO ingest_store VALUES (%s,%s)", (cursor, str(request["end"])))


def opening(data):
    # The first post-upgrade transfer contains the original Balance state.
    for block in data["window"]:
        for receipt in block["records"]:
            for op in receipt["ops"]:
                for change in op["changes"]:
                    state = change.get("state", {})
                    cd = state.get("data", {}).get("contract_data", {})
                    key = cd.get("key")
                    if cd.get("contract") == data["token"] and isinstance(key, dict):
                        parts = key.get("vec", [])
                        if parts and parts[0] == {"symbol": "Balance"}:
                            check(state["last_modified_ledger_seq"] < data["window"][0]["sequence"],
                                  "opening is not an earlier holding")
                            return dict(account=parts[1]["address"], amount=cd["val"]["i128"],
                                        ledger=state["last_modified_ledger_seq"])
    raise ValueError("missing opening pre-state")


def run_tests(temp, upstream, nonce, ddl):
    feeds, _ = load_cases()
    jobs = []
    controls = []
    for suffix, feed in zip("abcd", [*feeds, feeds[-1]]):
        key, name = feed["name"], "recount_" + nonce + "_" + suffix
        if key == "hitz":
            case = dict(data=read(ROOT / "engine/snapshot.json"), profile=read(ROOT / "engine/v2.json"))
        else:
            case = read(ROOT / "evidence" / (key + ".json"))
        case["report"] = None
        bundle = temp / (suffix + ".json")
        bundle.write_text(json.dumps(case), encoding="utf8")
        blank = temp / (suffix + "-request.json")
        subprocess.run(["node", ADAPTER / "request.cjs", bundle, blank], check=True)
        req = read(blank)
        check(set(req["balances"].values()) == {""}, "nonblank request")
        setup(name, ddl, req)
        jobs.append(dict(feed=feed, seed=opening(case["data"]) if suffix == "d" else None))
        controls.append((name, bundle, blank, req, key, suffix))

    inputs, overlay = temp / "jobs.json", temp / "overlay.json"
    files = {str(upstream / PACKAGE / ("recount_" + stem + "_test.go")):
             str(HERE / (stem + "_test.go")) for stem in ("recount", "persist")}
    check(not any(Path(path).exists() for path in files), "unexpected overlay collision")
    inputs.write_text(json.dumps(jobs), encoding="utf8")
    overlay.write_text(json.dumps(dict(Replace=files)), encoding="utf8")
    env = dict(os.environ, GOWORK="off", GOFLAGS="", CGO_ENABLED="0",
               RECOUNT_REPLAY_INPUT=str(inputs), RECOUNT_NONCE=nonce)
    subprocess.run(["go", "test", "-mod=readonly", "-overlay", overlay, "-count=1",
                    "-run", "^TestRecountFreshPostgres$", "-vet=off", "./"+PACKAGE],
                   cwd=upstream, env=env, check=True)

    # Only after all four transactions commit do we read reference answers.
    refs = read(HERE / "results.json")["cases"]
    for name, bundle, blank, req, key, suffix in controls:
        out = temp / (suffix + "-report.json")
        subprocess.run([sys.executable, "-B", ADAPTER / "export.py", blank, out, "--network",
                        req["network"], "--ledger-hash", req["lastHash"]], check=True,
                       env=dict(os.environ, PGDATABASE=name))
        saved = read(out)
        check(saved["provenance"]["attested"] is False, "unexpected attestation")
        if suffix != "d":
            check(saved["balances"] == refs[key]["balances"], "persisted and staged amounts differ")
        proc = subprocess.run(["node", ADAPTER / "check.cjs", bundle, out], capture_output=True, text=True)
        decision = json.loads(proc.stdout)
        expected = "MATCH" if suffix in ("b", "d") else "REVIEW"
        check(proc.returncode == 1 and decision["state"] == expected and not decision["gate"]["pass"],
              "unexpected report decision or release approval")
        print("PASS", key, "preseeded" if suffix == "d" else "from zero",
              sorted(saved["balances"].values()), expected, "release withheld")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pg-bin", type=Path, required=True, help="PostgreSQL initdb and pg_ctl directory")
    parser.add_argument("--upstream", type=Path, help="Clean pinned wallet-backend checkout")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="recount-pg-") as directory:
        temp = Path(directory).resolve()
        upstream = checkout(temp, args.upstream)
        ddl = [subprocess.check_output(
            ["git", "show", COMMIT+":internal/db/migrations/"+name], cwd=upstream,
            encoding="utf8").split("-- +migrate Down")[0] for name in MIGRATIONS]
        with private_cluster(temp, args.pg_bin.resolve()) as nonce:
            run_tests(temp, upstream, nonce, ddl)


if __name__ == "__main__":
    main()
