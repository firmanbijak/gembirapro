"""Convert a pinned Emsifa v2 checkout into HepiPro's existing region format.

Operator utility only: no downloads, database connections or upstream code execution.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess


def build_snapshot(source: Path):
    used = {}
    def payload(relative, level):
        raw = (source / relative).read_bytes()
        used[relative] = hashlib.sha256(raw).hexdigest()
        value = json.loads(raw)
        if value.get('meta', {}).get('level') != level:
            raise ValueError('Unexpected Emsifa response level: ' + relative)
        return value

    stats = payload('v2/stats.json', 0)
    updated = stats['meta']['updated_at']
    rows, provinces, regencies, districts, villages = [], set(), set(), set(), set()

    def children(relative, level, parent, seen):
        response = payload(relative, level)
        if response['meta']['updated_at'] != updated or not isinstance(response['data'], list):
            raise ValueError('Mixed or invalid Emsifa snapshot: ' + relative)
        pattern = [None, r'\d{2}', r'\d{2}\.\d{2}', r'\d{2}\.\d{2}\.\d{2}', r'\d{2}\.\d{2}\.\d{2}\.\d{4}'][level]
        for item in response['data']:
            code, name = item['id'], item['name']
            if not re.fullmatch(pattern, code) or (parent and not code.startswith(parent + '.')) or code in seen:
                raise ValueError('Duplicate or invalid Emsifa hierarchy: ' + code)
            if not isinstance(name, str) or not name.strip() or len(name.encode()) > 200 or any(ord(c) < 32 for c in name):
                raise ValueError('Invalid region name: ' + code)
            seen.add(code)
            yield item

    for province in children('v2/provinces.json', 1, '', provinces):
        for regency in children('v2/regencies/' + province['id'] + '.json', 2, province['id'], regencies):
            for district in children('v2/districts/' + regency['id'] + '.json', 3, regency['id'], districts):
                for village in children('v2/villages/' + district['id'] + '.json', 4, district['id'], villages):
                    postal = village.get('postal_code')
                    if postal not in (None, '') and (not isinstance(postal, str) or not re.fullmatch(r'[1-9]\d{4}', postal)):
                        raise ValueError('Invalid postal code: ' + village['id'])
                    rows.append([village['id'], village['name'], district['id'], district['name'],
                                 regency['id'], regency['name'], province['id'], province['name'], [postal] if postal else []])
    for key, actual in [('provinces', len(provinces)), ('regencies', len(regencies)), ('districts', len(districts)), ('villages', len(villages))]:
        if actual != stats['data']['total_' + key]:
            raise ValueError('Emsifa coverage mismatch: ' + key)
    return sorted(rows), used, updated


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--commit', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if not re.fullmatch(r'[a-f0-9]{40}', args.commit):
        parser.error('An explicit full Git commit is required')
    actual = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=args.source, text=True).strip()
    if actual != args.commit:
        parser.error('Emsifa checkout differs from the approved commit')
    rows, used, updated = build_snapshot(args.source)
    encoded = (json.dumps(rows, ensure_ascii=False, separators=(',', ':')) + '\n').encode()
    index = ''.join(digest + '  ' + name + '\n' for name, digest in sorted(used.items())).encode()
    manifest = {
        'format': ['regionCode', 'village', 'districtCode', 'district', 'regencyCode', 'regency', 'provinceCode', 'province', 'postalCodes'],
        'coverage': {'villages': len(rows), 'provinces': len({r[6] for r in rows}), 'regencies': len({r[4] for r in rows}),
                     'districts': len({r[2] for r in rows}), 'postalCodes': len({p for r in rows for p in r[8]}),
                     'withoutPostalCode': sum(not r[8] for r in rows)},
        'sha256': hashlib.sha256(encoded).hexdigest(),
        'note': 'Pinned Emsifa v2 snapshot, not a claim of real-time government certification. Missing postal codes are never inferred.',
        'sources': [{'repository': 'https://github.com/emsifa/api-wilayah-indonesia', 'branch': 'gh-pages', 'commit': args.commit,
                     'apiVersion': 'v2', 'updatedAt': updated, 'files': ['v2/provinces.json', 'v2/regencies/??.json', 'v2/districts/??.??.json', 'v2/villages/??.??.??.json', 'v2/stats.json'],
                     'sourceIndex': 'source-files.sha256', 'sourceIndexSha256': hashlib.sha256(index).hexdigest(),
                     'licenseDeclaration': 'https://github.com/emsifa/api-wilayah-indonesia#lisensi'}],
        'attribution': ['https://github.com/emsifa/api-wilayah-indonesia', 'https://github.com/cahyadsn/wilayah', 'https://github.com/cahyadsn/wilayah_kodepos'],
    }
    # Build and validate everything before replacing the local snapshot files.
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / 'regions.json').write_bytes(encoded)
    (args.output / 'source-files.sha256').write_bytes(index)
    (args.output / 'sources.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(json.dumps({'commit': args.commit, 'coverage': manifest['coverage'], 'sha256': manifest['sha256']}))


if __name__ == '__main__':
    main()
