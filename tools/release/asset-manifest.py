#!/usr/bin/env python3
"""Compile and verify the content catalog for the exact bytes served by Pages."""
import argparse
import hashlib
import json
import mimetypes
import posixpath
import re
import struct
from pathlib import Path
from urllib.parse import unquote, urlsplit

NAME = 'asset-manifest.json'
OMIT = {NAME, '.nojekyll', 'release-manifest.json'}
REQUIRED = {'index.html', 'build.json', 'sin-service-worker.js', 'manifest.webmanifest',
            'asset-delivery/ui.mjs', 'asset-delivery/download-worker.js', 'asset-delivery/store.js',
            'asset-delivery/sha256.js', 'vendor/three/build/three.module.js'}
MIME = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
        '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary',
        '.gltf': 'model/gltf+json', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm'}
STATIC = re.compile(r"(?:\b(?:importScripts|Worker)\s*\(\s*|\bfrom\s+|\bimport\s*(?:\(\s*)?)[\"']([^'\"\n]+)[\"']")


def digest(file):
    with file.open('rb') as stream:
        value = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
        return value.hexdigest()


def dependencies(file, relative, paths):
    ext = file.suffix.lower()
    if ext == '.gltf':
        doc = json.loads(file.read_bytes())
    elif ext == '.glb':
        with file.open('rb') as stream:
            header = stream.read(20)
            if len(header) != 20 or header[:4] != b'glTF' or header[16:20] != b'JSON':
                raise ValueError(f'invalid GLB header: {relative}')
            doc = json.loads(stream.read(struct.unpack_from('<I', header, 12)[0]))
    else:
        doc = None
    if doc is not None:
        uris = [e['uri'] for e in doc.get('images', []) + doc.get('buffers', []) if 'uri' in e]
    elif ext in ('.mjs', '.js', '.html'):
        uris = [p for p in STATIC.findall(file.read_text(encoding='utf-8', errors='replace'))
                if p.startswith('.') or relative.startswith('asset-delivery/') or relative == 'sin-service-worker.js']
    else:
        uris = []
    resolved = set()
    for uri in uris:
        url = urlsplit(uri)
        if doc is not None and (url.scheme or url.netloc) and url.scheme != 'data':
            raise ValueError(f'{relative} requires an external URL: {uri}')
        if url.scheme or url.netloc:
            continue
        target = posixpath.normpath(posixpath.join(posixpath.dirname(relative), unquote(url.path)))
        if target in paths:
            resolved.add(target)
        elif doc is not None:
            raise ValueError(f'{relative} references missing file {target}')
    return resolved


def revision(assets):
    contents = [[a['path'], a['size'], a['sha256']] for a in sorted(assets, key=lambda a: a['path'])]
    return hashlib.sha256(json.dumps(contents, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()


def catalog(site, evidence):
    files = {p.relative_to(site).as_posix(): p for p in site.rglob('*')
             if p.is_file() and p.relative_to(site).as_posix() not in OMIT}
    if REQUIRED - files.keys():
        raise ValueError('Missing bootstrap files: ' + ', '.join(sorted(REQUIRED - files.keys())))
    assets = []
    for path, file in sorted(files.items()):
        row = evidence.get(path, {})
        deps = dependencies(file, path, files)
        deps.update(set(row.get('dependencies', [])) & files.keys())
        areas = set(row.get('areas', []))
        priority = 0 if path in REQUIRED or path.startswith(('asset-delivery/', 'vendor/')) else 1 if any(
            name.endswith(':menu') or name.endswith(':boot') for name in areas) else 2
        assets.append({'path': path, 'size': file.stat().st_size, 'sha256': digest(file),
                       'type': MIME.get(file.suffix.lower()) or mimetypes.guess_type(path)[0] or 'application/octet-stream',
                       'priority': priority, 'dependencies': sorted(deps),
                       'areas': sorted({area.split(':', 1)[-1] for area in areas})})
    unique = {a['sha256']: a['size'] for a in assets}
    return {'schema': 1, 'id': json.loads((site / 'build.json').read_text())['id'],
            'revision': revision(assets), 'size': sum(unique.values()),
            'assets': sorted(assets, key=lambda a: (a['priority'], a['path']))}


def verify(site):
    manifest = json.loads((site / NAME).read_bytes())
    actual = catalog(site, {})
    actual_files = {e['path']: e for e in actual['assets']}
    declared = manifest['assets']
    for field in ('schema', 'id', 'revision', 'size'):
        if manifest[field] != actual[field]:
            raise ValueError(f'Asset manifest {field} does not match staged bytes')
    if len(declared) != len(actual_files) or {a['path'] for a in declared} != actual_files.keys():
        raise ValueError('Asset manifest path coverage mismatch')
    for entry in declared:
        actual_file = actual_files[entry['path']]
        if any(entry[field] != actual_file[field] for field in ('sha256', 'size', 'type')):
            raise ValueError(f"Asset changed after cataloging: {entry['path']}")
        deps = set(entry['dependencies'])
        if not set(actual_file['dependencies']) <= deps or deps - actual_files.keys():
            raise ValueError(f"Invalid dependency list: {entry['path']}")
    if 'window.__SIN_ASSET_RELEASE__ = true;' not in (site / 'index.html').read_text():
        raise ValueError('Bundle entry does not start Asset Delivery')
    print(f"{len(declared)} resources, {manifest['size']:,} bytes, {manifest['revision'][:16]}")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('--inventory', type=Path)
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    if args.verify:
        verify(args.site)
    else:
        listing = json.loads(args.inventory.read_bytes()) if args.inventory else []
        evidence = {item['path']: item for item in listing}
        entry = args.site / 'index.html'
        html = entry.read_text(encoding='utf-8')
        if html.count('window.__SIN_ASSET_RELEASE__ = false;') != 1:
            raise ValueError('Expected one Asset Delivery build marker')
        entry.write_text(html.replace('window.__SIN_ASSET_RELEASE__ = false;', 'window.__SIN_ASSET_RELEASE__ = true;'), encoding='utf-8')
        result = catalog(args.site, evidence)
        (args.site / NAME).write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        print(f"Asset delivery: {len(result['assets'])} resources, {result['size']:,} bytes, {result['revision'][:16]}")
