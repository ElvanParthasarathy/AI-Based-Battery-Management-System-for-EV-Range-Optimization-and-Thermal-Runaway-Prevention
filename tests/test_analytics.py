"""Tests for EKF SoC, internal resistance, honest SoH/RUL, sensor failures, thermal risk, and range math."""
import json
import unittest

import ai_benchmark
import analytics
import ev_range
import hardware
from lab import Lab
from simulator import Simulator
from twin import BatteryDigitalTwin


class AnalyticsAndTelemetryTests(unittest.TestCase):
    def _hw_frame(self, **overrides):
        base = dict(
            schema=1,
            source='hardware',
            seq=1,
            ms=1000,
            valid=True,
            state='MONITOR',
            reason='',
            eco=False,
            warn=False,
            motor_a=False,
            motor_b=False,
            ina_ok=True,
            cell_ok=True,
            air_ok=True,
            dt_ms=1000,
            jitter_ms=1,
            ai_ver='rf-100-v1',
            ai_valid=True,
            ai_votes=2,
            ai_trees=100,
            ai_us=14,
            ai_risk=0,
            ai_streak=0,
            slope=0.01,
            free_heap=340000,
            v=3.948,
            i=0.180,
            tc=29.0,
            ta=27.0,
            ah=0.0005,
            wh=0.0020,
            bus=3.930,
            shunt_mV=18.0,
            soc_ekf=79.95,
            soc_conf=67.0,
            ekf_p=8.0,
        )
        base.update(overrides)
        return json.dumps(base)

    def test_sensor_failures_missing_ina_and_stale_suspend_ai(self):
        # 85 C DS18B20 power-on reset sentinel and -127 C disconnected probe must be rejected when marked valid
        with self.assertRaises(ValueError):
            hardware.decode(self._hw_frame(tc=85.0))
        with self.assertRaises(ValueError):
            hardware.decode(self._hw_frame(ta=-127.0))
        # Inconsistent INA219 bus + shunt voltage mismatch rejected
        with self.assertRaises(ValueError):
            hardware.decode(self._hw_frame(v=4.20))

        # Valid fault notification (missing INA219) suspends AI and clears measurements cleanly
        bad_ina = hardware.decode(
            self._hw_frame(
                valid=False,
                state='FAULT',
                reason='INA219 unavailable',
                ina_ok=False,
                ai_valid=True,  # even if wire claimed true, decode enforces invalidation on !valid
                ai_votes=99,
            )
        )
        self.assertFalse(bad_ina['valid'])
        self.assertIsNone(bad_ina['v'])
        self.assertIsNone(bad_ina['soc_ekf'])
        self.assertFalse(bad_ina['diag']['ina_ok'])
        self.assertFalse(bad_ina['hw_ai']['valid'])
        self.assertEqual(bad_ina['hw_ai']['votes'], 0)

    def test_ekf_soc_estimation_tracks_coulomb_discharge_and_ocv_recovery(self):
        ekf = analytics.ScalarSocEkf()
        # Initial OCV ~3.948 V with 0.18 A * 0.11 ohm sag => v = 3.9282 V => ~80% SoC
        soc0, conf0 = ekf.update(3.9282, 0.18, True, 1000, False)
        self.assertIsNotNone(soc0)
        self.assertGreater(soc0, 75.0)
        self.assertLess(soc0, 85.0)
        self.assertGreater(conf0, 40.0)
        self.assertLess(conf0, 70.0)

        prev_soc = soc0
        for _ in range(10):
            soc_k, conf_k = ekf.update(3.9282, 0.18, True, 1000, False)
            self.assertLessEqual(soc_k, prev_soc + 0.05)
            prev_soc = soc_k
        # Confidence increases or stays bounded above initial loaded uncertainty
        self.assertGreaterEqual(conf_k, conf0)

        # Invalid reading suspends confidence cleanly without erasing EKF state
        bad_soc, bad_conf = ekf.update(None, None, False, 1000, True)
        self.assertIsNone(bad_soc)
        self.assertEqual(bad_conf, 0.0)

    def test_step_internal_resistance_and_honest_soh_isolation(self):
        rig = Simulator(80)
        history = [dict(rig.latest)]
        rig.action('arm')
        history.append(dict(rig.latest))
        rig.tick()
        history.append(dict(rig.latest))
        rig.action('mode', 'ECO')
        history.append(dict(rig.latest))

        # No current step in single frame -> insufficient_delta
        self.assertEqual(analytics.estimate_step_resistance(history[:1])['status'], 'insufficient_delta')
        # Valid motor step transitions in simulator -> measures ~0.11 ohm model resistance
        r_res = analytics.estimate_step_resistance(history)
        self.assertEqual(r_res['status'], 'measured_step')
        self.assertIsNotNone(r_res['r_int_ohm'])
        self.assertAlmostEqual(r_res['r_int_ohm'], 0.11, delta=0.03)

        lab = Lab(':memory:')
        try:
            for _ in range(4):
                lab.sim.tick()
                lab.sync()
            state_sim = lab.state()
            self.assertEqual(state_sim['batteryAnalytics']['source'], 'synthetic')
            self.assertEqual(state_sim['batteryAnalytics']['sohStatus'], 'insufficient_data')
            self.assertIsNone(state_sim['batteryAnalytics']['sohPct'])
            self.assertIsNone(state_sim['batteryAnalytics']['rulCycles'])

            # Switching to hardware must NOT leak synthetic cycles/Ah into hardware analytics
            lab.new_run('hardware')
            state_hw = lab.state()
            self.assertEqual(state_hw['batteryAnalytics']['source'], 'hardware')
            self.assertEqual(state_hw['batteryAnalytics']['cumulativeAh'], 0.0)
            self.assertEqual(state_hw['batteryAnalytics']['sohStatus'], 'insufficient_data')
            self.assertIsNone(state_hw['batteryAnalytics']['sohPct'])
        finally:
            lab.close()

    def test_thermal_risk_explanation_and_range_separation(self):
        prev = {'valid': True, 'ms': 1000, 'tc': 29.0, 'ta': 27.0, 'v': 3.92, 'i': 0.25, 'w': 0.98, 'seq': 1}
        cur = {'valid': True, 'ms': 2000, 'tc': 29.8, 'ta': 27.0, 'v': 3.92, 'i': 0.25, 'w': 0.98, 'seq': 2,
               'hw_ai': {'valid': True, 'votes': 98, 'trees': 100, 'us': 14, 'risk': 2, 'streak': 1, 'slope': 0.8}}
        tr = analytics.explain_thermal_risk(prev, cur, None)
        self.assertTrue(tr['advisoryOnly'])
        self.assertEqual(tr['level'], 'ELEVATED')
        self.assertIsNotNone(tr['tteCutoffS'])
        self.assertGreater(tr['tteCutoffS'], 0.0)

        inv_tr = analytics.explain_thermal_risk(prev, {'valid': False}, None)
        self.assertEqual(inv_tr['level'], 'INVALID')
        self.assertIsNone(inv_tr['tteCutoffS'])

        totals = {'NORMAL': {'seconds': 10, 'wh': 0.005}, 'ECO': {'seconds': 10, 'wh': 0.0025}, 'LIMITED': {'seconds': 0, 'wh': 0.0}}
        rng = analytics.compute_range_analytics(totals, {'valid': True, 'soc_ekf': 80.0, 'w': 1.0}, 80.0)
        self.assertEqual(rng['modelScope'], 'single_cell_bench_measured')
        self.assertAlmostEqual(rng['energySavingsPct'], 50.0, delta=0.1)
        self.assertIsNotNone(rng['estRuntimeMinActive'])
        self.assertIn('evPhysics', rng)
        self.assertEqual(rng['evPhysics']['scope'], 'projected_ev_vehicle_physics')

    def test_hardware_crc8_verification_and_phase2_diagnostics(self):
        payload_no_crc = self._hw_frame(
            fw_ver='2.0.0', cal_ok=True, ina_ovf=False,
            nvs_ok=True, nvs_boots=3, nvs_faults=1,
            cum_ah=0.0125, ekf_bias=4.5, largest_blk=110000,
        )
        # Backward compatibility when crc8 is absent
        legacy = hardware.decode(payload_no_crc)
        self.assertIsNone(legacy['diag']['crc_ok'])
        self.assertEqual(legacy['diag']['fw_ver'], '2.0.0')
        self.assertEqual(legacy['diag']['nvs_boots'], 3)
        self.assertAlmostEqual(legacy['ekf_bias'], 4.5)

        # Appending valid CRC-8 matching firmware txBuf framing
        prefix = payload_no_crc[:-1]  # strip trailing '}'
        crc = hardware._crc8(prefix.encode('utf-8'))
        framed = f'{prefix},"crc8":"{crc:02X}"}}'
        ok = hardware.decode(framed)
        self.assertTrue(ok['diag']['crc_ok'])
        self.assertTrue(ok['diag']['cal_ok'])
        self.assertFalse(ok['diag']['ina_ovf'])

        # Single character corruption in payload must raise ValueError on CRC-8 mismatch
        corrupted = framed.replace('3.948', '3.949')
        with self.assertRaises(ValueError):
            hardware.decode(corrupted)

    def test_2rc_digital_twin_ekf_benchmark_and_ev_physics(self):
        import math
        for bias_a in (0.0, 0.02):
            twin = BatteryDigitalTwin(initial_soc_pct=75.0, noise_seed=11, current_bias_a=bias_a)
            ekf1 = analytics.ScalarSocEkf()
            ekf2 = analytics.Ekf2RcBias()
            err1, err2 = [], []
            for sec in range(600):
                i_cmd = 0.28 if (sec % 60) < 35 else 0.02
                st = twin.step(current_a=i_cmd, dt_s=1.0)
                s1, _ = ekf1.update(st['v_meas'], st['i_meas'], True, 1000, False)
                s2, _ = ekf2.update(st['v_meas'], st['i_meas'], True, 1000, False, st['tc_meas'])
                err1.append((s1 - st['soc_true']) ** 2)
                err2.append((s2 - st['soc_true']) ** 2)
            rmse1 = math.sqrt(sum(err1) / len(err1))
            rmse2 = math.sqrt(sum(err2) / len(err2))
            self.assertLess(rmse2, rmse1)

        twin = BatteryDigitalTwin(initial_soc_pct=75.0, noise_seed=7)
        r0 = twin.step(current_a=0.35, dt_s=1.0)
        r1 = twin.step(current_a=0.0, dt_s=1.0)
        self.assertGreater(r1['tc_true'], 24.9)
        self.assertGreater(r1['v_true'], r0['v_true'])  # instantaneous ohmic recovery after load drop

        bench = ai_benchmark.run_ai_benchmarks()
        self.assertEqual(bench['cleanHoldout']['rf_100_persistent']['fp'], 0)
        self.assertLess(
            bench['quantizedNoisyHoldout']['rf_100_persistent']['fp'],
            bench['quantizedNoisyHoldout']['rf_100_v1']['fp'],
        )
        self.assertGreaterEqual(bench['quantizedNoisyHoldout']['rf_100_persistent']['tp'], 100)

        ev = ev_range.compare_drive_cycles(pack_kwh=40.0, soc_pct=80.0, ambient_c=25.0)
        self.assertLess(ev['cycles']['highway']['eco']['whPerKm'], ev['cycles']['highway']['normal']['whPerKm'])
        uphill = ev_range.simulate_drive_cycle('mixed', eco=False, grade_pct=3.0)
        flat = ev_range.simulate_drive_cycle('mixed', eco=False, grade_pct=0.0)
        self.assertGreater(uphill['whPerKm'], flat['whPerKm'])
        cold = ev_range.simulate_drive_cycle('mixed', eco=False, ambient_c=0.0)
        self.assertLess(cold['usableKwh'], flat['usableKwh'])

    def test_usb_uart_port_detection_and_classic_bare_board_decode(self):
        import json as _json
        vid, pid, iface = hardware._infer_port_meta('CP2102 USB to UART', 'VID_10C4&PID_EA60')
        self.assertEqual((vid, pid, iface), ('10C4', 'EA60', 'usb-uart'))

        self.assertEqual(hardware.classify_port('CP2102 USB to UART', 'VID_10C4&PID_EA60'), ('usb', 'CP210x USB-UART', True))
        self.assertEqual(hardware.classify_port('USB-Enhanced-SERIAL CH343', 'VID_1A86&PID_55D3'), ('usb', 'CH343/CH9102 USB-UART', True))
        self.assertEqual(hardware.classify_port('BthModem0', ''), ('bluetooth', 'Bluetooth Serial', False))

        bare_payload = {
            'schema': 1,
            'source': 'hardware',
            'seq': 1,
            'ms': 1250,
            'valid': False,
            'state': 'FAULT',
            'reason': 'INA219 unavailable',
            'eco': False,
            'warn': False,
            'motor_a': False,
            'motor_b': False,
            'board': 'esp32',
            'flash_mb': 4,
            'bare_board': True,
            'oled_ok': False,
            'i2c_devs': [60, 64, 999],
            'ina_ok': False,
            'cell_ok': False,
            'air_ok': False,
            'ai_ver': 'rf-100-v1',
            'ai_valid': False,
        }
        prefix = _json.dumps(bare_payload, separators=(',', ':'))[:-1]
        crc = hardware._crc8(prefix.encode('utf-8'))
        rec = hardware.decode(f'{prefix},"crc8":"{crc:02X}"}}')
        self.assertFalse(rec['valid'])
        for k in ('v', 'i', 'tc', 'ta', 'ah', 'wh', 'w'):
            self.assertIsNone(rec[k])
        self.assertEqual(rec['diag']['board'], 'esp32')
        self.assertEqual(rec['diag']['flash_mb'], 4)
        self.assertIsNone(hardware.decode(_json.dumps(dict(bare_payload, flash_mb=None)))['diag']['flash_mb'])
        self.assertTrue(rec['diag']['bare_board'])
        self.assertFalse(rec['diag']['oled_ok'])
        self.assertEqual(rec['diag']['i2c_devs'], [60, 64])
        self.assertTrue(rec['diag']['crc_ok'])
        self.assertFalse(rec['hw_ai']['valid'])

        with self.assertRaises(ValueError):
            hardware.connect('COM99', baud=12345)


if __name__ == '__main__':
    unittest.main()
