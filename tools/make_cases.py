"""Produce review inputs from the archived Testnet ledgers, without contacting an RPC."""
from __future__ import annotations
import argparse
import gzip
import json
from pathlib import Path
from collections import defaultdict

ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'https://soroban-testnet.stellar.org'


def compact(ledger, token):
    header = ledger['headerJson']
    meta = ledger['metadataJson']['v2']
    if header != meta['ledger_header'] or ledger['hash'] != header['hash']:
        raise ValueError('Inconsistent archive headers')
    out = dict(sequence=int(ledger['sequence']), hash=ledger['hash'],
               prior=header['header']['previous_ledger_hash'], timestamp=ledger['ledgerCloseTime'],
               transactions=len(meta['tx_processing']), source=SOURCE, records=[])
    if token in json.dumps(meta.get('evicted_keys', [])):
        raise ValueError('Eviction requires manual review')
    for pos, tx in enumerate(meta['tx_processing']):
        result = tx['result']['result']['result']
        metadata = tx['tx_apply_processing']['v4']
        success = isinstance(result, dict) and ('tx_success' in result or 'tx_fee_bump_inner_success' in result)
        rec = dict(tx=tx['result']['transaction_hash'], index=pos, success=success, ops=[])
        for op in metadata['operations']:
            events = [e for e in op['events'] if e.get('contract_id') == token]
            changes = [c for c in op['changes'] if token in json.dumps(c)]
            if events or changes:
                rec['ops'].append(dict(events=events, changes=changes))
        if rec['ops']:
            out['records'].append(rec)
    return out


def standard_index(rows):
    """A deliberate control. Only standard event names can move this counter."""
    totals = defaultdict(int)
    for row in rows:
        for tx in row['records']:
            if not tx['success']:
                raise ValueError("Unexpected failed fixture receipt")
            for op in tx['ops']:
                for e in op['events']:
                    body = e['body']['v0']
                    name, *args = body['topics']
                    if name['symbol'] == 'mint':
                        totals[args[0]['address']] += int(body['data']['i128'])
                    elif name['symbol'] == 'transfer':
                        n = int(body['data']['i128'])
                        totals[args[0]['address']] -= n
                        totals[args[1]['address']] += n
                    elif name['symbol'] not in ('mint_event', 'executable_update'):
                        raise ValueError('Unrecognized test fixture event')
    return {a: str(n) for a, n in totals.items()}


def build(folder: Path, run, case):
    scope = dict(token=case['token'], network=run['network'])
    if scope['network'] != 'stellar:testnet':
        raise ValueError('Expected Testnet evidence')
    first = case['seed']['ledger']
    switch = case['upgrade']['ledger']
    last = case['transfers'][-1]['ledger']
    if not 0 < first < switch < last or last-first > 500:
        raise ValueError("Invalid fixture interval")

    def window(start, end, version, expected, **kwargs):
        rows = []
        for seq in range(start, end + 1):
            raw = json.loads(gzip.decompress((folder / f'{seq}.json.gz').read_bytes()))
            rows.append(compact(raw, case['token']))
        pins = [r['tx'] for r in expected]
        if [r['tx'] for w in rows for r in w['records']] != pins:
            raise ValueError('Archive receipts differ from deployment journal')
        profile = dict(**scope, symbol='UNIT', decimals=0, version=version, start=start, end=end,
                       firstHash=rows[0]['hash'], lastHash=rows[-1]['hash'], receipts=pins, **kwargs)
        return dict(data=dict(**scope, window=rows), profile=profile, report=None)

    old = run['wasm']['legacy']
    rules = {'aliases': {'mint_event': 'mint'}} if case['name'] == 'legacy' else {}
    opening = window(first, switch-1, old, [case['seed']], **rules)
    active = window(switch, last, run['wasm']['current'], [case['upgrade'], *case['transfers']],
                    previousVersion=old)
    balances = standard_index(opening['data']['window'] + active['data']['window'])
    active['report'] = dict(**scope, end=last, lastHash=active['profile']['lastHash'],
                            decimals=0, units='raw', source='Recount standard-name index / tools/make_cases.py',
                            balances=balances)
    return {**active, 'opening': opening, 'name': case['name']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path, nargs='?', default=ROOT/'evidence'/'testnet')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    run = json.loads((args.folder / 'run.json').read_bytes())
    args.output.mkdir(exist_ok=True, parents=True)
    for case in run['cases']:
        if case['name'] not in ('legacy', 'standard'):
            raise ValueError('Unexpected demonstration')
        data = build(args.folder, run, case)
        dest = args.output / (case['name'] + '.json')
        dest.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8', newline='\n')
        print(case['name'], data['report']['balances'])


if __name__ == '__main__':
    main()

