"""Fit an experimental model to independently annotated monitor exports, offline."""
import argparse
import csv
import hashlib
import json
from pathlib import Path

from advisory import features, train_model
from hardware import decode


def train(manifest):
    manifest = Path(manifest)
    partitions = {'train': [], 'test': []}
    sessions = set()
    traces = set()
    groups = {}
    with manifest.open(encoding='utf-8-sig', newline='') as stream:
        for line, item in enumerate(csv.DictReader(stream), 2):
            name = item['group'].strip()
            split = item['partition'].strip()
            if (not name or split not in partitions or not item['evidence'].strip() or
                    item['origin'] not in ('monitor', 'labelled-replay')):
                raise ValueError(f'Check group, partition, origin and evidence on line {line}.')
            if groups.setdefault(name, split) != split:
                raise ValueError('A recording group cannot appear in both partitions.')
            data = json.loads((manifest.parent / item['file']).read_text(encoding='utf-8-sig'))
            key = (data['started'], data['run'])
            if data['source'] != 'hardware' or key in sessions:
                raise ValueError('Use unique hardware protocol recordings only.')
            sessions.add(key)
            onset = int(item['first_rise_seq']) if item['first_rise_seq'].strip() else None
            previous = None
            obs = []
            fingerprint = hashlib.sha256()
            for row in data['samples']:
                # Recheck the original measurements. Ignore all earlier predictions.
                frame = decode(json.dumps(dict(row, schema=1)).encode())
                if previous and (frame['seq'] <= previous['seq'] or frame['ms'] <= previous['ms']):
                    raise ValueError('Sequence numbers and device times must increase.')
                fingerprint.update(json.dumps([frame[k] for k in ('v','i','tc','ta','valid')]).encode())
                x = features(previous, frame)
                if x is not None:
                    obs.append((key, x, int(onset is not None and frame['seq'] >= onset)))
                previous = frame
            if not obs or (onset is not None and not any(y for _, _, y in obs)):
                raise ValueError('No usable intervals or no examples after the supplied onset.')
            if fingerprint.digest() in traces:
                raise ValueError('Duplicate measurement series.')
            traces.add(fingerprint.digest())
            partitions[split].extend(obs)
    return train_model(partitions['train'], partitions['test'], 'research')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', type=Path)
    parser.add_argument('output', type=Path, help='New private candidate JSON to review before installation')
    args = parser.parse_args()
    model = train(args.manifest)
    with args.output.open('x', encoding='utf-8') as out:
        json.dump(model, out, separators=(',', ':'), allow_nan=False)
    print(json.dumps(model['report'], indent=2))
