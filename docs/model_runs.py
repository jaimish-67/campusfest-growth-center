"""Bridge, allocation, capacity and sensitivity tables for STRATEGY.md.
Same maths as ../model.py (kept self-contained so it runs with python3 -I).
Run:  python3 -I docs/model_runs.py
"""
base25 = {  # channel: (spend 2025 Rs, registered attendees 2025)  -- from docs/audit.py
    'College Partnerships': (31000, 385), 'Student Referrals': (19000, 275), 'Campus Ambassadors': (42000, 390),
    'Community Groups': (16000, 165), 'Organic Search': (14000, 195), 'Paid Social': (93000, 340),
    'Creator Partners': (59000, 175)}
PAID = ('Paid Social', 'Creator Partners')
WALKINS, UV25, CONF_SHOW, PEAK_SHARE, CAP = 125, 2050, 77, 1430 / 2050, 3000
alloc = {'College Partnerships': 85000, 'Student Referrals': 45000, 'Campus Ambassadors': 55000,
         'Community Groups': 20000, 'Organic Search': 15000, 'Paid Social': 30000, 'Creator Partners': 15000}
other = {'Show-up Rescue': 20000, 'Sponsor co-promotion': 5000, 'Reserve for winners': 10000}
assert sum(alloc.values()) + sum(other.values()) == 300000


def run(e_partner=0.8, e_paid=0.7, lift_pp=6, wait=60, sponsors=3, regs_per=40, reserve_cpa=None):
    ch = {c: a0 * (alloc[c] / s0) ** (e_paid if c in PAID else e_partner) for c, (s0, a0) in base25.items()}
    mix = sum(ch.values())
    show = mix * lift_pp / CONF_SHOW
    spons = sponsors * regs_per * CONF_SHOW / 100
    res = 10000 / reserve_cpa if reserve_cpa else 0
    return dict(ch=ch, mix=mix, show=show, wait=wait, spons=spons, res=res,
                total=mix + WALKINS + show + wait + spons + res)


B = run()
S = run(e_partner=1.0, lift_pp=10, wait=70, sponsors=8, regs_per=60, reserve_cpa=90)

print('## Allocation (base / stretch attendees)')
print('| Channel | Spend 25 | Spend 26 | x | e | Att 25 | Base 26 | Delta | Stretch 26 | Rs/extra att (base) |')
for c, (s0, a0) in base25.items():
    e = 0.7 if c in PAID else 0.8
    b, s = B['ch'][c], S['ch'][c]
    d = b - a0
    rpe = (alloc[c] - s0) / d if d > 0 else float('nan')
    print(f'| {c} | {s0} | {alloc[c]} | {alloc[c]/s0:.2f} | {e} | {a0} | {b:.0f} | {d:+.0f} | {s:.0f} | {rpe:.0f} |')
print('mix base', round(B['mix']), 'stretch', round(S['mix']))

for name, r in [('BASE', B), ('STRETCH', S)]:
    print(f"\n## {name}: 2050 -> realloc {r['mix']+WALKINS:.0f} ({r['mix']+WALKINS-UV25:+.0f}) -> show {r['show']:+.0f} "
          f"-> wait {r['wait']:+.0f} -> sponsor {r['spons']:+.0f} -> reserve {r['res']:+.0f} = {r['total']:.0f} "
          f"| x{r['total']/UV25:.2f} | Rs{300000/r['total']:.0f}/att | peak day {r['total']*PEAK_SHARE:.0f} "
          f"({r['total']*PEAK_SHARE/CAP:.0%} of cap) | at SPEC 0.68: {r['total']*0.68:.0f}")
print(f'\nunique visitors at which peak day hits cap: {CAP/PEAK_SHARE:.0f}; 4,500 -> peak {4500*PEAK_SHARE:.0f}')

print('\n## Sensitivity: partner elasticity x show-up lift (other levers at base)')
print('| e \\ lift | 3pp | 6pp | 10pp |')
for e in (0.6, 0.8, 1.0):
    print(f'| {e} | ' + ' | '.join(f"{run(e_partner=e, lift_pp=l)['total']:.0f}" for l in (3, 6, 10)) + ' |')

print('\n## One-at-a-time (base otherwise)')
for lab, kw in [('paid e 0.5', dict(e_paid=0.5)), ('paid e 0.9', dict(e_paid=0.9)),
                ('no waitlist recovery', dict(wait=0)), ('no sponsor regs', dict(sponsors=0)),
                ('8 sponsors x 60', dict(sponsors=8, regs_per=60)), ('show-up lift 0', dict(lift_pp=0)),
                ('partner e 0.5', dict(e_partner=0.5))]:
    t = run(**kw)['total']
    print(f'{lab}: {t:.0f} ({t-B["total"]:+.0f})')
