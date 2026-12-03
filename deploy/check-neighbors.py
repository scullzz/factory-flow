#!/usr/bin/env python3
"""Read-only baseline of existing Docker processes and Nginx virtual hosts."""
import concurrent.futures,json,re,subprocess,sys
from pathlib import Path
root=Path('/home/mono/xoja-factory/deploy')
containers=[]
for cid in subprocess.check_output(['docker','ps','-q'],text=True).split():
 c=json.loads(subprocess.check_output(['docker','inspect',cid],text=True))[0]
 if c['Name'].lstrip('/').startswith('xoja-factory-'):continue
 containers.append({'id':c['Id'],'name':c['Name'],'started':c['State']['StartedAt'],'status':c['State']['Status'],'health':c['State'].get('Health',{}).get('Status'),'restarts':c['RestartCount']})
domains=set()
for p in Path('/etc/nginx/sites-enabled').iterdir():
 if p.name=='xoja-factory.uz':continue
 for line in p.read_text().splitlines():
  if line.lstrip().startswith('#'):continue
  for names in re.findall(r'\bserver_name\s+([^;]+);',line):
   for name in names.split():
    if re.match(r'^[a-zA-Z0-9.-]+\.[a-zA-Z]+$',name):domains.add(name)
def status(host):
 p=subprocess.run(['curl','-k','-s','-o','/dev/null','-w','%{http_code}','--max-time','8','--resolve',host+':443:127.0.0.1','https://'+host+'/'],capture_output=True,text=True)
 return host,p.stdout
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:responses=dict(pool.map(status,sorted(domains)))
result={'containers':sorted(containers,key=lambda c:c['name']),'http':responses}
if len(sys.argv)>1 and sys.argv[1]=='before':
 (root/'neighbors-before.json').write_text(json.dumps(result,indent=2));print(json.dumps(result,indent=2))
else:
 before=json.loads((root/'neighbors-before.json').read_text());(root/'neighbors-after.json').write_text(json.dumps(result,indent=2));
 problems=[]
 for c in before['containers']:
  now=next((x for x in result['containers'] if x['name']==c['name']),None)
  if now!=c:problems.append({'containerBefore':c,'containerAfter':now})
 for host,old in before['http'].items():
  new=result['http'].get(host)
  if new!=old:problems.append({'domain':host,'before':old,'after':new})
 print(json.dumps({'existingContainers':len(result['containers']),'existingDomains':len(result['http']),'changes':problems},indent=2));sys.exit(bool(problems))
