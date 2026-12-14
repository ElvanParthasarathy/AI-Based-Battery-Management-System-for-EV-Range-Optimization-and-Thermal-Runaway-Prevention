"""Scientific 1S 18650 2-RC + 2-node thermal battery digital twin and SoC estimator benchmark."""
import math
import random

RATED_CAP_AH = 2.5
GAS_CONSTANT = 8.314462618
REF_TEMP_K = 298.15
EA_OHMIC_J_MOL = 18000.0

# Baseline 18650 2-RC parameters (derived from published NASA RW1 18650 fits)
DEFAULT_R0 = 0.1100
DEFAULT_R1 = 0.0320
DEFAULT_TAU1_S = 35.0
DEFAULT_R2 = 0.0280
DEFAULT_TAU2_S = 240.0


def clamp(x: float, lo: float, hi: float) -> float:
    return lo if x < lo else (hi if x > hi else x)


def arrhenius_scale(temp_c: float, ea_j_mol: float = EA_OHMIC_J_MOL) -> float:
    t_k = max(233.15, min(358.15, temp_c + 273.15))
    return clamp(math.exp((ea_j_mol / GAS_CONSTANT) * (1.0 / t_k - 1.0 / REF_TEMP_K)), 0.45, 4.5)


def ocv_from_soc_pct(soc_pct: float) -> float:
    s = clamp(soc_pct * 0.01, 0.0, 1.0)
    if s < 0.10:
        return 3.15 + 3.5 * s
    if s < 0.80:
        return 3.50 + 0.64 * (s - 0.10)
    return 3.948 + 1.26 * (s - 0.80)


def quantize_ds18b20(temp_c: float) -> float:
    return round(temp_c / 0.0625) * 0.0625


def quantize_ina219_bus(v: float) -> float:
    return round(v / 0.004) * 0.004


def quantize_ina219_amps(i_a: float, r_shunt: float = 0.100) -> float:
    shunt_mv = round((i_a * r_shunt * 1000.0) / 0.010) * 0.010
    return shunt_mv / (1000.0 * r_shunt)


class BatteryDigitalTwin:
    """Two-node thermal + 2-RC Thevenin ECM digital twin for 1S 18650 research."""

    def __init__(
        self,
        initial_soc_pct: float = 80.0,
        capacity_ah: float = RATED_CAP_AH,
        ambient_c: float = 25.0,
        soh_retention: float = 1.0,
        r0: float = DEFAULT_R0,
        r1: float = DEFAULT_R1,
        tau1: float = DEFAULT_TAU1_S,
        r2: float = DEFAULT_R2,
        tau2: float = DEFAULT_TAU2_S,
        cth_cell: float = 42.0,
        cth_fixture: float = 85.0,
        k_cell_fix: float = 0.35,
        k_fix_amb: float = 0.45,
        noise_seed: int | None = None,
        current_bias_a: float = 0.0,
    ):
        self.soc_pct = clamp(initial_soc_pct, 0.0, 100.0)
        self.capacity_ah = max(0.2, capacity_ah * clamp(soh_retention, 0.4, 1.1))
        self.soh_retention = clamp(soh_retention, 0.4, 1.1)
        self.res_growth = 1.0 + 2.5 * (1.0 - min(1.0, self.soh_retention))
        self.r0_ref = r0 * self.res_growth
        self.r1_ref = r1 * self.res_growth
        self.tau1 = tau1
        self.r2_ref = r2 * self.res_growth
        self.tau2 = tau2
        self.v1 = 0.0
        self.v2 = 0.0
        self.t_cell = float(ambient_c)
        self.t_fixture = float(ambient_c)
        self.t_amb = float(ambient_c)
        self.cth_cell = cth_cell
        self.cth_fixture = cth_fixture
        self.k_cell_fix = k_cell_fix
        self.k_fix_amb = k_fix_amb
        self.rng = random.Random(noise_seed) if noise_seed is not None else None
        self.current_bias_a = float(current_bias_a)
        self.sec = 0.0
        self.ah = 0.0
        self.wh = 0.0

    def step(self, current_a: float, dt_s: float = 1.0, t_amb_c: float | None = None) -> dict:
        if t_amb_c is not None:
            self.t_amb = float(t_amb_c)
        scale = arrhenius_scale(self.t_cell)
        r0 = self.r0_ref * scale
        r1 = self.r1_ref * scale
        r2 = self.r2_ref * scale

        a1 = math.exp(-dt_s / self.tau1)
        a2 = math.exp(-dt_s / self.tau2)
        self.v1 = self.v1 * a1 + current_a * r1 * (1.0 - a1)
        self.v2 = self.v2 * a2 + current_a * r2 * (1.0 - a2)
        self.soc_pct = clamp(self.soc_pct - (current_a * (dt_s / 3600.0) / self.capacity_ah) * 100.0, 0.0, 100.0)
        ocv = ocv_from_soc_pct(self.soc_pct)
        v_true = ocv - current_a * r0 - self.v1 - self.v2

        # 2-node thermal energy balance: irreversible Joule + polarization heat + linearized entropic term
        q_irr = (current_a * current_a) * r0 + max(0.0, current_a * (self.v1 + self.v2))
        dudt = -0.00022 if self.soc_pct < 35.0 else 0.00012
        q_rev = -current_a * (self.t_cell + 273.15) * dudt
        q_cf = self.k_cell_fix * (self.t_cell - self.t_fixture)
        q_fa = self.k_fix_amb * (self.t_fixture - self.t_amb)
        self.t_cell += ((q_irr + q_rev - q_cf) / self.cth_cell) * dt_s
        self.t_fixture += ((q_cf - q_fa) / self.cth_fixture) * dt_s

        self.sec += dt_s
        self.ah += current_a * (dt_s / 3600.0)
        self.wh += v_true * current_a * (dt_s / 3600.0)

        v_meas = v_true
        i_meas = current_a + self.current_bias_a
        tc_meas = self.t_cell
        ta_meas = self.t_amb
        if self.rng is not None:
            v_meas = quantize_ina219_bus(v_true + self.rng.gauss(0.0, 0.0025))
            i_meas = quantize_ina219_amps(current_a + self.current_bias_a + self.rng.gauss(0.0, 0.0015))
            tc_meas = quantize_ds18b20(self.t_cell + self.rng.gauss(0.0, 0.04))
            ta_meas = quantize_ds18b20(self.t_amb + self.rng.gauss(0.0, 0.04))

        return dict(
            sec=round(self.sec, 3),
            soc_true=round(self.soc_pct, 4),
            v_true=round(v_true, 5),
            v_meas=round(v_meas, 5),
            i_true=round(current_a, 5),
            i_meas=round(i_meas, 5),
            v1=round(self.v1, 5),
            v2=round(self.v2, 5),
            tc_true=round(self.t_cell, 3),
            tc_meas=round(tc_meas, 4),
            ta_meas=round(ta_meas, 4),
            r0_eff=round(r0, 5),
            q_heat_w=round(q_irr + q_rev, 5),
        )


def check_pybamm_available() -> dict:
    """Optional host-only PyBaMM check without pulling heavy dependencies into runtime."""
    try:
        import pybamm  # type: ignore
        return {'available': True, 'version': getattr(pybamm, '__version__', 'unknown')}
    except ImportError:
        return {
            'available': False,
            'role': 'offline_reference_only',
            'note': 'PyBaMM is optional for offline SPMe/HPPC parameter identification; interactive & desktop execution use the built-in 2-RC + 2-node thermal digital twin.',
        }
