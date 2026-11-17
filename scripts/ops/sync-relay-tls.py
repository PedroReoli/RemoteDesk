#!/usr/bin/env python3
"""Export only the relay domain certificate from Traefik's root-only ACME store."""
import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

DOMAIN = 'desk.reolicodeapi.com'
STORE = Path('/var/lib/docker/volumes/traefik_traefik-letsencrypt/_data/acme.json')
DEST = Path('/opt/services/remotedesk/tls')


def sync():
    os.umask(0o077)
    matches = [cert for resolver in json.loads(STORE.read_text()).values()
               if isinstance(resolver, dict)
               for cert in resolver.get('Certificates', [])
               if DOMAIN in [cert.get('domain', {}).get('main'),
                             *cert.get('domain', {}).get('sans', [])]]
    if len(matches) != 1:
        raise RuntimeError('Expected exactly one relay domain certificate')
    cert = base64.b64decode(matches[0]['certificate'], validate=True)
    key = base64.b64decode(matches[0]['key'], validate=True)
    DEST.mkdir(mode=0o750, exist_ok=True)
    os.chown(DEST, 0, 1000)
    os.chmod(DEST, 0o750)
    with tempfile.TemporaryDirectory(dir=DEST) as staging:
        cert_path = Path(staging) / 'certificate.pem'
        key_path = Path(staging) / 'private-key.pem'
        cert_path.write_bytes(cert)
        key_path.write_bytes(key)
        subprocess.run(['openssl', 'x509', '-in', str(cert_path), '-checkend', '86400',
                        '-checkhost', DOMAIN, '-noout'], check=True, capture_output=True)
        cert_pub = subprocess.check_output(['openssl', 'x509', '-in', str(cert_path), '-pubkey', '-noout'])
        key_pub = subprocess.check_output(['openssl', 'pkey', '-in', str(key_path), '-pubout'])
        if cert_pub != key_pub:
            raise RuntimeError('TLS certificate/key mismatch')
        changed = False
        for source in [cert_path, key_path]:
            target = DEST / source.name
            if not target.exists() or target.read_bytes() != source.read_bytes():
                os.chown(source, 0, 1000)
                os.chmod(source, 0o640)
                os.replace(source, target)
                changed = True
    digest = hashlib.sha256(cert + key).hexdigest()
    marker = DEST / '.loaded-digest'
    if '--restart' in __import__('sys').argv and (not marker.exists() or marker.read_text() != digest):
        subprocess.run(['docker', 'compose', '-f', '/opt/services/remotedesk/docker-compose.yml',
                        'restart', 'api'], check=True, capture_output=True)
        marker.write_text(digest)
    print('Relay TLS certificate validated; ' + ('updated' if changed else 'unchanged'))


if __name__ == '__main__':
    sync()
