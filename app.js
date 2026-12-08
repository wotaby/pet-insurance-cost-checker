/* BL-070 ペット医療費・ペット保険 生涯総コスト＆トラップ防衛チェッカー — vanilla JS, no external deps */
(function (root) {
  'use strict';
  var STORAGE_KEY = 'pet_insurance_cost_checker_v1';
  var BADGE = '参考目安（2026年12月時点）';
  var BANDS = [[0, 2], [3, 5], [6, 8], [9, 11], [12, 99]];
  // PS保険 年払(参考目安). *50% for medium/large is NOT published in the design doc -> estimated by small-dog 50/70 ratio (flagged).
  var T70 = { small: [24430, 27560, 34790, 36720, 41440], medium: [27240, 33910, 39110, 41160, 46310], large: [29120, 38830, 42170, 44320, 49780], cat: [22500, 25090, 29930, 31720, 35940] };
  var T50 = { small: [16480, 19960, 28540, 30130, 34000], cat: [15230, 18180, 24570, 26040, 29510] };
  ['medium', 'large'].forEach(function (k) { T50[k] = T70[k].map(function (v, i) { return Math.round(v * T50.small[i] / T70.small[i]); }); });
  var ESTIMATED = ['medium50', 'large50'];
  var LIFE = { small: 14.82, medium: 13.63, large: 13.63, cat: 16.0 };
  var INF = Infinity;
  var ROUTES = {
    A: { name: 'フルカバー70%型', rate: 0.7, ded: 0, outpatient: true, outCap: 10000, outDays: 20, hospCap: 20000, hospDays: 30, surgCap: 100000, surgPerYear: 2, annualCap: 1100000, table: T70 },
    B: { name: 'バランス50%型', rate: 0.5, ded: 0, outpatient: true, outCap: 10000, outDays: 20, hospCap: 20000, hospDays: 30, surgCap: 100000, surgPerYear: 2, annualCap: 1100000, table: T50 },
    C1: { name: '免責5,000円/日型', rate: 0.7, ded: 5000, outpatient: true, outCap: INF, outDays: INF, hospCap: INF, hospDays: INF, surgCap: INF, surgPerYear: INF, annualCap: 700000, flat: 26000 },
    C2: { name: '入院・手術限定型（通院なし）', rate: 0.9, ded: 0, outpatient: false, outCap: 0, outDays: 0, hospCap: 25000, hospDays: 25, surgCap: 500000, surgPerYear: 3, annualCap: INF, flat: 12360 },
    D: { name: '無保険・自費積立型', none: true }
  };
  var DEFAULTS = { species: 'small', startAge: 0, years: 10, visits: 5, costVisit: 8000, hospDays: 0, costHosp: 15000,
    surgCount: 0, costSurg: 200000, preventive: 30000, cMode: 'C1', overrideA: 0, overrideB: 0, overrideC: 0,
    waitingChecked: false, liabilityRider: false };

  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function bandIdx(age) { for (var i = 0; i < BANDS.length; i++) if (age >= BANDS[i][0] && age <= BANDS[i][1]) return i; return BANDS.length - 1; }
  function annualPremium(route, species, age, override) {
    if (route.none) return 0;
    if (override > 0) return override;
    if (route.flat != null) return route.flat;
    return route.table[species][bandIdx(age)];
  }
  function evalRoute(key, s, o) {
    var r = ROUTES[key], Y = o.Y, out = { key: key, name: r.name };
    var ovr = key === 'A' ? s.overrideA : key === 'B' ? s.overrideB : key === 'D' ? 0 : s.overrideC;
    var totalPremium = 0;
    for (var a = o.startAge; a < o.startAge + Y; a++) totalPremium += annualPremium(r, s.species, a, num(ovr, 0));
    var perOut = 0, perHosp = 0, annOut = 0, annHosp = 0, surg = 0;
    if (!r.none) {
      perOut = r.outpatient ? Math.max(0, Math.min(Math.floor(o.costVisit * r.rate), r.outCap) - r.ded) : 0;
      annOut = r.outpatient ? Math.min(o.visits, r.outDays) * perOut : 0;
      perHosp = Math.max(0, Math.min(Math.floor(o.costHosp * r.rate), r.hospCap) - r.ded);
      annHosp = Math.min(o.hospDays, r.hospDays) * perHosp;
      surg = Math.min(o.surgCount, r.surgPerYear * Y) * Math.min(Math.floor(o.costSurg * r.rate), r.surgCap);
    }
    var totalBenefit = r.none ? 0 : Math.min(r.annualCap * Y, (annOut + annHosp) * Y + surg);
    var totalMedical = (o.visits * o.costVisit + o.hospDays * o.costHosp) * Y + o.surgCount * o.costSurg;
    var totalPreventive = o.preventive * Y;
    out.perVisitBenefit = perOut; out.totalPremium = totalPremium; out.totalBenefit = totalBenefit; out.totalMedical = totalMedical;
    out.totalPreventive = totalPreventive; out.netMedicalBurden = totalPremium + totalMedical - totalBenefit;
    out.grandTotalBurden = out.netMedicalBurden + totalPreventive; out.hasOutpatient = r.none ? false : r.outpatient;
    out.annualPremiumAvg = Y > 0 ? totalPremium / Y : 0;
    return out;
  }
  function compare(inp) {
    var s = Object.assign({}, DEFAULTS, inp || {});
    if (!T70[s.species]) s.species = 'small';
    var o = { Y: Math.max(1, Math.min(16, Math.round(num(s.years, 10)))), startAge: Math.max(0, Math.min(10, Math.round(num(s.startAge, 0)))),
      visits: Math.max(0, num(s.visits, 0)), costVisit: Math.max(0, num(s.costVisit, 0)), hospDays: Math.max(0, num(s.hospDays, 0)),
      costHosp: Math.max(0, num(s.costHosp, 0)), surgCount: Math.max(0, num(s.surgCount, 0)), costSurg: Math.max(0, num(s.costSurg, 0)),
      preventive: Math.max(0, num(s.preventive, 0)) };
    var cKey = s.cMode === 'C2' ? 'C2' : 'C1';
    var res = { A: evalRoute('A', s, o), B: evalRoute('B', s, o), C: evalRoute(cKey, s, o), D: evalRoute('D', s, o) };
    res.C.mode = cKey;
    var order = ['D', 'A', 'B', 'C'], cheapest = 'D';
    order.forEach(function (k) { if (res[k].netMedicalBurden < res[cheapest].netMedicalBurden) cheapest = k; });
    order.forEach(function (k) { res[k].diffFromCheapest = res[k].netMedicalBurden - res[cheapest].netMedicalBurden; res[k].extraVsNoInsurancePerYear = Math.round((res[k].netMedicalBurden - res.D.netMedicalBurden) / o.Y); });
    var alerts = [];
    var c = res.C;
    if (cKey === 'C1' && c.hasOutpatient && c.perVisitBenefit === 0 && o.visits > 0)
      alerts.push({ id: 'zeroBenefit', level: 'danger', text: '免責5,000円/日では、通院1回' + o.costVisit.toLocaleString('ja-JP') + '円だと給付が0円です（診療費×補償割合−免責）。保険料の払い損になるリスク。' });
    ['A', 'B'].forEach(function (k) {
      if (res[k].perVisitBenefit === 0 && o.visits > 0 && o.costVisit > 0) alerts.push({ id: 'zeroBenefit' + k, level: 'warn', text: 'ルート' + k + 'でも通院1回あたりの給付が0円です。' });
    });
    if (cKey === 'C2' && o.visits > 0)
      alerts.push({ id: 'blind90', level: 'danger', text: '入院・手術限定プランは通院が全額自己負担です。保険金請求件数の約9割は通院（アニコム損保実績）。無保険との差は年' + Math.round(res.C.totalPremium / o.Y).toLocaleString('ja-JP') + '円の割高になる試算です。' });
    if (o.preventive > 0)
      alerts.push({ id: 'preventive', level: 'info', text: '予防医療（ワクチン・フィラリア・避妊去勢・歯石取り等）年' + o.preventive.toLocaleString('ja-JP') + '円は全ルートで保険対象外（全額自己負担）です。' });
    alerts.push({ id: 'waiting', level: s.waitingChecked ? 'info' : 'warn', text: '待機期間: 初年度の病気30日・がん90日（商品により異なる）の間に発症した病気は対象外になる場合があります。' + (s.waitingChecked ? '（確認済み）' : '契約前に約款で確認してください。') + '高齢期の値上げで解約すると、既往症のため再加入できず無保険になるリスクがあります。' });
    if (s.liabilityRider) alerts.push({ id: 'liability', level: 'warn', text: '火災保険・自動車保険の個人賠償責任特約が既にある場合、ペット保険側の賠償特約（月140円程度）は重複の可能性があります。補償対象（ペット・同居家族）を確認してください。' });
    // senior jump table
    var pA = [0, 9, 12].map(function (a) { return annualPremium(ROUTES.A, s.species, a, num(s.overrideA, 0)); });
    var pB = [0, 9, 12].map(function (a) { return annualPremium(ROUTES.B, s.species, a, num(s.overrideB, 0)); });
    var senior = { ages: [0, 9, 12], A: pA, B: pB, ratioA: pA[0] ? pA[2] / pA[0] : 0, ratioB: pB[0] ? pB[2] / pB[0] : 0 };
    if (s.species && T70[s.species] && o.startAge + o.Y > LIFE[s.species] + 0.5)
      alerts.push({ id: 'beyondLife', level: 'info', text: '比較期間が平均寿命目安（' + LIFE[s.species] + '歳）を超えています。' });
    return { inputs: s, norm: o, routes: res, cheapest: cheapest, alerts: alerts, senior: senior,
      reserveIfSaved: res.A.totalPremium, estimatedTables: ESTIMATED };
  }
  function checklist() {
    return ['【ペット保険 契約前・更新前チェックリスト（' + BADGE + '）】',
      '□ 年齢別の保険料表（0歳・9歳・12歳）と生涯累計を確認したか',
      '□ 免責金額（円/日）で少額通院が0円給付にならないか',
      '□ 通院が補償対象か（入院・手術限定は通院が対象外）',
      '□ 1日・年間の日数／金額の上限、手術の回数上限を確認したか',
      '□ 予防医療・去勢避妊・歯石取り・療法食が対象外であることを理解したか',
      '□ 待機期間（病気30日・がん90日等）と既往症の扱いを確認したか',
      '□ 高齢期の値上げでも払い続けられるか（解約後は再加入困難）',
      '□ 火災・自動車保険の個人賠償責任特約と重複していないか',
      '□ 窓口精算か後日請求か、請求に必要な診療明細を保管しているか',
      '※本ツールは一般的な試算であり、法的助言や個別保険商品の推奨ではありません。重要事項説明書・約款を優先してください。'].join('\n');
  }
  function saveState(st, state) { try { st.setItem(STORAGE_KEY, JSON.stringify(state)); return true; } catch (e) { return false; } }
  function loadState(st) { try { var raw = st.getItem(STORAGE_KEY); return raw ? Object.assign({}, DEFAULTS, JSON.parse(raw)) : Object.assign({}, DEFAULTS); } catch (e) { return Object.assign({}, DEFAULTS); } }
  function resetState(st) { try { st.removeItem(STORAGE_KEY); } catch (e) {} return Object.assign({}, DEFAULTS); }

  var Core = { STORAGE_KEY: STORAGE_KEY, BADGE: BADGE, DEFAULTS: DEFAULTS, ROUTES: ROUTES, T70: T70, T50: T50, ESTIMATED: ESTIMATED, annualPremium: annualPremium, compare: compare, checklist: checklist, saveState: saveState, loadState: loadState, resetState: resetState };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  root.PetCore = Core;
  if (typeof document === 'undefined') return;

  // ---------- UI ----------
  var FIELDS = [['startAge', '開始年齢（0〜10歳）'], ['years', '比較期間（1〜16年）'], ['visits', '年間通院回数（回/年）'], ['costVisit', '通院1回の診療費（円）'],
    ['hospDays', '年間入院日数（日/年）'], ['costHosp', '入院1日の費用（円）'], ['surgCount', '期間中の手術回数（全期間）'], ['costSurg', '手術1回の費用（円）'],
    ['preventive', '年間予防医療費（円/年）'], ['overrideA', 'ルートA 年払保険料の手入力（0=表を使用）'], ['overrideB', 'ルートB 年払保険料の手入力（0=表を使用）'], ['overrideC', 'ルートC 年払保険料の手入力（0=目安）']];
  var state = loadState(root.localStorage);
  function $(id) { return document.getElementById(id); }
  function yen(n) { return Math.round(n).toLocaleString('ja-JP') + '円'; }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function buildForm() {
    $('fields').innerHTML = FIELDS.map(function (f) { return '<label>' + f[1] + ' <span class="badge">' + BADGE + '</span><input id="f_' + f[0] + '" type="number" inputmode="decimal" step="any" value="' + esc(state[f[0]]) + '"></label>'; }).join('');
    $('f_species').value = state.species; $('f_cMode').value = state.cMode; $('f_waiting').checked = !!state.waitingChecked; $('f_liability').checked = !!state.liabilityRider;
  }
  function read() {
    FIELDS.forEach(function (f) { state[f[0]] = num($('f_' + f[0]).value, DEFAULTS[f[0]]); });
    state.species = $('f_species').value; state.cMode = $('f_cMode').value; state.waitingChecked = $('f_waiting').checked; state.liabilityRider = $('f_liability').checked;
  }
  function render() {
    read(); saveState(root.localStorage, state);
    var res = compare(state), h = '';
    ['A', 'B', 'C', 'D'].forEach(function (k) {
      var r = res.routes[k];
      h += '<div class="card' + (res.cheapest === k ? ' best' : '') + '"><h3>ルート' + k + ': ' + r.name + (res.cheapest === k ? ' <span class="cheap">最安ルート</span>' : '') + '</h3>' +
        '<p>保険料累計 ' + yen(r.totalPremium) + '</p><p>治療費総額 ' + yen(r.totalMedical) + '</p><p>受取保険金 ' + yen(r.totalBenefit) + '</p>' +
        '<p><b>実質医療負担 ' + yen(r.netMedicalBurden) + '</b></p><p>最安との差額 +' + yen(r.diffFromCheapest) + '</p><p class="note">予防費込み総支出 ' + yen(r.grandTotalBurden) + '</p></div>';
    });
    $('routes').innerHTML = h;
    var sn = res.senior;
    $('senior').innerHTML = '<p>年払保険料（0歳 / 9歳 / 12歳）</p><p>A: ' + sn.A.map(yen).join(' / ') + '（12歳÷0歳 ' + sn.ratioA.toFixed(2) + '倍）</p><p>B: ' + sn.B.map(yen).join(' / ') + '（' + sn.ratioB.toFixed(2) + '倍）</p><p class="note">※中・大型犬の50%は公開値なし→小型犬の50/70比で推定</p>';
    $('alerts').innerHTML = res.alerts.map(function (a) { return '<div class="alert ' + a.level + '">' + esc(a.text) + '</div>'; }).join('');
  }
  document.addEventListener('DOMContentLoaded', function () {
    buildForm();
    $('form').addEventListener('input', render); $('form').addEventListener('change', render);
    $('reset').addEventListener('click', function () { state = resetState(root.localStorage); buildForm(); render(); });
    $('copy').addEventListener('click', function () {
      var t = checklist();
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { $('copyMsg').textContent = 'コピーしました'; }, function () { $('copyMsg').textContent = 'コピーできませんでした'; });
      else $('copyMsg').textContent = 'この環境ではコピーできません';
    });
    render();
  });
})(typeof window !== 'undefined' ? window : globalThis);
