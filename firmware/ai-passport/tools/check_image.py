#!/usr/bin/env python3
"""Check an app-only update against a private, complete factory backup."""
import argparse
import hashlib
import json
import struct
from pathlib import Path

ENTRY = struct.Struct('<HBBII16sI')

def partitions(raw):
    rows = []
    for offset in range(0, 0xC00, 32):
        row = raw[offset:offset + 32]
        if len(row) != 32:
            raise ValueError('Truncated partition table')
        if row[:2] == b'\xeb\xeb':
            if row[16:] != hashlib.md5(raw[:offset]).digest():
                raise ValueError('Partition MD5 mismatch')
            return rows
        if row[:2] != b'\xaaP':
            raise ValueError('Missing partition MD5 marker')
        _, kind, subtype, start, size, label, flags = ENTRY.unpack(row)
        rows.append((label.rstrip(b'\0').decode('ascii'), kind, subtype, start, size, flags))
    raise ValueError('Invalid partition table')

def check(build, backup, expected_sha):
    original = backup.read_bytes()
    if len(original) != 0x800000 or hashlib.sha256(original).hexdigest() != expected_sha:
        raise ValueError('Factory backup size or SHA mismatch')
    old = partitions(original[0x8000:0x8C00])
    new = partitions((build / 'partition_table/partition-table.bin').read_bytes())
    if old != new:
        raise ValueError('Partition layout differs from this physical device')
    by_name = {r[0]: r for r in new}
    if by_name['factory'][1:5] != (0, 0, 0x10000, 0x300000):
        raise ValueError('Factory application bounds changed')
    if by_name['cardid'][1:5] != (1, 2, 0x356000, 0x4000):
        raise ValueError('Identity partition changed')
    app = (build / 'octoooo_ai_passport.bin').read_bytes()
    if not 24 < len(app) <= 0x300000 or app[0] != 0xE9:
        raise ValueError('Invalid ESP application image or size')
    if int.from_bytes(app[12:14], 'little') != 5:
        raise ValueError('Application target is not ESP32-C3')
    return {'app_bytes': len(app), 'app_sha256': hashlib.sha256(app).hexdigest(),
            'write_offset': '0x10000', 'write_end': hex(0x10000 + len(app)),
            'cardid_sha256': hashlib.sha256(original[0x356000:0x35A000]).hexdigest(),
            'layout': 'exact factory match', 'flash_performed': False}

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--build-dir', type=Path, required=True)
    p.add_argument('--backup', type=Path, required=True)
    p.add_argument('--backup-sha256', required=True)
    args = p.parse_args()
    print(json.dumps(check(args.build_dir, args.backup, args.backup_sha256), indent=2))
