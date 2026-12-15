/* Part 2 data: aggregates computed from the shared data.js (window.MR.JOBS) so numbers agree. Exposes window.P2. */
(()=>{
const JOBS=window.MR.JOBS;
const pct=(a,b)=>b?Math.round(a/b*100):0;
const count=(arr,f)=>{const m=new Map();arr.forEach(j=>f(j).forEach(k=>m.set(k,(m.get(k)||0)+1)));return[...m].sort((a,b)=>b[1]-a[1])};
const B=JOBS.filter(j=>j.beg),N=JOBS.length;
const MON=['Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const monthly=MON.map((m,i)=>{const t=JOBS.filter(j=>j.month===i),b=t.filter(j=>j.beg);return{m,total:t.length,beg:b.length,share:pct(b.length,t.length)}});
const early=B.filter(j=>j.month<=2),late=B.filter(j=>j.month>=4);
const skillShare=(a,s)=>pct(a.filter(j=>j.skills.includes(s)).length,a.length);
const allSkills=[...new Set(B.flatMap(j=>j.skills))];
const moves=allSkills.map(s=>({s,a:skillShare(early,s),b:skillShare(late,s)})).map(x=>({...x,d:x.b-x.a})).sort((x,y)=>y.d-x.d);
const role=r=>{const t=JOBS.filter(j=>j.role===r),b=t.filter(j=>j.beg);return{total:t.length,beg:b.length,share:pct(b.length,t.length),skills:count(b,j=>j.skills).slice(0,6).map(([s,n])=>[s,n,pct(n,b.length)])}};
window.P2={ASOF:window.MR.ASOF,ASOF_ISO:'2026-12-14',N,begN:B.length,begShare:pct(B.length,N),monthly,
 roleShare:Object.keys(window.MR.ROLES).map(r=>({r,...role(r)})).sort((a,b)=>b.beg-a.beg),role,
 skills:count(B,j=>j.skills).slice(0,8).map(([s,n])=>[s,n,pct(n,B.length)]),
 rising:moves.filter(x=>x.d>=3).slice(0,4),falling:moves.filter(x=>x.d<=-3).reverse().slice(0,3),
 employers:count(B.filter(j=>j.co!=='Smaller employers'),j=>[j.co]).slice(0,6),
 smaller:B.filter(j=>j.co==='Smaller employers').length,
 cantons:count(B,j=>j.cantons).slice(0,5).map(([c,n])=>[c,n,pct(n,B.length)]),
 lastMonth:monthly[5],prevMonth:monthly[4]};
})();
