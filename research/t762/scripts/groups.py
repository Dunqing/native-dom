import json,collections,sys
S='/tmp/claude-0/s/996126189626/scratchpad/'
rows=json.load(open(sys.argv[1]))
m=json.load(open('/home/user/native-dom/tests/compat/wpt/manifest.json'))
groups={
 'A_dom':['dom/'],
 'B_parsing':['html/syntax','domparsing','shadow-dom/'],
 'C_forms':['html/semantics/forms'],
 'D_meta_browsers':['html/semantics/document-metadata','html/browsers/the-window-object','intersection-observer','resize-observer','screen-orientation'],
 'E_focus_selection':['html/interaction','selection'],
 'F_css_ce':['css/','custom-elements'],
}
import os
os.makedirs(S+'groups',exist_ok=True)
for g,pres in groups.items():
    rs=[r for r in rows if any(r['file'].startswith(p) for p in pres)]
    nonrg=[r for r in rs if r['cls']!='real-gap']
    rg=[r for r in rs if r['cls']=='real-gap']
    gaps=[e for e in m['realGaps'] if any(e['file'].startswith(p) for p in pres)]
    json.dump({'rule_failures':nonrg,'realgap_failures':rg,'realGaps_entries':gaps},open(S+f'groups/{g}.json','w'),indent=0)
    c=collections.Counter(r['cls'] for r in nonrg)
    print(g,dict(c),'rule files',len({r['file'] for r in nonrg}),'rg entries',len(gaps),'rg failures',len(rg))
