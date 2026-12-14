"""Reproducible thermal anomaly AI benchmark pipeline (run-isolated holdout & noise stress test)."""
import json
import math
import random
from pathlib import Path

from advisory import FEATURES, MODEL, predict, train_model, trajectory
from twin import quantize_ds18b20, quantize_ina219_amps, quantize_ina219_bus


def _metrics(truths: list[int], preds: list[int], lead_times: list[int | None]) -> dict:
    tp = sum(1 for y, p in zip(truths, preds) if y == 1 and p == 1)
    tn = sum(1 for y, p in zip(truths, preds) if y == 0 and p == 0)
    fp = sum(1 for y, p in zip(truths, preds) if y == 0 and p == 1)
    fn = sum(1 for y, p in zip(truths, preds) if y == 1 and p == 0)
    prec = tp / (tp + fp) if (tp + fp) else 0.0
    rec = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * prec * rec / (prec + rec) if (prec + rec) else 0.0
    fpr = fp / (fp + tn) if (fp + tn) else 0.0
    acc = (tp + tn) / len(truths) if truths else 0.0
    leads = [t for t in lead_times if t is not None]
    return dict(
        tp=tp,
        tn=tn,
        fp=fp,
        fn=fn,
        accuracy=round(acc * 100.0, 2),
        recall=round(rec * 100.0, 2),
        precision=round(prec * 100.0, 2),
        f1=round(f1 * 100.0, 2),
        fpr=round(fpr * 100.0, 2),
        meanTriggerStep=round(sum(leads) / len(leads), 2) if leads else None,
        detectedRuns=len(leads),
    )


def _node_count(node) -> int:
    if isinstance(node, int):
        return 0
    return 1 + _node_count(node[2]) + _node_count(node[3])


def _train_boosted_stumps(train_rows: list, n_stumps: int = 30, lr: float = 0.25) -> list[tuple[int, float, float, float]]:
    """Pure-Python depth-1 gradient-boosted logistic stumps for reproducible embedded comparison."""
    f_vals = [0.0] * len(train_rows)
    stumps = []
    for _ in range(n_stumps):
        probs = [1.0 / (1.0 + math.exp(-max(-20.0, min(20.0, f)))) for f in f_vals]
        res = [train_rows[i][2] - probs[i] for i in range(len(train_rows))]
        best_score = -1.0
        best_stump = (5, 0.15, 0.0, 0.0)
        for j in range(len(FEATURES)):
            order = sorted(range(len(train_rows)), key=lambda idx: train_rows[idx][1][j])
            tot_r = sum(res)
            left_r = 0.0
            for k in range(1, len(order)):
                idx = order[k - 1]
                left_r += res[idx]
                if k < 8 or len(order) - k < 8:
                    continue
                v_lo = train_rows[idx][1][j]
                v_hi = train_rows[order[k]][1][j]
                if v_lo == v_hi:
                    continue
                right_r = tot_r - left_r
                score = (left_r * left_r) / k + (right_r * right_r) / (len(order) - k)
                if score > best_score:
                    best_score = score
                    best_stump = (j, 0.5 * (v_lo + v_hi), lr * (left_r / (0.25 * k + 1.0)), lr * (right_r / (0.25 * (len(order) - k) + 1.0)))
        j, thr, wl, wr = best_stump
        stumps.append(best_stump)
        for idx, (_, x, _) in enumerate(train_rows):
            f_vals[idx] += wl if x[j] <= thr else wr
    return stumps


def _predict_stumps(stumps: list, x: list[float]) -> float:
    s = 0.0
    for j, thr, wl, wr in stumps:
        s += wl if x[j] <= thr else wr
    return 1.0 / (1.0 + math.exp(-max(-20.0, min(20.0, s))))


def _make_noisy_test(test_rows: list, seed: int = 2026) -> list:
    """Apply realistic DS18B20 0.0625C quantization + INA219 quantization/noise by run."""
    rng = random.Random(seed)
    by_run = {}
    for run_id, x, y in test_rows:
        by_run.setdefault(run_id, []).append((x, y))
    noisy = []
    for run_id, steps in sorted(by_run.items()):
        prev_q_tc = None
        for x, y in steps:
            v, i, tc, ta, *_ = x
            vn = quantize_ina219_bus(v + rng.gauss(0.0, 0.0025))
            in_ = quantize_ina219_amps(i + rng.gauss(0.0, 0.0015))
            tcn = quantize_ds18b20(tc + rng.gauss(0.0, 0.04))
            tan = quantize_ds18b20(ta + rng.gauss(0.0, 0.04))
            slope = (tcn - prev_q_tc) if prev_q_tc is not None else quantize_ds18b20(x[5])
            prev_q_tc = tcn
            noisy.append((run_id, [vn, in_, tcn, tan, tcn - tan, slope, vn * in_], y))
    return noisy


def run_ai_benchmarks() -> dict:
    """Evaluate candidate thermal anomaly models under run-isolated holdout & sensor noise."""
    rows = list(trajectory(1977))
    train = [r for r in rows if r[0] < 80]
    test_clean = [r for r in rows if r[0] >= 80]
    test_noisy = _make_noisy_test(test_clean, seed=2026)

    shipped = json.loads(Path(MODEL).read_text(encoding='utf-8'))
    rf100_trees = shipped['trees']
    rf30_trees = rf100_trees[:30]
    stumps30 = _train_boosted_stumps(train, n_stumps=30)

    def eval_dataset(dataset, name: str) -> dict:
        by_run = {}
        for run_id, x, y in dataset:
            by_run.setdefault(run_id, []).append((x, y))

        models = {
            'slope_rule': lambda x, _s: 1 if x[5] > 0.15 else 0,
            'rf_30': lambda x, _s: 1 if predict(rf30_trees, x) > 15 else 0,
            'rf_100_v1': lambda x, _s: 1 if predict(rf100_trees, x) > 50 else 0,
            'gbt_stumps_30': lambda x, _s: 1 if _predict_stumps(stumps30, x) >= 0.5 else 0,
            'rf_100_persistent': lambda x, state: _eval_persistent_rf(rf100_trees, x, state),
        }
        res = {}
        for mname, fn in models.items():
            truths, preds, leads = [], [], []
            for run_id, steps in sorted(by_run.items()):
                is_hot = steps[0][1] == 1
                first_step = None
                state = {'streak': 0}
                for step_idx, (x, y) in enumerate(steps, start=1):
                    p = fn(x, state)
                    truths.append(y)
                    preds.append(p)
                    if is_hot and p == 1 and first_step is None:
                        first_step = step_idx
                if is_hot:
                    leads.append(first_step)
            res[mname] = _metrics(truths, preds, leads)
        return res

    def _eval_persistent_rf(trees, x, state):
        votes = predict(trees, x)
        plausible = (x[2] >= 38.0) or (x[5] > 0.05) or (x[4] >= 4.0 and x[5] > 0.01)
        raw = 1 if (votes > 50 and plausible) else 0
        state['streak'] = (state['streak'] + 1) if raw else 0
        return 1 if state['streak'] >= 2 else 0

    nodes100 = sum(_node_count(t) for t in rf100_trees)
    nodes30 = sum(_node_count(t) for t in rf30_trees)
    return dict(
        dataset=dict(trainRuns=80, trainSamples=len(train), testRuns=20, testSamples=len(test_clean)),
        footprint=dict(
            slope_rule={'flash_bytes': 16, 'heap_bytes': 0},
            rf_30={'flash_bytes': nodes30 * 8 + 30 * 2, 'heap_bytes': 0},
            rf_100_v1={'flash_bytes': nodes100 * 8 + 100 * 2, 'heap_bytes': 0},
            gbt_stumps_30={'flash_bytes': len(stumps30) * 16, 'heap_bytes': 0},
        ),
        cleanHoldout=eval_dataset(test_clean, 'clean'),
        quantizedNoisyHoldout=eval_dataset(test_noisy, 'noisy'),
    )


if __name__ == '__main__':
    print(json.dumps(run_ai_benchmarks(), indent=2))
