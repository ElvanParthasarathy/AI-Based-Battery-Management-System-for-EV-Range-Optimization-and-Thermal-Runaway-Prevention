"""Physics-based backward-facing EV drive-cycle energy and ECO range estimator."""
import math

GRAVITY = 9.80665
ROT_INERTIA_FACTOR = 1.04
GAS_CONST_DRY_AIR = 287.058
STD_PRESSURE_PA = 101325.0


def air_density(ambient_c: float) -> float:
    t_k = max(223.15, min(338.15, ambient_c + 273.15))
    return STD_PRESSURE_PA / (GAS_CONST_DRY_AIR * t_k)


def cold_capacity_factor(ambient_c: float) -> float:
    """Empirical Li-ion usable capacity retention curve vs ambient temperature."""
    if ambient_c >= 25.0:
        return 1.0
    if ambient_c <= -10.0:
        return 0.72
    return 0.72 + ((ambient_c + 10.0) / 35.0) * 0.28


def _drive_cycle_speeds_mps(profile: str, eco: bool) -> list[float]:
    """Generate reproducible 1 Hz speed traces (m/s) for urban, highway, or mixed regimes."""
    # Piecewise ramps at 1 Hz over 300 s (urban), 300 s (highway), or 600 s (mixed WLTP-style)
    def segment(targets: list[tuple[int, float]]) -> list[float]:
        out = []
        prev = 0.0
        for dur, target_kmh in targets:
            target_mps = (target_kmh * (0.86 if (eco and target_kmh > 85.0) else 1.0)) / 3.6
            steps = max(1, dur)
            # Smooth S-curve acceleration; ECO uses gentler ramp by doubling effective ramp fraction
            ramp = min(steps, max(2, int(steps * (0.45 if eco else 0.28))))
            for s in range(steps):
                if s < ramp:
                    frac = 0.5 * (1.0 - math.cos(math.pi * (s + 1) / ramp))
                    v = prev + (target_mps - prev) * frac
                else:
                    v = target_mps
                out.append(max(0.0, v))
            prev = target_mps
        return out

    urban_segs = [
        (12, 0.0), (18, 42.0), (14, 42.0), (10, 0.0), (8, 0.0),
        (20, 52.0), (18, 36.0), (15, 50.0), (12, 0.0), (10, 0.0),
        (22, 48.0), (16, 48.0), (14, 18.0), (16, 44.0), (15, 0.0),
    ]
    highway_segs = [
        (25, 92.0), (45, 108.0), (35, 98.0), (50, 112.0),
        (35, 95.0), (45, 106.0), (40, 88.0), (25, 0.0),
    ]
    if profile == 'urban':
        return segment(urban_segs)
    if profile == 'highway':
        return segment(highway_segs)
    return segment(urban_segs) + segment(highway_segs)


def simulate_drive_cycle(
    profile: str = 'mixed',
    eco: bool = False,
    pack_kwh: float = 40.0,
    mass_kg: float = 1650.0,
    cd: float = 0.28,
    frontal_area_m2: float = 2.25,
    crr: float = 0.011,
    drivetrain_eff: float = 0.88,
    regen_eff: float = 0.60,
    aux_w: float = 350.0,
    grade_pct: float = 0.0,
    ambient_c: float = 25.0,
    soc_pct: float = 80.0,
) -> dict:
    """Compute road-load traction + regen + auxiliary energy consumption and projected range."""
    speeds = _drive_cycle_speeds_mps(profile, eco)
    rho = air_density(ambient_c)
    theta = math.atan(grade_pct / 100.0)
    cos_t = math.cos(theta)
    sin_t = math.sin(theta)
    aux_eff = aux_w * (0.65 if eco else 1.0)
    cap_factor = cold_capacity_factor(ambient_c)
    # Mild battery ohmic loss factor scaled by Arrhenius temperature sensitivity
    arrh = math.exp((18000.0 / 8.314462618) * (1.0 / max(233.15, ambient_c + 273.15) - 1.0 / 298.15))
    pack_eff = max(0.84, min(0.97, 0.96 - 0.015 * arrh))

    dist_m = 0.0
    net_wh = 0.0
    v_prev = speeds[0]
    for v in speeds:
        v_avg = 0.5 * (v + v_prev)
        accel = v - v_prev
        f_aero = 0.5 * rho * cd * frontal_area_m2 * v_avg * v_avg
        f_roll = (mass_kg * GRAVITY * crr * cos_t) if v_avg > 0.05 else 0.0
        f_grade = mass_kg * GRAVITY * sin_t
        f_inertia = mass_kg * ROT_INERTIA_FACTOR * accel
        f_tot = f_aero + f_roll + f_grade + f_inertia
        p_wheel = f_tot * v_avg
        if p_wheel >= 0.0:
            p_batt = (p_wheel / max(0.5, drivetrain_eff)) / pack_eff + aux_eff
        else:
            # Speed-faded regen below ~4.2 m/s (15 km/h)
            fade = min(1.0, max(0.0, v_avg / 4.2))
            p_regen = (-p_wheel) * regen_eff * fade * pack_eff
            p_batt = aux_eff - p_regen
        net_wh += p_batt / 3600.0
        dist_m += v_avg
        v_prev = v

    dist_km = max(1e-6, dist_m / 1000.0)
    wh_per_km = max(10.0, net_wh / dist_km)
    usable_kwh = max(0.0, pack_kwh * (max(0.0, min(100.0, soc_pct)) / 100.0) * cap_factor)
    range_km = (usable_kwh * 1000.0) / wh_per_km
    avg_speed_kmh = dist_km / (len(speeds) / 3600.0)
    return dict(
        profile=profile,
        eco=eco,
        whPerKm=round(wh_per_km, 2),
        rangeKm=round(range_km, 1),
        avgSpeedKmh=round(avg_speed_kmh, 1),
        usableKwh=round(usable_kwh, 2),
        coldCapacityFactor=round(cap_factor, 3),
    )


def compare_drive_cycles(pack_kwh: float = 40.0, soc_pct: float = 80.0, ambient_c: float = 25.0, grade_pct: float = 0.0) -> dict:
    """Compare Normal vs ECO driving across Urban, Highway, and Mixed profiles."""
    out = {}
    for prof in ('urban', 'highway', 'mixed'):
        norm = simulate_drive_cycle(prof, eco=False, pack_kwh=pack_kwh, soc_pct=soc_pct, ambient_c=ambient_c, grade_pct=grade_pct)
        eco = simulate_drive_cycle(prof, eco=True, pack_kwh=pack_kwh, soc_pct=soc_pct, ambient_c=ambient_c, grade_pct=grade_pct)
        savings_pct = round(((norm['whPerKm'] - eco['whPerKm']) / norm['whPerKm']) * 100.0, 2) if norm['whPerKm'] > 0 else 0.0
        out[prof] = dict(
            normal=norm,
            eco=eco,
            savingsPct=savings_pct,
            rangeGainKm=round(eco['rangeKm'] - norm['rangeKm'], 1),
        )
    return dict(
        scope='projected_ev_vehicle_physics',
        assumptions=dict(massKg=1650, cd=0.28, areaM2=2.25, crr=0.011, drivetrainEff=0.88, regenEff=0.60, auxW=350, packKwh=pack_kwh, ambientC=ambient_c, gradePct=grade_pct),
        cycles=out,
    )
