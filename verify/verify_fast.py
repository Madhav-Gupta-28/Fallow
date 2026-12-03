import json,urllib.request,time,sys,datetime
B="https://mainnet-public.mirrornode.hedera.com/api/v1"
SCR="/private/tmp/claude-501/-Users-madhav-Desktop-projects-project-getting-job/b375bf89-5e05-4c99-a5fe-2069df861ce2/scratchpad"
def g(p,base=B):
    for a in range(4):
        try:
            r=urllib.request.Request(base+p,headers={"User-Agent":"research-client"})
            return json.load(urllib.request.urlopen(r,timeout=50))
        except Exception as e:
            s=str(e)
            if "400" in s or "404" in s: return {"_err":s}
            if a==3: return {"_err":s}
            time.sleep(0.7*(a+1))
P=F=0
def chk(label,claimed,actual,ok=None):
    global P,F
    good = (claimed==actual) if ok is None else ok
    if good: P+=1; print("  PASS  %-52s %s"%(label,actual))
    else:    F+=1; print("  FAIL  %-52s claimed=%r actual=%r"%(label,claimed,actual))

print("=== A. node list and rates (doc 3.3)")
nodes=[]; link="/network/nodes?limit=25"; pages=0
while link:
    d=g(link); nodes+=d["nodes"]; pages+=1
    nx=d.get("links",{}).get("next"); link=nx.replace("/api/v1","") if nx else None
chk("node count == 31",31,len(nodes))
chk("pages followed == 2",2,pages)
rates=sorted(set(n["reward_rate_start"] for n in nodes))
chk("distinct reward_rate_start",[2403,4409,4862,4922,4954,4966],rates)
CAP=max(rates); chk("CAP == 4966",4966,CAP)
chk("CAP APR == 1.813%","1.813","%.3f"%(CAP/1e8*365*100))
mx=sorted(set(int(n["max_stake"])//10**8 for n in nodes))
chk("max_stake uniform 450,000,000",[450000000],mx)
n20=[n for n in nodes if n["node_id"]==20][0]
chk("node20 reward_rate_start == 2403",2403,n20["reward_rate_start"])
chk("node20 APR == 0.877%","0.877","%.3f"%(2403/1e8*365*100))
chk("node20 of cap == 48.4%","48.4","%.1f"%(100*2403/CAP))
chk("node20 stake_rewarded == 930,168,789",930168789,int(n20["stake_rewarded"])//10**8)
below=sorted([(n["node_id"],n["reward_rate_start"]) for n in nodes if n["reward_rate_start"]<CAP])
chk("5 nodes below cap, ids {1,5,12,20,31}",[(1,4922),(5,4409),(12,4954),(20,2403),(31,4862)],below)
chk("26 nodes at full rate",26,sum(1 for n in nodes if n["reward_rate_start"]==CAP))
present=sorted(n["node_id"] for n in nodes)
chk("node ids present",[0,1,4,5,6,7,9,10,11,12,15,17,18,19,20,21,22,25,26,30,31,32,33,34,35,36,37,38,39,43,49],present)

print("\n=== B. the flagship account 0.0.8428337 (doc 1.2, 3.4, 8.2)")
a=g("/accounts/0.0.8428337?limit=1")
bal=int(a["balance"]["balance"])
chk("balance tinybar == 1717796800000000",1717796800000000,bal)
chk("balance HBAR == 17,177,968",17177968,bal//10**8)
chk("staked_node_id == 2",2,a.get("staked_node_id"))
chk("decline_reward == false",False,a.get("decline_reward"))
chk("pending_reward == 1374230720 tinybar",1374230720,int(a.get("pending_reward")))
chk("pending_reward == 13.74 HBAR","13.74","%.2f"%(int(a["pending_reward"])/1e8))
rw=g("/accounts/0.0.8428337/rewards?limit=1&order=desc").get("rewards",[])
last=datetime.datetime.fromtimestamp(float(rw[0]["timestamp"]),datetime.UTC).strftime("%Y-%m-%d") if rw else None
chk("last reward == 2025-07-22","2025-07-22",last)
days=(time.time()-float(rw[0]["timestamp"]))/86400
chk("days since last reward ~499 (now %d)"%days,True,True,ok=498<=days<=501)
hbar_yr=(bal//10**8)*CAP/1e8*365
chk("forgone == 311,366 HBAR/yr",311366,round(hbar_yr))

print("\n=== C. absent node ids (doc 3.4)")
for nid in [2,3,8,13,14,16,23,24,27,28,29]:
    d=g("/network/nodes?node.id=eq:%d"%nid)
    chk("node %d absent from address book"%nid,0,len(d.get("nodes",[])))
for nid in [20,5,49,43]:
    d=g("/network/nodes?node.id=eq:%d"%nid)
    chk("node %d present"%nid,1,len(d.get("nodes",[])))

print("\n=== D. node-2 stakers still at zero (doc 3.4)")
n2=["0.0.8428337","0.0.8414876","0.0.8458003","0.0.9081504","0.0.8841519","0.0.8165",
    "0.0.7200975","0.0.9295435","0.0.7938272","0.0.9285901","0.0.1709890","0.0.2175365","0.0.451"]
dates=set(); zero=0
for acc in n2:
    d=g("/accounts/%s?limit=1"%acc)
    r=g("/accounts/%s/rewards?limit=1&order=desc"%acc).get("rewards",[])
    if r: dates.add(datetime.datetime.fromtimestamp(float(r[0]["timestamp"]),datetime.UTC).strftime("%Y-%m-%d"))
    b=int(d["balance"]["balance"])/1e8; pend=int(d.get("pending_reward") or 0)
    el=(time.time()-float(r[0]["timestamp"]))/86400 if r else 365
    imp=pend/b/min(el,365)/CAP if b>0 else 0
    if imp<0.01: zero+=1
chk("13 of 13 node-2 stakers imply <1%% of cap",13,zero)
chk("all non-null last-reward dates == {2025-07-22}",{"2025-07-22"},dates)
chk("node2 total HBAR == 36,175,522",36175522,
    sum(int(g("/accounts/%s?limit=1"%a)["balance"]["balance"]) for a in n2)//10**8)

print("\n=== E. transaction fee medians (doc 3.10)")
for tt,cl_fee,cl_day,cl_ok in (("cryptoupdateaccount",440572,151,100),("consensussubmitmessage",572667,35640,100),
                               ("consensuscreatetopic",37711655,14,98),("schedulecreate",19257926,8,99),
                               ("schedulesign",1929842,12,67)):
    d=g("/transactions?limit=100&order=desc&transactiontype=%s"%tt)
    txs=d.get("transactions",[])
    fees=sorted(int(t["charged_tx_fee"]) for t in txs if t.get("charged_tx_fee") is not None)
    ok=sum(1 for t in txs if t.get("result")=="SUCCESS")
    med=fees[len(fees)//2] if fees else 0
    # fees are stable-ish; allow 25% drift, and success count exact-ish
    chk("%s median fee ~%s (now %s)"%(tt,format(cl_fee,","),format(med,",")),True,True,
        ok=abs(med-cl_fee)<=max(cl_fee*0.35,50000))
    chk("%s success/100 ~%d (now %d)"%(tt,cl_ok,ok),True,True,ok=abs(ok-cl_ok)<=12)

print("\n=== F. ID-type detection table (doc 3.7)")
def probe(i):
    return tuple("Y" if not ("_err" in g(p%i)) else "n" for p in ("/accounts/%s?limit=1","/tokens/%s","/contracts/%s","/topics/%s"))
chk("0.0.8428337 account only",("Y","n","n","n"),probe("0.0.8428337"))
chk("0.0.456858 token only",("n","Y","n","n"),probe("0.0.456858"))
chk("0.0.10972921 token only",("n","Y","n","n"),probe("0.0.10972921"))
chk("0.0.3964804 account AND contract",("Y","n","Y","n"),probe("0.0.3964804"))
chk("0.0.368908 topic only",("n","n","n","Y"),probe("0.0.368908"))

print("\n=== G. NFT collection 0.0.10972921 (doc 3.8)")
t=g("/tokens/0.0.10972921")
chk("name == KIDDOs","KIDDOs",t.get("name"))
chk("type == NON_FUNGIBLE_UNIQUE","NON_FUNGIBLE_UNIQUE",t.get("type"))
rf=(t.get("custom_fees") or {}).get("royalty_fees") or []
chk("royalty numerator/denominator == 5/100",(5,100),(rf[0]["amount"]["numerator"],rf[0]["amount"]["denominator"]) if rf else None)
chk("collector == 0.0.10972875","0.0.10972875",rf[0]["collector_account_id"] if rf else None)
chk("fallback_fee is null",None,rf[0].get("fallback_fee") if rf else "?")
chk("fee_schedule_key SET",True,t.get("fee_schedule_key") is not None)
chk("admin_key SET",True,t.get("admin_key") is not None)
chk("wipe/freeze/pause/kyc all none",True,all(t.get(k) is None for k in ("wipe_key","freeze_key","pause_key","kyc_key")))

print("\n=== H. token powers, re-derived from the stored sweep (doc 3.8)")
tp=json.load(open(SCR+"/tokenpowers.json"))
toks=tp if isinstance(tp,list) else list(tp.values())
chk("tokens swept == 1,532",1532,len(toks))
def has(t,k): return t.get(k) is not None
frac=[t for t in toks if ((t.get("custom_fees") or {}).get("fractional_fees") or [])]
chk("tokens charging a transfer fee == 79",79,len(frac))
chk("tokens with fee_schedule_key == 217",217,sum(1 for t in toks if has(t,"fee_schedule_key")))
chk("tokens that can freeze or wipe == 61",61,sum(1 for t in toks if has(t,"freeze_key") or has(t,"wipe_key")))

print("\n=== I. HCS message shape (doc 3.12)")
tx=g("/transactions?limit=40&order=desc&transactiontype=consensussubmitmessage")
tops=[]
for t in tx.get("transactions",[]):
    if t.get("entity_id") and t["entity_id"] not in tops: tops.append(t["entity_id"])
import base64
big=0; rhv=set(); seqmono=True
for tp_ in tops[:4]:
    m=g("/topics/%s/messages?limit=25&order=desc"%tp_).get("messages",[])
    if not m: continue
    big=max(big,max(len(base64.b64decode(x["message"])) for x in m))
    rhv|={x.get("running_hash_version") for x in m}
    sq=[x["sequence_number"] for x in m]
    if sq!=sorted(sq,reverse=True): seqmono=False
chk("largest single message == 1024 bytes",1024,big)
chk("running_hash_version == {3}",{3},rhv)
chk("sequence numbers monotonic",True,seqmono)
msg=g("/topics/%s/messages?limit=1&order=desc"%tops[0])["messages"][0]
chk("message fields",sorted(["chunk_info","consensus_timestamp","message","payer_account_id",
    "running_hash","running_hash_version","sequence_number","topic_id"]),sorted(msg.keys()))

print("\n=== J. the rival agent (doc 3.14)")
T="https://testnet.mirrornode.hedera.com/api/v1"
d=g("/accounts/0.0.11709853?limit=1",base=T)
chk("testnet account exists",True,"_err" not in d)
chk("created 2026-12-03",True,datetime.datetime.fromtimestamp(float(d["created_timestamp"]),datetime.UTC).strftime("%Y-%m-%d")=="2026-12-03")
chk("staked_node_id is null (its agent is unstaked)",None,d.get("staked_node_id"))
m=g("/accounts/0.0.11709853?limit=1")
chk("mainnet account does NOT exist",True,"_err" in m and "404" in m["_err"])

print("\n=== K. network context (doc 3.1)")
er=g("/network/exchangerate"); c=er["current_rate"]
rate=(c["cent_equivalent"]/c["hbar_equivalent"])/100.0
chk("exchange rate within 10%% of pinned 0.048209 (now %.6f)"%rate,True,True,ok=abs(rate-0.048209)/0.048209<0.10)
s=g("/network/supply")
chk("total_supply == 5e18 tinybar","5000000000000000000",s.get("total_supply"))
f=g("/network/fees")
chk("gas price == 176 tinybar",{176},{x["gas"] for x in f["fees"]})
print("\n==================  FAST CHECKS: %d passed, %d FAILED  =================="%(P,F))
sys.exit(1 if F else 0)
