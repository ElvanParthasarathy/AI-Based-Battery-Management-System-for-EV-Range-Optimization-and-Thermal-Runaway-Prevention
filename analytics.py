"""Battery estimation (EKF SoC, step R_int, honest SoH/RUL, thermal explanation, ECO range)."""
import json
import math

from ev_range import compare_drive_cycles

RATED_CAPACITY_AH = 2.5
NOMINAL_CELL_V = 3.7
DEFAULT_R_INT_OHM = 0.11
EKF_Q = 0.0005
EKF_R = 0.0040
MAX_CELL_TEMP_C = 45.0
WARN_CELL_TEMP_C = 40.0
RISK_LABELS = ('NORMAL', 'WATCH', 'ELEVATED', 'HIGH_RISK')


def clamp(value: float, lo: float, hi: float) -> float:
    return lo if value < lo else (hi if value > hi else value)


def soc_to_ocv(soc_pct: float) -> float:
    s = clamp(soc_pct * 0.01, 0.0, 1.0)
    if s < 0.10:
        return 3.15 + 3.5 * s
    if s < 0.80:
        return 3.50 + 0.64 * (s - 0.10)
    return 3.948 + 1.26 * (s - 0.80)


def ocv_to_soc(ocv_v: float) -> float:
    if ocv_v <= 3.15:
        return 0.0
    if ocv_v < 3.50:
        return clamp(((ocv_v - 3.15) / 3.5) * 100.0, 0.0, 10.0)
    if ocv_v < 3.948:
        return clamp(10.0 + ((ocv_v - 3.50) / 0.64) * 100.0, 10.0, 80.0)
    return clamp(80.0 + ((ocv_v - 3.948) / 1.26) * 100.0, 80.0, 100.0)


def ocv_jacobian_per_pct(soc_pct: float) -> float:
    if soc_pct < 10.0:
        return 0.0350
    if soc_pct < 80.0:
        return 0.0064
    return 0.0126


class ScalarSocEkf:
    """1-state Scalar Extended Kalman Filter mirroring BMS_Monitor.ino BmsSocEkf."""

    def __init__(self, rated_cap_ah: float = RATED_CAPACITY_AH, r_int: float = DEFAULT_R_INT_OHM):
        self.rated_cap_ah = rated_cap_ah
        self.r_int = r_int
        self.initialized = False
        self.soc_pct = 0.0
        self.p = 36.0
        self.confidence = 0.0

    def reset(self) -> None:
        self.initialized = False
        self.soc_pct = 0.0
        self.p = 36.0
        self.confidence = 0.0

    def update(self, v: float | None, i: float | None, valid: bool, dt_ms: int, faulted: bool = False) -> tuple[float | None, float]:
        if not valid or v is None or i is None or not (math.isfinite(v) and math.isfinite(i)):
            self.confidence = 0.0
            return None, 0.0
        ocv_est = v + i * self.r_int
        if not self.initialized:
            self.soc_pct = ocv_to_soc(ocv_est)
            self.p = 9.0 if abs(i) < 0.02 else 36.0
            self.initialized = True
        elif 0 < dt_ms < 2000:
            soc_pred = clamp(self.soc_pct - (i * (dt_ms / 3600000.0) / self.rated_cap_ah) * 100.0, 0.0, 100.0)
            p_pred = self.p + EKF_Q * (dt_ms * 0.001)
            v_pred = soc_to_ocv(soc_pred) - i * self.r_int
            innov = v - v_pred
            if not faulted and abs(innov) < 0.60:
                h = ocv_jacobian_per_pct(soc_pred)
                k = (p_pred * h) / (h * p_pred * h + EKF_R)
                self.soc_pct = clamp(soc_pred + k * innov, 0.0, 100.0)
                self.p = clamp((1.0 - k * h) * p_pred, 0.25, 100.0)
            else:
                self.soc_pct = soc_pred
                self.p = clamp(p_pred, 0.25, 100.0)
        self.confidence = clamp(100.0 / (1.0 + math.sqrt(self.p) * 0.20), 0.0, 100.0)
        return round(self.soc_pct, 3), round(self.confidence, 1)


class Ekf2RcBias:
    """4-state Bias-Augmented 2-RC Extended Kalman Filter: [soc_pct, v1, v2, i_bias]."""

    def __init__(
        self,
        rated_cap_ah: float = RATED_CAPACITY_AH,
        r0: float = DEFAULT_R_INT_OHM,
        r1: float = 0.0320,
        tau1: float = 35.0,
        r2: float = 0.0280,
        tau2: float = 240.0,
    ):
        self.rated_cap_ah = rated_cap_ah
        self.r0_ref = r0
        self.r1_ref = r1
        self.tau1 = tau1
        self.r2_ref = r2
        self.tau2 = tau2
        self.reset()

    def reset(self) -> None:
        self.initialized = False
        self.soc_pct = 0.0
        self.v1 = 0.0
        self.v2 = 0.0
        self.i_bias = 0.0
        self.P = [
            [25.0, 0.0, 0.0, 0.0],
            [0.0, 1e-4, 0.0, 0.0],
            [0.0, 0.0, 1e-4, 0.0],
            [0.0, 0.0, 0.0, 4e-4],
        ]
        self.confidence = 0.0

    @staticmethod
    def _arrhenius(temp_c: float | None) -> float:
        if temp_c is None or not math.isfinite(temp_c):
            return 1.0
        t_k = max(233.15, min(358.15, temp_c + 273.15))
        return clamp(math.exp((18000.0 / 8.314462618) * (1.0 / t_k - 1.0 / 298.15)), 0.45, 4.5)

    def update(
        self,
        v: float | None,
        i_meas: float | None,
        valid: bool,
        dt_ms: int,
        faulted: bool = False,
        temp_c: float | None = 25.0,
    ) -> tuple[float | None, float]:
        if not valid or v is None or i_meas is None or not (math.isfinite(v) and math.isfinite(i_meas)):
            self.confidence = 0.0
            return None, 0.0

        scale = self._arrhenius(temp_c)
        r0 = self.r0_ref * scale
        r1 = self.r1_ref * scale
        r2 = self.r2_ref * scale

        if not self.initialized:
            self.soc_pct = ocv_to_soc(v + i_meas * r0)
            self.v1 = 0.0
            self.v2 = 0.0
            self.i_bias = 0.0
            init_p_soc = 9.0 if abs(i_meas) < 0.02 else 25.0
            self.P = [
                [init_p_soc, 0.0, 0.0, 0.0],
                [0.0, 1e-4, 0.0, 0.0],
                [0.0, 0.0, 1e-4, 0.0],
                [0.0, 0.0, 0.0, 4e-4],
            ]
            self.initialized = True
        elif 0 < dt_ms < 5000:
            dt_s = dt_ms * 0.001
            i_corr = i_meas - self.i_bias
            a1 = math.exp(-dt_s / self.tau1)
            a2 = math.exp(-dt_s / self.tau2)
            k_soc = (dt_s * 100.0) / (3600.0 * self.rated_cap_ah)

            soc_p = clamp(self.soc_pct - i_corr * k_soc, 0.0, 100.0)
            v1_p = self.v1 * a1 + i_corr * r1 * (1.0 - a1)
            v2_p = self.v2 * a2 + i_corr * r2 * (1.0 - a2)
            bias_p = self.i_bias

            F = [
                [1.0, 0.0, 0.0, k_soc],
                [0.0, a1, 0.0, -r1 * (1.0 - a1)],
                [0.0, 0.0, a2, -r2 * (1.0 - a2)],
                [0.0, 0.0, 0.0, 1.0],
            ]
            # P_pred = F * P * F^T + Q
            FP = [[sum(F[r][k] * self.P[k][c] for k in range(4)) for c in range(4)] for r in range(4)]
            Q_diag = (1e-4 * dt_s, 1e-6 * dt_s, 1e-6 * dt_s, 2e-7 * dt_s)
            Pp = [[sum(FP[r][k] * F[c][k] for k in range(4)) + (Q_diag[r] if r == c else 0.0) for c in range(4)] for r in range(4)]

            v_pred = soc_to_ocv(soc_p) - i_corr * r0 - v1_p - v2_p
            innov = v - v_pred
            if not faulted and abs(innov) < 0.60:
                H = (ocv_jacobian_per_pct(soc_p), -1.0, -1.0, r0)
                PHt = [sum(Pp[r][c] * H[c] for c in range(4)) for r in range(4)]
                S = sum(H[r] * PHt[r] for r in range(4)) + 4.0e-5
                K = [PHt[r] / S for r in range(4)]
                self.soc_pct = clamp(soc_p + K[0] * innov, 0.0, 100.0)
                self.v1 = clamp(v1_p + K[1] * innov, -0.8, 0.8)
                self.v2 = clamp(v2_p + K[2] * innov, -0.8, 0.8)
                self.i_bias = clamp(bias_p + K[3] * innov, -0.25, 0.25)
                for r in range(4):
                    for c in range(4):
                        self.P[r][c] = Pp[r][c] - K[r] * PHt[c]
                self.P[0][0] = clamp(self.P[0][0], 0.16, 100.0)
                self.P[3][3] = clamp(self.P[3][3], 1e-7, 1e-2)
            else:
                self.soc_pct, self.v1, self.v2, self.i_bias = soc_p, v1_p, v2_p, bias_p
                self.P = Pp

        self.confidence = clamp(100.0 / (1.0 + math.sqrt(max(0.0, self.P[0][0])) * 0.20), 0.0, 100.0)
        return round(self.soc_pct, 3), round(self.confidence, 1)


def estimate_step_resistance(history: list[dict]) -> dict:
    """Estimate DC internal resistance strictly from valid load-step transitions (dI >= 0.05 A)."""
    estimates = []
    for a, b in zip(history, history[1:]):
        if not (a.get('valid') and b.get('valid')):
            continue
        dt_ms = (b.get('ms', 0) or 0) - (a.get('ms', 0) or 0)
        if not (0 <= dt_ms <= 2200):
            continue
        va, vb = a.get('v'), b.get('v')
        ia, ib = a.get('i'), b.get('i')
        ta, tb = a.get('tc'), b.get('tc')
        if None in (va, vb, ia, ib, ta, tb):
            continue
        di = ib - ia
        if abs(di) < 0.05 or abs(tb - ta) > 0.5:
            continue
        r_est = -(vb - va) / di
        if 0.005 <= r_est <= 2.5:
            estimates.append(r_est)
    if not estimates:
        return dict(
            r_int_ohm=None,
            samples=0,
            status='insufficient_delta',
            note='Requires >= 50 mA step load transition to measure internal resistance.',
        )
    mean_r = sum(estimates) / len(estimates)
    return dict(
        r_int_ohm=round(mean_r, 4),
        samples=len(estimates),
        status='measured_step',
        note=f'Estimated from {len(estimates)} valid load-step transition(s).',
    )


def explain_thermal_risk(last: dict | None, row: dict | None, advice: dict | None) -> dict:
    """Build advisory thermal risk summary with human-readable reasons and TTE projection."""
    if not row or not row.get('valid'):
        return dict(
            level='INVALID',
            levelCode=-1,
            advisoryOnly=True,
            reasons=['Sensor inputs are unavailable or invalid; AI prediction suspended.'],
            tteWarnS=None,
            tteCutoffS=None,
        )
    tc = row.get('tc')
    ta = row.get('ta')
    delta = (tc - ta) if (tc is not None and ta is not None) else 0.0
    hw_ai = row.get('hw_ai') or {}
    if hw_ai.get('valid'):
        slope = hw_ai.get('slope', 0.0) or 0.0
        votes = hw_ai.get('votes', 0) or 0
        streak = hw_ai.get('streak', 0) or 0
        code = int(hw_ai.get('risk', 0) or 0)
    elif advice:
        slope = advice.get('slope', 0.0) or 0.0
        votes = advice.get('votes', 0) or 0
        plausible = (tc >= 38.0) or (slope > 0.05) or (delta >= 4.0 and slope > 0.01)
        alert = votes > (advice.get('trees', 100) / 2) and plausible
        streak = 1 if alert else 0
        if max(tc, ta) >= WARN_CELL_TEMP_C:
            code = 3
        elif alert or (tc >= 36.0 and slope > 0.05):
            code = 2
        elif votes >= 30 or slope > 0.04 or delta >= 5.0:
            code = 1
        else:
            code = 0
    else:
        slope = ((tc - last['tc']) / max(0.5, (row['ms'] - last['ms']) / 1000.0)) if (last and last.get('valid') and row['ms'] > last['ms']) else 0.0
        votes = 0
        streak = 0
        code = 3 if max(tc, ta) >= WARN_CELL_TEMP_C else (1 if (slope > 0.04 or delta >= 5.0) else 0)

    reasons = []
    if max(tc, ta) >= WARN_CELL_TEMP_C:
        reasons.append(f'Temperature >= {WARN_CELL_TEMP_C:.0f} °C threshold ({max(tc, ta):.1f} °C)')
    if slope > 0.04:
        reasons.append(f'Cell rising at {slope:+.2f} °C/s')
    if delta >= 4.0:
        reasons.append(f'Cell {delta:.1f} °C above ambient')
    if votes > 50:
        reasons.append(f'RF-100 ensemble flagged anomaly ({votes}/100 trees)')
    elif votes >= 30:
        reasons.append(f'Moderate RF-100 trend votes ({votes}/100 trees)')
    if not reasons:
        reasons.append('Thermal readings within steady baseline')

    tte_warn = round((WARN_CELL_TEMP_C - tc) / slope, 1) if (tc < WARN_CELL_TEMP_C and slope > 0.02) else None
    tte_cutoff = round((MAX_CELL_TEMP_C - tc) / slope, 1) if (tc < MAX_CELL_TEMP_C and slope > 0.02) else None
    return dict(
        level=RISK_LABELS[max(0, min(3, code))],
        levelCode=code,
        advisoryOnly=True,
        votes=votes,
        slope=round(slope, 4),
        deltaC=round(delta, 2),
        streak=streak,
        reasons=reasons,
        tteWarnS=tte_warn,
        tteCutoffS=tte_cutoff,
    )


def compute_battery_analytics(db, source: str, active_history: list[dict], rated_cap_ah: float = RATED_CAPACITY_AH) -> dict:
    """Compute source-isolated cumulative Ah/Wh, equivalent cycles, step R_int, and honest SoH/RUL."""
    rows = db.execute('SELECT id FROM runs WHERE source=? AND n>0 ORDER BY id DESC LIMIT 120', (source,)).fetchall()
    total_ah = 0.0
    total_wh = 0.0
    total_samples = 0
    max_temp = None
    high_risk_events = 0
    calibration_cycles = 0

    for (run_id,) in rows:
        frames = db.execute('SELECT json FROM frames WHERE run=? ORDER BY seq', (run_id,)).fetchall()
        run_max_ah = 0.0
        run_min_soc = 100.0
        run_max_soc = 0.0
        prev_risk = 0
        for (raw,) in frames:
            try:
                d = json.loads(raw)
            except ValueError:
                continue
            total_samples += 1
            if not d.get('valid'):
                continue
            ah_val = d.get('ah')
            wh_val = d.get('wh')
            if isinstance(ah_val, (int, float)) and ah_val >= 0:
                run_max_ah = max(run_max_ah, float(ah_val))
            tc = d.get('tc')
            ta = d.get('ta')
            if isinstance(tc, (int, float)):
                max_temp = tc if max_temp is None else max(max_temp, tc)
            if isinstance(ta, (int, float)):
                max_temp = ta if max_temp is None else max(max_temp, ta)
            soc = d.get('soc') if d.get('soc') is not None else d.get('soc_ekf')
            if isinstance(soc, (int, float)):
                run_min_soc = min(run_min_soc, float(soc))
                run_max_soc = max(run_max_soc, float(soc))
            hw_ai = d.get('hw_ai') or {}
            risk_code = int(hw_ai.get('risk', 0) or 0)
            if not hw_ai and d.get('ai'):
                risk_code = 2 if (d['ai'].get('votes', 0) or 0) > 50 else 0
            if risk_code >= 2 and prev_risk < 2:
                high_risk_events += 1
            prev_risk = risk_code
        # Read final wh from last valid frame of run
        for (raw,) in reversed(frames):
            try:
                d = json.loads(raw)
                if d.get('valid') and isinstance(d.get('wh'), (int, float)):
                    total_wh += max(0.0, float(d['wh']))
                    break
            except ValueError:
                pass
        total_ah += run_max_ah
        if (run_max_soc - run_min_soc) >= 40.0 and run_max_ah >= rated_cap_ah * 0.40:
            calibration_cycles += 1

    eq_cycles = total_ah / rated_cap_ah if rated_cap_ah > 0 else 0.0
    step_r = estimate_step_resistance(active_history)

    # Never fabricate SoH% or RUL without verified calibrated full-cycle degradation curves
    return dict(
        source=source,
        runsCount=len(rows),
        samplesCount=total_samples,
        cumulativeAh=round(total_ah, 6),
        cumulativeWh=round(total_wh, 5),
        equivalentCycles=round(eq_cycles, 4),
        ratedCapacityAh=rated_cap_ah,
        maxTempC=round(max_temp, 2) if max_temp is not None else None,
        highRiskEvents=high_risk_events,
        resistance=step_r,
        sohStatus='insufficient_data',
        sohPct=None,
        rulCycles=None,
        sohNote=(
            f'Observed {calibration_cycles} deep segment(s); multi-cycle capacity degradation curve unavailable for verified SoH/RUL.'
            if calibration_cycles >= 2
            else 'Insufficient multi-cycle capacity degradation data for verified SoH/RUL prediction.'
        ),
    )


def compute_range_analytics(totals: dict, local: dict | None, initial_soc: float | None,
                            rated_cap_ah: float = RATED_CAPACITY_AH, nominal_v: float = NOMINAL_CELL_V) -> dict:
    """Separate measured 1S bench power/runtime from configurable EV pack range projections."""
    n = totals.get('NORMAL') or {'seconds': 0, 'wh': 0.0}
    e = totals.get('ECO') or {'seconds': 0, 'wh': 0.0}
    w_normal = round((n['wh'] * 3600.0) / n['seconds'], 4) if n.get('seconds') else None
    w_eco = round((e['wh'] * 3600.0) / e['seconds'], 4) if e.get('seconds') else None
    savings_pct = round(((w_normal - w_eco) / w_normal) * 100.0, 2) if (w_normal and w_eco is not None and w_normal > 0) else None

    soc = None
    if local and local.get('valid'):
        soc = local.get('soc') if local.get('soc') is not None else local.get('soc_ekf')
    if soc is None and initial_soc is not None:
        soc = float(initial_soc)

    bench_pack_wh = rated_cap_ah * nominal_v
    remaining_wh = round(bench_pack_wh * clamp(soc, 0.0, 100.0) * 0.01, 3) if soc is not None else None
    active_w = local.get('w') if (local and local.get('valid') and local.get('w') and local.get('w') > 0.02) else None

    def runtime_min(power_w):
        if remaining_wh is None or not power_w or power_w <= 0.02:
            return None
        return round((remaining_wh / power_w) * 60.0, 1)

    amb_c = float(local['ta']) if (local and local.get('valid') and local.get('ta') is not None) else 25.0
    ev_physics = compare_drive_cycles(pack_kwh=40.0, soc_pct=soc if soc is not None else 80.0, ambient_c=amb_c)

    return dict(
        modelScope='single_cell_bench_measured',
        benchNominalWh=round(bench_pack_wh, 2),
        remainingBenchWh=remaining_wh,
        meanNormalW=w_normal,
        meanEcoW=w_eco,
        energySavingsPct=savings_pct,
        estRuntimeMinActive=runtime_min(active_w),
        estRuntimeMinNormal=runtime_min(w_normal),
        estRuntimeMinEco=runtime_min(w_eco),
        evPhysics=ev_physics,
    )
