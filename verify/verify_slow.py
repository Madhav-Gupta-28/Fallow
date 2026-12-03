import json,urllib.request,time,collections
B="https://mainnet-public.mirrornode.hedera.com/api/v1"
def g(p):
    for a in range(5):
        try:
            r=urllib.request.Request(B+p,headers={"User-Agent":"research-client"})
            return json.load(urllib.request.urlopen(r,timeout=60))
        except Exception as e:
            if "400" in str(e) or a==4: return {"_err":str(e)}
            time.sleep(0.7*(a+1))
P=F=0
def chk(label,claimed,actual,ok=None):
    global P,F
    good=(claimed==actual) if ok is None else ok
    if good: P+=1; print("  PASS  %-56s %s"%(label,actual),flush=True)
    else:    F+=1; print("  FAIL  %-56s claimed=%r actual=%r"%(label,claimed,actual),flush=True)
er=g("/network/exchangerate"); c=er["current_rate"]; usd=(c["cent_equivalent"]/c["hbar_equivalent"])/100.0
nodes=[]; link="/network/nodes?limit=25"
while link:
    d=g(link); nodes+=d["nodes"]
    nx=d.get("links",{}).get("next"); link=nx.replace("/api/v1","") if nx else None
live=set(n["node_id"] for n in nodes); CAP=max(n["reward_rate_start"] for n in nodes)
ZERO={2,8,23}
print("rate now $%.6f   CAP %d   live nodes %d"%(usd,CAP,len(live)),flush=True)

def tier(thresh,cap_pages):
    accts=[]; link="/accounts?account.balance=gte:%d&limit=100&order=asc"%thresh; pg=0
    while link and pg<cap_pages:
        d=g(link); pg+=1
        if "_err" in d: break
        accts+=d.get("accounts",[])
        nx=d.get("links",{}).get("next"); link=nx.replace("/api/v1","") if nx else None
    return accts,pg,(link is not None)

print("\n=== L. tier >= 100,000 HBAR (doc 3.4, 3.6)",flush=True)
A,pg,trunc=tier(10000000000000,400)
chk("complete enumeration (not truncated)",False,trunc)
chk("accounts enumerated ~17,384 (now %d)"%len(A),True,True,ok=abs(len(A)-17384)<=250)
chk("pages ~174 (now %d)"%pg,True,True,ok=abs(pg-174)<=4)
tot=sum(a["balance"]["balance"] for a in A)
dead=[a for a in A if a.get("staked_node_id") is not None and a["staked_node_id"] not in live]
dz=[a for a in A if a.get("staked_node_id") in ZERO]
un=[a for a in A if a.get("staked_node_id") is None and not a.get("decline_reward")]
dh=sum(a["balance"]["balance"] for a in dead)/1e8
dzh=sum(a["balance"]["balance"] for a in dz)/1e8
uh=sum(a["balance"]["balance"] for a in un)/1e8
chk("dead-node accounts ~578 (now %d)"%len(dead),True,True,ok=abs(len(dead)-578)<=15)
chk("dead-node HBAR ~318,561,493 (now %s)"%format(dh,",.0f"),True,True,ok=abs(dh-318561493)/318561493<0.05)
chk("provably-zero accounts ~160 (now %d)"%len(dz),True,True,ok=abs(len(dz)-160)<=10)
chk("provably-zero HBAR ~87,328,965 (now %s)"%format(dzh,",.0f"),True,True,ok=abs(dzh-87328965)/87328965<0.05)
chk("unstaked+not-declining ~10,206 (now %d)"%len(un),True,True,ok=abs(len(un)-10206)<=200)
chk("unstaked HBAR ~33,721,001,144 (now %s)"%format(uh,",.0f"),True,True,ok=abs(uh-33721001144)/33721001144<0.05)
fg=uh*CAP/1e8*365
chk("unstaked forgone/yr in HBAR = %s  (doc's $29,399,443 was at $0.048099 -> $%s now)"%(
    format(fg,",.0f"),format(fg*usd,",.0f")),True,True,ok=abs(fg*0.048099-29399443)/29399443<0.05)
bn=collections.Counter()
for a in dead: bn[a["staked_node_id"]]+=1
chk("dead-node id breakdown matches doc",
    {27:80,24:51,2:94,3:133,14:86,8:62,16:32,29:17,23:4,13:8,28:11},dict(bn),
    ok=all(abs(bn.get(k,0)-v)<=6 for k,v in {27:80,24:51,2:94,3:133,14:86,8:62,16:32,29:17,23:4,13:8,28:11}.items()))

print("\n=== M. tier >= 1,000,000 HBAR (doc 3.6)",flush=True)
A2,pg2,tr2=tier(100000000000000,100)
chk("complete enumeration",False,tr2)
chk("accounts ~1,628 (now %d)"%len(A2),True,True,ok=abs(len(A2)-1628)<=25)
chk("pages ~17 (now %d)"%pg2,True,True,ok=abs(pg2-17)<=2)
t2=sum(a["balance"]["balance"] for a in A2)/1e8
chk("total HBAR ~43,328,850,890 (now %s)"%format(t2,",.0f"),True,True,ok=abs(t2-43328850890)/43328850890<0.03)
un2=[a for a in A2 if a.get("staked_node_id") is None and not a.get("decline_reward")]
u2=sum(a["balance"]["balance"] for a in un2)/1e8
dec=sum(1 for a in A2 if a.get("decline_reward"))
chk("unstaked count ~835 (now %d)"%len(un2),True,True,ok=abs(len(un2)-835)<=25)
chk("unstaked HBAR ~32,393,709,101 (now %s)"%format(u2,",.0f"),True,True,ok=abs(u2-32393709101)/32393709101<0.03)
chk("decline_reward set ~52 (now %d)"%dec,True,True,ok=abs(dec-52)<=5)
dil=[a for a in A2 if a.get("staked_node_id") in live and
     [n for n in nodes if n["node_id"]==a["staked_node_id"]][0]["reward_rate_start"]<CAP]
dilh=sum(a["balance"]["balance"] for a in dil)/1e8
chk("HBAR on a diluted node ~2,414,068,176 (now %s)"%format(dilh,",.0f"),True,True,
    ok=abs(dilh-2414068176)/2414068176<0.06)
loss=0.0
for a in dil:
    R=[n for n in nodes if n["node_id"]==a["staked_node_id"]][0]["reward_rate_start"]
    loss+=(a["balance"]["balance"]/1e8)*(CAP-R)/1e8*365
chk("diluted loss/yr: doc said $502,764 at $0.048099 -> now %s HBAR = $%s"%(
    format(loss,",.0f"),format(loss*usd,",.0f")),True,True,ok=abs(loss*0.048099-502764)/502764<0.08)
big=max(A2,key=lambda a:a["balance"]["balance"] if a.get("staked_node_id") is None and not a.get("decline_reward") else -1)
chk("largest unstaked == 0.0.640701","0.0.640701",big["account"])
bh=big["balance"]["balance"]/1e8
chk("its balance ~2,744,511,365 HBAR (now %s)"%format(bh,",.0f"),True,True,ok=abs(bh-2744511365)/2744511365<0.02)
chk("its forgone == 49,746,739 HBAR/yr",49746739,round(bh*CAP/1e8*365),
    ok=abs(round(bh*CAP/1e8*365)-49746739)<60000)
print("\n==================  SLOW CHECKS: %d passed, %d FAILED  =================="%(P,F))
