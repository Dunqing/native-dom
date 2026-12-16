import sys,re
src,dst,*names=sys.argv[1:]
s=open(src).read()
s=re.sub(r'from "\./', 'from "../%s/' % src.split('/')[-2], s)
first_import_end=s.index('\n', s.index('from "vitest/browser"'))
s=s[:first_import_end+1]+'import { startLog } from "./log";\n'+s[first_import_end+1:]
for n in names:
    head='it("%s", async () => {' % n
    i=s.index(head)
    j=s.index('\n});', i)
    body=s[i+len(head):j]
    s=s[:i]+head+'\n\tconst __l = startLog();\n\ttry {'+body+'\n\tawait __l.done("PASS %s");\n\t} catch (e) { await __l.done("FAIL %s " + String(e).slice(0, 200)); throw e; }'%(n[:40],n[:40])+s[j:]
open(dst,'w').write(s)
