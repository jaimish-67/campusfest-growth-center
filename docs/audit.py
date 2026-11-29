"""Re-compute every 2025 number used in STRATEGY.md from the raw xlsx.
Run:  python3 -I docs/audit.py "/path/to/Attendee Dataset.xlsx"
"""
import sys
import pandas as pd

path = sys.argv[1]
x = pd.read_excel(path, sheet_name=None)
P, C, E, H, R, D, T = (x[k] for k in ['People', 'Check-ins', 'Interest and Engagement',
                                      'Registration History', 'Registrations', 'Daily Marketing', 'Targets'])
ev_start = pd.Timestamp(x['Event'].event_starts_at.iloc[0])

print('== People by type'); print(P.person_type.value_counts().to_dict())
print(pd.crosstab(P.person_type, P.first_touch_source))
ext = set(P.loc[P.person_type == 'external', 'person_id'])
walkin = set(P.loc[P.first_touch_source == 'walk_in', 'person_id'])

print('\n== Check-ins')
print('scans', len(C), C.result.value_counts().to_dict())
adm = C[C.result == 'admitted'].copy()
adm['day'] = pd.to_datetime(adm.occurred_at).dt.date
print('admits', len(adm), '| admits by non-external', (~adm.person_id.isin(ext)).sum(),
      '| distinct non-external admitted', adm.loc[~adm.person_id.isin(ext), 'person_id'].nunique())
ae = adm[adm.person_id.isin(ext)]
uv = ae.person_id.nunique()
print('UNIQUE EXTERNAL VISITORS', uv, '| walk-ins', ae.loc[ae.person_id.isin(walkin), 'person_id'].nunique(),
      '| registered', ae.loc[~ae.person_id.isin(walkin), 'person_id'].nunique())
days = ae.groupby('person_id').day.nunique()
print('both-day visitors', (days == 2).sum(), f'share {(days==2).mean():.3f}')
perday = ae.groupby('day').person_id.nunique(); print('unique per day', perday.to_dict(),
      f'peak/unique {perday.max()/uv:.3f}')
pd_counts = ae.groupby(['person_id', 'day']).size()
print('re-entry scans (admits beyond 1st per person-day)', int((pd_counts - 1).sum()),
      '| person-days with re-entry', int((pd_counts > 1).sum()))
print('unattributed check-ins (no campaign)', C.campaign_id.isna().sum())

print('\n== Identified / registrations')
print('identified (external, campaign first touch)', ((P.person_type == 'external') & (P.first_touch_source == 'campaign')).sum())
Re = R[R.person_id.isin(ext)]
print('registrations all', len(R), '| external', len(Re), '| distinct ext people w/ reg', Re.person_id.nunique())

print('\n== Final status (latest history row per registration)')
Hs = H.sort_values(['registration_id', 'effective_at', 'history_id'])
last = Hs.groupby('registration_id').tail(1).set_index('registration_id').status
Re = Re.assign(final=Re.registration_id.map(last))
print(Re.final.value_counts().to_dict())
att_regs = set(adm.registration_id.dropna())
Re = Re.assign(att=Re.registration_id.isin(att_regs))
print(Re.groupby('final').att.agg(['size', 'sum', 'mean']).round(3))
conf = Re[Re.final == 'confirmed']
print('confirmed no-shows', int((~conf.att).sum()))
ever_wait = set(H.loc[H.status == 'waitlisted', 'registration_id'])
print('ever-waitlisted regs', len(ever_wait & set(Re.registration_id)))

print('\n== Channel baseline')
spend = D.groupby('campaign_name').marketing_spend_inr.sum()
ident = P[(P.person_type == 'external') & (P.first_touch_source == 'campaign')].groupby('first_campaign_name').size()
g = Re.groupby('campaign_name').agg(regs=('registration_id', 'size'), attended=('att', 'sum'))
g['spend'] = spend; g['identified'] = ident
g['show'] = g.attended / g.regs; g['rs_reg'] = g.spend / g.regs; g['rs_att'] = g.spend / g.attended
g = g.sort_values('rs_att')
print(g[['spend', 'identified', 'regs', 'attended', 'show', 'rs_reg', 'rs_att']].round(2).to_string())
tot = g[['spend', 'identified', 'regs', 'attended']].sum()
print('TOTAL', tot.to_dict(), f"show {tot.attended/tot.regs:.3f} rs/reg {tot.spend/tot.regs:.1f} rs/att(on uv) {tot.spend/uv:.1f}")
ps = g.loc[['Paid Social', 'Creator Partners']]
print(f"paid+creators share spend {ps.spend.sum()/tot.spend:.3f} share attended {ps.attended.sum()/tot.attended:.3f}")
print('spend by month', D.assign(m=pd.to_datetime(D.activity_date).dt.to_period('M')).groupby('m').marketing_spend_inr.sum().to_dict())

print('\n== Leading signals (external registrations)')
def rate(mask, label):
    s = Re[mask]; print(f'{label}: n={len(s)} show={s.att.mean():.3f}')
for et in ['event_question_submitted', 'nurture_email_clicked', 'nurture_email_opened', 'nurture_email_sent',
           'brochure_download', 'opted_out']:
    ppl = set(E.loc[E.event_type == et, 'person_id'])
    rate(Re.person_id.isin(ppl), f'{et} yes'); rate(~Re.person_id.isin(ppl), f'{et} no')
sent = set(E.loc[E.event_type == 'nurture_email_sent', 'person_id'])
clk = set(E.loc[E.event_type == 'nurture_email_clicked', 'person_id'])
rate(Re.person_id.isin(sent) & Re.person_id.isin(clk), 'emailed & clicked')
rate(Re.person_id.isin(sent) & ~Re.person_id.isin(clk), 'emailed & not clicked')
lead = (ev_start - pd.to_datetime(Re.registered_at)).dt.days
rate(lead > 30, 'registered >30d ahead'); rate(lead <= 30, 'registered <=30d ahead')

print('\n== Weekly registrations (all 2,840 and external), weeks starting Monday')
wk = pd.to_datetime(R.registered_at).dt.to_period('W-SUN').dt.start_time.dt.date
wke = pd.to_datetime(Re.registered_at).dt.to_period('W-SUN').dt.start_time.dt.date
print(pd.DataFrame({'all': wk.value_counts().sort_index(), 'external': wke.value_counts().sort_index()}).to_string())

print('\n== Targets'); print(T.to_string())
