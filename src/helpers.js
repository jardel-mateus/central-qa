
function now() { return new Date().toISOString().replace('T',' ').slice(0,19); }
function today() { return new Date().toISOString().slice(0,10); }
function n(v, d=0) { const x = Number(v); return Number.isFinite(x) ? x : d; }
function s(v, d='') { return v === null || v === undefined ? d : String(v); }
function pct(part, total) { total = n(total); return total ? Math.round((n(part) / total) * 100) : 0; }
function compact(obj) { const o={}; Object.entries(obj).forEach(([k,v]) => { if (v !== undefined) o[k]=v; }); return o; }
function groupCount(rows, key, label='status') {
  const map = new Map();
  for (const r of rows || []) { const k = s(typeof key==='function'?key(r):r[key], 'Sem valor') || 'Sem valor'; map.set(k, (map.get(k)||0)+1); }
  return Array.from(map, ([k,total]) => ({ [label]: k, nome: k, total })).sort((a,b)=>b.total-a.total);
}
function groupObj(rows, key) {
  const out = {};
  for (const r of rows || []) { const k = s(typeof key==='function'?key(r):r[key], 'outros') || 'outros'; out[k] = (out[k] || 0) + 1; }
  return out;
}
function toDate(v) {
  if (!v) return null;
  const text = String(v).trim();
  let m = text.match(/^(\d{2})[/-](\d{2})[/-](\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return new Date(Number(m[3]), Number(m[2])-1, Number(m[1]), Number(m[4]||0), Number(m[5]||0), Number(m[6]||0));
  m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return new Date(Number(m[1]), Number(m[2])-1, Number(m[3]), Number(m[4]||0), Number(m[5]||0), Number(m[6]||0));
  const d = new Date(text); return Number.isNaN(d.getTime()) ? null : d;
}
function isPast(v) { const d=toDate(v); if(!d) return false; const t=new Date(new Date().toISOString().slice(0,10)+'T00:00:00'); return d < t; }
function addDays(date, days) { const d = new Date(date); d.setDate(d.getDate()+days); return d; }
function normalizeText(v) { return s(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(); }
function statusBucket(v) {
  const x = normalizeText(v);
  if (x.includes('fech') || x.includes('soluc') || x.includes('resol') || x.includes('concl')) return 'fechado';
  if (x.includes('pend')) return 'pendente';
  if (x.includes('atend') || x.includes('atribu')) return 'andamento';
  if (x.includes('novo') || x.includes('abert')) return 'novo';
  return x || 'outros';
}
function qaStatusKey(v) {
  const x = normalizeText(v);
  if (['pass','passed','aprovado','ok','sucesso'].some(k=>x.includes(k))) return 'pass';
  if (['fail','failed','falha','reprovado','erro'].some(k=>x.includes(k))) return 'fail';
  if (['block','bloqueado'].some(k=>x.includes(k))) return 'blocked';
  if (['retest','reteste'].some(k=>x.includes(k))) return 'retest';
  if (['exec','andamento'].some(k=>x.includes(k))) return 'exec';
  if (['untested','nao iniciado','não iniciado','pendente'].some(k=>x.includes(k))) return 'untested';
  return x || 'untested';
}
function cleanName(v, empty='Sem informação') { const t=s(v).trim(); return t || empty; }
module.exports = { now, today, n, s, pct, compact, groupCount, groupObj, toDate, isPast, addDays, normalizeText, statusBucket, qaStatusKey, cleanName };
