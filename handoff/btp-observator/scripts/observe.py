"""BTP Observator 2.1 — comparaison locale de tarifs HT en euros."""
from decimal import getcontext, Decimal as D, ROUND_HALF_UP, ROUND_CEILING
from datetime import date
import sys, json
getcontext().prec=60

def num(x):
    if isinstance(x,bool) or x is None:
        raise ValueError("nombre manquant")
    n=D(str(x).replace(',','.'))
    if not n.is_finite() or not 0 <= n <= D('1e10') or n.as_tuple().exponent < -6:
        raise ValueError("nombre hors plage")
    return n

def money(n):
    return n.quantize(D('0.01'),rounding=ROUND_HALF_UP)

def compare(data):
    q=data['request']
    day=date.fromisoformat(q['as_of'])
    deadline=date.fromisoformat(q['needed_by'])
    qty=num(q['quantity'])
    threshold=num(q.get('alert_pct',5))
    keys=('org','site','spec','unit','terms')
    if not qty or day>deadline or any(not str(q.get(k) or '').strip() for k in keys):
        raise ValueError("besoin incomplet")
    history,excluded,seen={},[],set()
    for r in data['records']:
        if r['org']!=q['org']:
            raise ValueError("entreprises mélangées")
        ref=r['source']
        if not ref or ref in seen or not r['supplier']:
            raise ValueError("source absente ou répétée, ou fournisseur absent")
        seen.add(ref)
        d=date.fromisoformat(r['date'])
        if d>day:
            continue
        if any(r.get(k)!=q[k] for k in keys) or r.get('currency')!='EUR' or r.get('basis')!='HT' or r.get('approved') is not True:
            excluded.append([ref,'périmètre ou validation incompatible'])
            continue
        pack,price,discount,freight,fees,minimum=map(lambda k:num(r[k]),('pack','pack_price','discount_pct','freight','fees','minimum'))
        if not pack or not price or discount>=100:
            raise ValueError('colis ou remise invalide')
        count=(max(qty,minimum)/pack).to_integral_value(rounding=ROUND_CEILING)
        net=price*(1-discount/100)
        total=money(count*net)+money(freight)+money(fees)
        if not total:
            raise ValueError("montant nul")
        item=dict(goods_ht=str(money(count*net)),supplier=r['supplier'],source=ref,date=r['date'],packs=int(count),
                  purchased=str(pack*count),surplus=str(pack*count-qty),
                  total_ht=str(total),effective_unit_ht=str((total/qty).quantize(D('0.0001'),rounding=ROUND_HALF_UP)))
        history.setdefault(r['supplier'],[]).append((d,total,item,r))
    offers,series,alerts=[],{},[]
    for supplier,rows in history.items():
        rows.sort(key=lambda t:t[0])
        if len(set(t[0] for t in rows))!=len(rows):
            raise ValueError("plusieurs tarifs le même jour pour une série")
        series[supplier]=[t[2] for t in rows]
        for prev,cur in zip(rows,rows[1:]):
            pct=(cur[1]-prev[1])*100/prev[1]
            cur[2].update(change_pct=str(money(pct)),previous=prev[2]['source'])
            if abs(pct)>=threshold and pct:
                alerts.append(dict(supplier=supplier,source=cur[2]['source'],date=cur[2]['date'],change_pct=str(money(pct))))
        d,total,item,r=rows[-1]
        reason=None
        if date.fromisoformat(r['valid_until'])<day:
            reason='expiré'
        elif not r.get('delivery') or not day<=date.fromisoformat(r['delivery'])<=deadline:
            reason='livraison à reconfirmer ou tardive'
        elif r.get('available') is not True:
            reason='disponibilité non confirmée'
        if reason:
            excluded.append([r['source'],reason])
        else:
            offers.append(item.copy())
    offers.sort(key=lambda x:(D(x['total_ht']),x['supplier']))
    for i in offers:
        i['gap_ht']=str(D(i['total_ht'])-D(offers[0]['total_ht']))
    return dict(version="2.1",as_of=q['as_of'],currency='EUR',ranking=offers,excluded=excluded,history=series,alerts=alerts)

if __name__=='__main__':
    with open(sys.argv[1],encoding='utf-8-sig') as f:
        print(json.dumps(compare(json.load(f,parse_float=D)),indent=2,ensure_ascii=True))
