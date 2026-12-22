"""Local calculations on one authorized organization and one worksite."""
from observe import D, num, money, date, compare
from datetime import timedelta
from itertools import product
from math import prod

def windows(result):
    day=date.fromisoformat(result['as_of'])
    out={}
    for vendor,series in result['history'].items():
        price=D(series[-1]['total_ht'])
        out[vendor]={}
        for days in (7,30,90,365):
            before=[x for x in series if date.fromisoformat(x['date'])<=day-timedelta(days=days)]
            if not before:
                out[vendor][days]=None
                continue
            ref=before[-1]
            old=D(ref['total_ht'])
            out[vendor][days]=dict(baseline=ref['date'],current=series[-1]['date'],
                                   change_pct=str(money(100*(price-old)/old)))
    return out

def basket(needs,logistics):
    if not needs or len(needs)>50:
        raise ValueError('panier hors limites')
    scope=set()
    lines={}
    for data in needs:
        q=data['request']
        scope.add(tuple(q[k] for k in ('org','site','terms','as_of','needed_by')))
        if q['spec'] in lines or len(scope)>1:
            raise ValueError('panier incompatible')
        lines[q['spec']]=compare(data)['ranking']
    n=prod(map(len,lines.values()))
    if n>100000:
        raise ValueError('plus de 100000 combinaisons')
    best=None
    for combo in product(*lines.values()):
        goods={}
        for r in combo:
            v=r['supplier']
            goods[v]=goods.get(v,D(0))+D(r['goods_ht'])
        total=sum(goods.values())
        for v,value in goods.items():
            rule=logistics[v]
            if rule['free_from'] is None or value<num(rule['free_from']):
                total+=money(num(rule['freight']))
            total+=money(num(rule['fees']))
        if best is None or total<D(best['total_ht']):
            best=dict(total_ht=str(total),sources={spec:x['source'] for spec,x in zip(lines,combo)},
                      suppliers={spec:x['supplier'] for spec,x in zip(lines,combo)},combinations=n)
    return best

def margin(remaining,old,new,other_costs,sales):
    qty=num(remaining)
    if not qty or not num(sales):
        raise ValueError('quantité et vente positives attendues')
    before=money(qty*num(old))
    after=money(qty*num(new))
    base=money(num(sales))-money(num(other_costs))
    return dict(extra_ht=str(after-before),before_ht=str(base-before),
                after_ht=str(base-after),margin_delta_ht=str(before-after))
