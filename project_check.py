"""An isolated, repeatable classroom run. Never opens a port or a run database."""
from simulator import Simulator


def project_check(forest):
    rig = Simulator(80)
    rig.action('arm')

    def mean_watts(mode):
        start = rig.wh
        for _ in range(10):
            if rig.latest["mode"] != mode:
                return None
            rig.tick()
        return round((rig.wh - start) * 360, 4)

    normal = mean_watts('NORMAL')
    rig.action('mode', 'ECO')
    eco = mean_watts('ECO')
    reduced = rig.outputs() == (True, False)
    rig.action('mode', 'NORMAL')
    rig.action('fault', 'heat')
    start = rig.sec
    alert = limited = cutoff = None
    for _ in range(35):
        prev = rig.latest
        rig.tick()
        sample = rig.latest
        advice = forest.advise(prev, sample)
        elapsed = rig.sec - start
        if alert is None and advice and advice['votes'] > advice['trees']/2:
            alert = elapsed
        if limited is None and sample['mode'] == 'LIMITED' and rig.outputs() == (True, False):
            limited = elapsed
        if rig.state == 'FAULT' and rig.reason == 'Temperature limit' and not any(rig.outputs()):
            cutoff = elapsed
            break

    rig.action('restore')
    latched = rig.state == 'FAULT' and not any(rig.outputs())
    rig.action('arm')
    ready = rig.state == 'READY' and not any(rig.outputs())
    rig.action('arm')
    restart = ready and rig.outputs() == (True, True)
    passed = bool(normal and eco and eco < normal and reduced and alert and limited
                  and cutoff and alert < limited < cutoff and latched and restart)
    return dict(normal=normal, eco=eco, reduced=reduced, alert=alert, limited=limited,
                cutoff=cutoff, latched=latched, restart=restart, passed=passed)
