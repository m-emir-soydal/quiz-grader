(function(){
'use strict';

// ===== core:start =====
var MAX_Q = 20;
var FOLD_MAP = {'ı':'i','İ':'i','ş':'s','Ş':'s','ğ':'g','Ğ':'g','ü':'u','Ü':'u','ö':'o','Ö':'o','ç':'c','Ç':'c'};
function fold(s){
  return String(s == null ? '' : s)
    .replace(/[ıİşŞğĞüÜöÖçÇ]/g, function(ch){ return FOLD_MAP[ch]; })
    .toLowerCase().replace(/\u0307/g,'').replace(/\s+/g,' ').trim();
}
function isFormula(cell){
  var v = cell && cell.value;
  return !!(v && typeof v === 'object' && !(v instanceof Date) && ('formula' in v || 'sharedFormula' in v));
}
function cellText(cell){
  if (!cell) return '';
  var v = cell.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0,10);
  if (typeof v === 'object'){
    if (Array.isArray(v.richText)) return v.richText.map(function(t){ return t.text || ''; }).join('').trim();
    if ('formula' in v || 'sharedFormula' in v){
      var r = v.result;
      if (r === null || r === undefined) return '';
      if (r instanceof Date) return r.toISOString().slice(0,10);
      if (typeof r === 'object') return '';
      return String(r).trim();
    }
    if ('text' in v){
      var t = v.text;
      if (t && typeof t === 'object' && Array.isArray(t.richText)) return t.richText.map(function(x){ return x.text || ''; }).join('').trim();
      return String(t == null ? '' : t).trim();
    }
    return '';
  }
  return String(v).trim();
}
function numVal(cell){
  var v = cell && cell.value;
  if (typeof v === 'number' && isFinite(v)) return v;
  if (v && typeof v === 'object' && !(v instanceof Date) && typeof v.result === 'number' && isFinite(v.result)) return v.result;
  return null;
}
function normId(s){ return String(s == null ? '' : s).replace(/\s+/g,'').toUpperCase(); }
function colLetter(n){
  var s = '';
  while (n > 0){ var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
function ref(col, row, abs){ return abs ? '$' + colLetter(col) + '$' + row : colLetter(col) + row; }
function quoteSheet(name){ return "'" + String(name).replace(/'/g, "''") + "'"; }
function lastUsedCol(ws){
  var max = 0;
  ws.eachRow({ includeEmpty:false }, function(row){
    row.eachCell({ includeEmpty:false }, function(c, col){ if (col > max && cellText(c) !== '') max = col; });
  });
  return max;
}
var PAT = {
  idStrong: /\b(student ?id|student ?no|student ?number|ogrenci ?no|ogrenci ?numarasi|ogr\.? ?no|numara|number|id)\b/,
  idWeak: /\bno\b/,
  full: /(ad ?soyad|adi ?soyadi|isim ?soyisim|name ?surname|full ?name|student ?name)/,
  surname: /(soyad|soyisim|surname|last ?name)/,
  name: /(\bad\b|\badi\b|\bisim\b|\bname\b|first ?name)/,
  total: /(total|toplam|\bsum\b)/
};
function qPat(n){ return new RegExp('^(q|s|soru|question|problem|p)\\s*[-_.#]?\\s*' + n + '(?!\\d)'); }
function readHeaders(ws, headerRow, maxCol){
  var row = ws.getRow(headerRow), out = [''];
  for (var c = 1; c <= maxCol; c++) out[c] = cellText(row.getCell(c));
  return out;
}
function detectHeaderRow(ws){
  var maxCol = lastUsedCol(ws), best = 1, bestScore = 0;
  var last = Math.min(ws.rowCount, 25);
  for (var r = 1; r <= last; r++){
    var row = ws.getRow(r), score = 0;
    for (var c = 1; c <= maxCol; c++){
      var h = fold(cellText(row.getCell(c)));
      if (!h) continue;
      if (PAT.idStrong.test(h) || PAT.full.test(h) || PAT.surname.test(h) || PAT.name.test(h) ||
          qPat(1).test(h) || qPat(2).test(h) || qPat(3).test(h) || PAT.total.test(h)) score++;
    }
    if (score > bestScore){ bestScore = score; best = r; }
  }
  return best;
}
// How many question columns (Q1, Q2, … in a row) the headers name.
function detectQuestionCount(ws, headerRow, maxCol){
  var hs = readHeaders(ws, headerRow, maxCol).map(fold), k = 0;
  while (k < MAX_Q && hs.some(function(h){ return h && qPat(k + 1).test(h); })) k++;
  return k;
}
function guessMapping(ws, headerRow, maxCol, n){
  var hs = readHeaders(ws, headerRow, maxCol).map(fold);
  var taken = {};
  function pick(test){
    for (var c = 1; c <= maxCol; c++){
      if (!taken[c] && hs[c] && test(hs[c])){ taken[c] = true; return c; }
    }
    return 0;
  }
  var m = { id:0, name:0, surname:0, q:[], total:'new' };
  m.id = pick(function(h){ return PAT.idStrong.test(h); }) ||
         pick(function(h){ return PAT.idWeak.test(h) && !/sira|#/.test(h); });
  m.name = pick(function(h){ return PAT.full.test(h); });
  if (!m.name){
    m.surname = pick(function(h){ return PAT.surname.test(h); });
    m.name = pick(function(h){ return PAT.name.test(h) && !PAT.surname.test(h); });
  }
  for (var i = 0; i < n; i++){
    (function(k){ m.q[k] = pick(function(h){ return qPat(k + 1).test(h); }); })(i);
  }
  var t = pick(function(h){ return PAT.total.test(h); });
  m.total = t || 'new';
  return m;
}
// Grows or shrinks map.q to n questions, guessing columns for new ones.
function resizeQ(ws, headerRow, maxCol, map, n){
  var hs = readHeaders(ws, headerRow, maxCol).map(fold);
  var q = map.q.slice(0, n), taken = {};
  [map.id, map.name, map.surname, typeof map.total === 'number' ? map.total : 0].concat(q).forEach(function(c){ if (c) taken[c] = true; });
  for (var i = q.length; i < n; i++){
    var found = 0;
    for (var c = 1; c <= maxCol; c++){
      if (!taken[c] && hs[c] && qPat(i + 1).test(hs[c])){ found = c; taken[c] = true; break; }
    }
    q[i] = found;
  }
  map.q = q;
}
function buildRoster(ws, headerRow, map){
  var list = [], byId = {};
  for (var r = headerRow + 1; r <= ws.rowCount; r++){
    var row = ws.getRow(r);
    var idRaw = cellText(row.getCell(map.id));
    if (!idRaw) continue;
    var id = normId(idRaw);
    var parts = [];
    if (map.name) parts.push(cellText(row.getCell(map.name)));
    if (map.surname) parts.push(cellText(row.getCell(map.surname)));
    var name = parts.filter(Boolean).join(' ');
    var current = map.q.map(function(c){ return cellText(row.getCell(c)); });
    var hasScores = current.some(function(x){ return x !== ''; });
    var totalNow = '';
    if (typeof map.total === 'number' && map.total > 0){
      var tc = row.getCell(map.total);
      totalNow = cellText(tc);
      if (!isFormula(tc) && totalNow !== '') hasScores = true;
    }
    var s = { row:r, id:id, idRaw:idRaw, name:name, hasScores:hasScores, current:current, totalNow:totalNow };
    list.push(s);
    (byId[id] = byId[id] || []).push(s);
  }
  return { list:list, byId:byId };
}
function copyStyle(from, to){ if (from && from.style) to.style = JSON.parse(JSON.stringify(from.style)); }
// Writes the entries into a freshly loaded copy of the original workbook.
function applyEntries(wb, cfg, entries){
  var ws = wb.getWorksheet(cfg.sheetName);
  if (!ws) throw new Error('the sheet “' + cfg.sheetName + '” is missing from the file');
  var map = cfg.map, lastQ = map.q[map.q.length - 1], totalCol = 0;
  if (map.total === 'new'){
    totalCol = lastUsedCol(ws) + 1;
    var hRow = ws.getRow(cfg.headerRow);
    var hCell = hRow.getCell(totalCol);
    copyStyle(hRow.getCell(totalCol - 1), hCell);
    hCell.value = 'Total';
    var w = ws.getColumn(lastQ).width;
    if (w) ws.getColumn(totalCol).width = w;
  } else if (typeof map.total === 'number' && map.total > 0){
    totalCol = map.total;
  }
  entries.forEach(function(e){
    var row = ws.getRow(e.row);
    map.q.forEach(function(c, i){ row.getCell(c).value = e.q[i]; });
    if (totalCol){
      var tc = row.getCell(totalCol);
      if (map.total === 'new') copyStyle(row.getCell(lastQ), tc);
      if (!isFormula(tc)) tc.value = e.total;
    }
  });
  wb.calcProperties = wb.calcProperties || {};
  wb.calcProperties.fullCalcOnLoad = true;
  return totalCol;
}
// Accepts whole or half points, comma or dot as decimal mark.
function parseHalf(raw){
  var s = String(raw == null ? '' : raw).trim().replace(',', '.');
  if (s === '') return { empty:true };
  if (!/^\d+(\.\d+)?$/.test(s) && !/^\.\d+$/.test(s)) return { error:'Use a number like 7 or 7.5' };
  var n = Number(s);
  if (!isFinite(n)) return { error:'Use a number like 7 or 7.5' };
  if (Math.abs(n * 2 - Math.round(n * 2)) > 1e-9) return { error:'Only whole or half points, like 7 or 7.5' };
  return { value:Math.round(n * 2) / 2 };
}
function fmt(n){ return Number.isInteger(n) ? String(n) : n.toFixed(1); }

/* --- statistics sheet --- */
function mean(a){ return a.reduce(function(x, y){ return x + y; }, 0) / a.length; }
function median(a){
  var s = a.slice().sort(function(x, y){ return x - y; }), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function stdev(a){
  if (a.length < 2) return null;
  var mu = mean(a);
  return Math.sqrt(a.reduce(function(x, y){ return x + (y - mu) * (y - mu); }, 0) / (a.length - 1));
}
function uniqueSheetName(wb, base){
  var name = base, i = 2;
  while (wb.getWorksheet(name)) name = base + ' ' + (i++);
  return name;
}
var BINS = [[0,10,'0–9.5'],[10,20,'10–19.5'],[20,30,'20–29.5'],[30,40,'30–39.5'],[40,50,'40–49.5'],
            [50,60,'50–59.5'],[60,70,'60–69.5'],[70,80,'70–79.5'],[80,90,'80–89.5'],[90,100,'90–100']];
// Adds a sheet of live formulas over the graded sheet. Returns chart specs for addCharts().
function addStatsSheet(wb, cfg){
  var ws = wb.getWorksheet(cfg.sheetName);
  var map = cfg.map, n = map.q.length, maxes = cfg.max;
  var roster = buildRoster(ws, cfg.headerRow, map);
  var list = roster.list;
  if (!list.length) return null;
  var r1 = list[0].row, r2 = list[list.length - 1].row;
  var src = quoteSheet(ws.name);
  var name = uniqueSheetName(wb, 'Statistics');
  var st = wb.addWorksheet(name);
  var T = n + 2;                      // column of the Total measures
  var H = Math.max(T + 2, 14);        // first column of the per-student totals
  var HEAD = 4;
  var bold = { bold:true };
  var headFill = { type:'pattern', pattern:'solid', fgColor:{ argb:'FFE7ECEA' } };
  var thin = { style:'thin', color:{ argb:'FF9AA5A0' } };

  // Raw numbers, used to give every formula a cached result.
  var perQ = map.q.map(function(c){
    var vals = [];
    for (var r = r1; r <= r2; r++){ var v = numVal(ws.getRow(r).getCell(c)); if (v != null) vals.push(v); }
    return vals;
  });
  var totals = list.map(function(s){
    var row = ws.getRow(s.row), nums = [];
    map.q.forEach(function(c){ var v = numVal(row.getCell(c)); if (v != null) nums.push(v); });
    return nums.length ? nums.reduce(function(a, b){ return a + b; }, 0) : null;
  });
  var totalVals = totals.filter(function(v){ return v != null; });

  st.getCell('A1').value = 'Quiz statistics';
  st.getCell('A1').font = { bold:true, size:14 };
  st.getCell('A2').value = 'From the sheet “' + ws.name + '”, rows ' + r1 + ' to ' + r2 + '. Students with no scores are left out. Every number is a formula, so edits on that sheet update this page.';
  st.getCell('A2').font = { color:{ argb:'FF5B6863' }, italic:true };

  // Per-student totals (the Total column's statistics are computed from these).
  var tTitle = st.getRow(HEAD - 1).getCell(H);
  tTitle.value = 'Per-student totals'; tTitle.font = bold;
  ['Student ID','Name','Total'].forEach(function(h, i){
    var c = st.getRow(HEAD).getCell(H + i);
    c.value = h; c.font = bold; c.fill = headFill; c.border = { bottom:thin };
  });
  list.forEach(function(s, k){
    var row = st.getRow(HEAD + 1 + k);
    row.getCell(H).value = s.idRaw;
    row.getCell(H + 1).value = s.name;
    var refs = map.q.map(function(c){ return src + '!' + ref(c, s.row); }).join(',');
    row.getCell(H + 2).value = { formula:'IF(COUNT(' + refs + ')=0,"",SUM(' + refs + '))', result: totals[k] == null ? '' : totals[k] };
    row.getCell(H + 2).numFmt = '0.##';
  });
  var TR = ref(H + 2, HEAD + 1, true) + ':' + ref(H + 2, HEAD + list.length, true);

  // Measures table
  var labels = ['Max points','Students graded','Average','Average (% of max)','Median','Standard deviation','Lowest','Highest','Full marks (students)','Zero (students)'];
  var hdr = st.getRow(HEAD);
  hdr.getCell(1).value = 'Measure';
  for (var i = 0; i < n; i++) hdr.getCell(2 + i).value = 'Q' + (i + 1);
  hdr.getCell(T).value = 'Total';
  for (var c = 1; c <= T; c++){
    var hc = hdr.getCell(c);
    hc.font = bold; hc.fill = headFill; hc.border = { bottom:thin };
    if (c > 1) hc.alignment = { horizontal:'right' };
  }
  labels.forEach(function(l, k){ st.getRow(HEAD + 1 + k).getCell(1).value = l; });

  var pct = [];
  function column(colIdx, R, M, vals, maxCell){
    var has = vals.length > 0;
    var av = has ? mean(vals) : '';
    var rowsOut = [
      null,
      { formula:'COUNT(' + R + ')', result: vals.length },
      { formula:'IF(COUNT(' + R + ')=0,"",AVERAGE(' + R + '))', result: av },
      { formula:'IF(COUNT(' + R + ')=0,"",AVERAGE(' + R + ')/' + maxCell + ')', result: has ? av / M : '' },
      { formula:'IF(COUNT(' + R + ')=0,"",MEDIAN(' + R + '))', result: has ? median(vals) : '' },
      { formula:'IF(COUNT(' + R + ')<2,"",STDEV(' + R + '))', result: vals.length > 1 ? stdev(vals) : '' },
      { formula:'IF(COUNT(' + R + ')=0,"",MIN(' + R + '))', result: has ? Math.min.apply(null, vals) : '' },
      { formula:'IF(COUNT(' + R + ')=0,"",MAX(' + R + '))', result: has ? Math.max.apply(null, vals) : '' },
      { formula:'COUNTIF(' + R + ',' + maxCell + ')', result: vals.filter(function(v){ return v === M; }).length },
      { formula:'COUNTIF(' + R + ',0)', result: vals.filter(function(v){ return v === 0; }).length }
    ];
    var fmts = [null, '0', '0.0', '0%', '0.0', '0.0', '0.##', '0.##', '0', '0'];
    rowsOut.forEach(function(v, k){
      if (!v) return;
      var cell = st.getRow(HEAD + 1 + k).getCell(colIdx);
      cell.value = v; cell.numFmt = fmts[k];
    });
    pct.push(has ? av / M : null);
  }
  for (var q = 0; q < n; q++){
    var mc = st.getRow(HEAD + 1).getCell(2 + q);
    mc.value = maxes[q]; mc.numFmt = '0.##';
    var R = src + '!' + ref(map.q[q], r1, true) + ':' + ref(map.q[q], r2, true);
    column(2 + q, R, maxes[q], perQ[q], ref(2 + q, HEAD + 1));
  }
  var tm = st.getRow(HEAD + 1).getCell(T);
  tm.value = { formula:'SUM(' + ref(2, HEAD + 1) + ':' + ref(T - 1, HEAD + 1) + ')', result: maxes.reduce(function(a, b){ return a + b; }, 0) };
  column(T, TR, 100, totalVals, ref(T, HEAD + 1));
  for (var k2 = 0; k2 < labels.length; k2++){
    var lc = st.getRow(HEAD + 1 + k2).getCell(1);
    lc.border = { bottom:{ style:'hair', color:{ argb:'FFC2CBC7' } } };
  }

  // Score distribution of totals
  var D = HEAD + labels.length + 2;   // title row
  st.getRow(D).getCell(1).value = 'Score distribution (totals)';
  st.getRow(D).getCell(1).font = bold;
  [['Score range',1],['Students',2]].forEach(function(p){
    var c = st.getRow(D + 1).getCell(p[1]);
    c.value = p[0]; c.font = bold; c.fill = headFill; c.border = { bottom:thin };
    if (p[1] === 2) c.alignment = { horizontal:'right' };
  });
  var binCounts = [];
  BINS.forEach(function(b, k){
    var row = st.getRow(D + 2 + k);
    var last = k === BINS.length - 1;
    var cnt = totalVals.filter(function(v){ return v >= b[0] && (last ? v <= b[1] : v < b[1]); }).length;
    binCounts.push(cnt);
    row.getCell(1).value = b[2];
    row.getCell(2).value = { formula:'COUNTIFS(' + TR + ',">=' + b[0] + '",' + TR + ',"' + (last ? '<=' : '<') + b[1] + '")', result: cnt };
  });

  st.getColumn(1).width = 26;
  for (var cw = 2; cw <= Math.max(T, 12); cw++) st.getColumn(cw).width = 11;
  st.getColumn(H).width = 14; st.getColumn(H + 1).width = 26; st.getColumn(H + 2).width = 10;

  var cats = []; for (var j = 0; j < n; j++) cats.push('Q' + (j + 1)); cats.push('Total');
  var qn = quoteSheet(name);
  var distRow0 = D + 2, distRow1 = D + 1 + BINS.length;
  var maxBin = Math.max.apply(null, binCounts);
  return {
    sheetName: name,
    charts: [
      { title:'Score distribution', series:'Students', color:'1C46C8',
        catRef: qn + '!$A$' + distRow0 + ':$A$' + distRow1, cats: BINS.map(function(b){ return b[2]; }),
        valRef: qn + '!$B$' + distRow0 + ':$B$' + distRow1, vals: binCounts,
        fmt:'0', min:0, max:null, majorUnit: maxBin <= 10 ? 1 : null,
        from:{ col:3, row:D - 1 }, to:{ col:10, row:D + 16 } },
      { title:'Average score per question (% of max)', series:'Average (% of max)', color:'1C46C8', lastColor:'17201C',
        catRef: qn + '!$B$' + HEAD + ':$' + colLetter(T) + '$' + HEAD, cats: cats,
        valRef: qn + '!$B$' + (HEAD + 4) + ':$' + colLetter(T) + '$' + (HEAD + 4), vals: pct,
        fmt:'0%', min:0, max:1, majorUnit:null,
        from:{ col:0, row:D + 18 }, to:{ col:Math.max(7, Math.min(T, 12)), row:D + 36 } }
    ]
  };
}

/* --- native Excel charts, injected into the saved .xlsx --- */
var NS_C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
var NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
var NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
var NS_PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
function xmlEsc(s){ return String(s).replace(/[&<>"']/g, function(c){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]; }); }
function xmlUnesc(s){ return String(s).replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'); }
function attr(tag, name){ var m = tag.match(new RegExp('\\s' + name.replace(':','\\:') + '="([^"]*)"')); return m ? m[1] : null; }
function chartXml(ch){
  var n = ch.cats.length;
  var fill = function(hex){ return '<c:spPr><a:solidFill><a:srgbClr val="' + hex + '"/></a:solidFill></c:spPr>'; };
  var catPts = ch.cats.map(function(v, i){ return '<c:pt idx="' + i + '"><c:v>' + xmlEsc(v) + '</c:v></c:pt>'; }).join('');
  var valPts = ch.vals.map(function(v, i){ return v == null ? '' : '<c:pt idx="' + i + '"><c:v>' + v + '</c:v></c:pt>'; }).join('');
  var dpt = ch.lastColor ? '<c:dPt><c:idx val="' + (n - 1) + '"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/>' + fill(ch.lastColor) + '</c:dPt>' : '';
  var txt = function(sz, b){ return '<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="' + sz + '"' + (b ? ' b="1"' : '') + '/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>'; };
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<c:chartSpace xmlns:c="' + NS_C + '" xmlns:a="' + NS_A + '" xmlns:r="' + NS_R + '">' +
    '<c:roundedCorners val="0"/><c:chart>' +
    '<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1300" b="1"/><a:t>' + xmlEsc(ch.title) + '</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>' +
    '<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>' +
    '<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>' +
    '<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>' + xmlEsc(ch.series) + '</c:v></c:tx>' + fill(ch.color) +
    '<c:invertIfNegative val="0"/>' + dpt +
    '<c:dLbls><c:numFmt formatCode="' + xmlEsc(ch.fmt) + '" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>' + txt(1000, true) +
    '<c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>' +
    '<c:cat><c:strRef><c:f>' + xmlEsc(ch.catRef) + '</c:f><c:strCache><c:ptCount val="' + n + '"/>' + catPts + '</c:strCache></c:strRef></c:cat>' +
    '<c:val><c:numRef><c:f>' + xmlEsc(ch.valRef) + '</c:f><c:numCache><c:formatCode>' + xmlEsc(ch.fmt) + '</c:formatCode><c:ptCount val="' + n + '"/>' + valPts + '</c:numCache></c:numRef></c:val>' +
    '</c:ser><c:gapWidth val="55"/><c:axId val="50010"/><c:axId val="50020"/></c:barChart>' +
    '<c:catAx><c:axId val="50010"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>' +
    '<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>' +
    '<c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="7F8A86"/></a:solidFill></a:ln></c:spPr>' + txt(1000, false) +
    '<c:crossAx val="50020"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>' +
    '<c:valAx><c:axId val="50020"/><c:scaling><c:orientation val="minMax"/>' + (ch.max != null ? '<c:max val="' + ch.max + '"/>' : '') + '<c:min val="' + ch.min + '"/></c:scaling>' +
    '<c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="DADFDD"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>' +
    '<c:numFmt formatCode="' + xmlEsc(ch.fmt) + '" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>' +
    '<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>' + txt(900, false) +
    '<c:crossAx val="50010"/><c:crosses val="autoZero"/><c:crossBetween val="between"/>' + (ch.majorUnit ? '<c:majorUnit val="' + ch.majorUnit + '"/>' : '') + '</c:valAx>' +
    '</c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>' +
    '<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="D0D6D3"/></a:solidFill></a:ln></c:spPr>' +
    '</c:chartSpace>';
}
function anchorXml(ch, i){
  var pos = function(p){ return '<xdr:col>' + p.col + '</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>' + p.row + '</xdr:row><xdr:rowOff>0</xdr:rowOff>'; };
  return '<xdr:twoCellAnchor editAs="oneCell"><xdr:from>' + pos(ch.from) + '</xdr:from><xdr:to>' + pos(ch.to) + '</xdr:to>' +
    '<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="' + (i + 2) + '" name="' + xmlEsc(ch.title) + '"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>' +
    '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="' + NS_C + '">' +
    '<c:chart xmlns:c="' + NS_C + '" xmlns:r="' + NS_R + '" r:id="rId' + (i + 1) + '"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>';
}
async function addCharts(buf, sheetName, charts){
  var zip = await JSZip.loadAsync(buf);
  var wbXml = await zip.file('xl/workbook.xml').async('string');
  var wbRels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  var rid = null, target = null;
  (wbXml.match(/<sheet\s[^>]*>/g) || []).forEach(function(t){ if (rid == null && xmlUnesc(attr(t, 'name') || '') === sheetName) rid = attr(t, 'r:id'); });
  (wbRels.match(/<Relationship\s[^>]*>/g) || []).forEach(function(t){ if (attr(t, 'Id') === rid) target = attr(t, 'Target'); });
  if (!rid || !target) throw new Error('couldn’t find the Statistics sheet inside the file');
  var sheetPath = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  var slash = sheetPath.lastIndexOf('/');
  var relsPath = sheetPath.slice(0, slash) + '/_rels/' + sheetPath.slice(slash + 1) + '.rels';
  var d = 1; while (zip.file('xl/drawings/drawing' + d + '.xml')) d++;
  var idx = [], c = 1;
  charts.forEach(function(){ while (zip.file('xl/charts/chart' + c + '.xml')) c++; idx.push(c); c++; });

  zip.file('xl/drawings/drawing' + d + '.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="' + NS_A + '">' +
    charts.map(anchorXml).join('') + '</xdr:wsDr>');
  zip.file('xl/drawings/_rels/drawing' + d + '.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="' + NS_PR + '">' + idx.map(function(k, i){
      return '<Relationship Id="rId' + (i + 1) + '" Type="' + NS_R + '/chart" Target="../charts/chart' + k + '.xml"/>';
    }).join('') + '</Relationships>');
  charts.forEach(function(ch, i){ zip.file('xl/charts/chart' + idx[i] + '.xml', chartXml(ch)); });

  var drawRid = 'rIdQuizCharts';
  var relEntry = '<Relationship Id="' + drawRid + '" Type="' + NS_R + '/drawing" Target="../drawings/drawing' + d + '.xml"/>';
  var existing = zip.file(relsPath);
  if (existing){
    var rx = await existing.async('string');
    zip.file(relsPath, rx.replace('</Relationships>', relEntry + '</Relationships>'));
  } else {
    zip.file(relsPath, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="' + NS_PR + '">' + relEntry + '</Relationships>');
  }
  var sx = await zip.file(sheetPath).async('string');
  if (/<drawing\s/.test(sx)) throw new Error('the Statistics sheet already has drawings');
  var root = sx.match(/<worksheet\b[^>]*>/)[0];
  if (!/xmlns:r=/.test(root)) sx = sx.replace(/<worksheet\b/, '<worksheet xmlns:r="' + NS_R + '"');
  var tag = '<drawing r:id="' + drawRid + '"/>';
  var after = sx.match(/<(legacyDrawing|legacyDrawingHF|drawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)[\s>\/]/);
  sx = after ? sx.slice(0, after.index) + tag + sx.slice(after.index) : sx.replace('</worksheet>', tag + '</worksheet>');
  zip.file(sheetPath, sx);

  var ct = await zip.file('[Content_Types].xml').async('string');
  var add = '<Override PartName="/xl/drawings/drawing' + d + '.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' +
    idx.map(function(k){ return '<Override PartName="/xl/charts/chart' + k + '.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>'; }).join('');
  zip.file('[Content_Types].xml', ct.replace('</Types>', add + '</Types>'));
  return zip.generateAsync({ type:'uint8array', compression:'DEFLATE' });
}
// ===== core:end =====

var STORE_KEY = 'quiz-grader:v1';
function $(id){ return document.getElementById(id); }
function freshState(){
  return { fileName:null, fileB64:null, sheetName:null, headerRow:1, n:3, map:null, max:['','',''], entries:[], stats:true };
}
var state = freshState();
var wb = null, ws = null, roster = null, maxCol = 0;
var storageWorks = true;
var lastSavedAt = 0;
var qIn = [], qCell = [];

/* ---------- storage ---------- */
function persist(){
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); storageWorks = true; }
  catch (e){ storageWorks = false; }
  $('storageNote').hidden = storageWorks;
}
function restore(){
  try { var raw = localStorage.getItem(STORE_KEY); return raw ? JSON.parse(raw) : null; }
  catch (e){ storageWorks = false; return null; }
}
// Older saves used fixed q1/q2/q3 keys.
function migrate(saved){
  var s = Object.assign(freshState(), saved);
  if (s.map && !Array.isArray(s.map.q)){
    s.map.q = [s.map.q1 || 0, s.map.q2 || 0, s.map.q3 || 0];
    delete s.map.q1; delete s.map.q2; delete s.map.q3;
  }
  if (!Array.isArray(s.max)){ var m = s.max || {}; s.max = [m.q1 || '', m.q2 || '', m.q3 || '']; }
  if (s.map) s.n = s.map.q.length;
  while (s.max.length < s.n) s.max.push('');
  s.max.length = s.n;
  s.entries = Array.isArray(s.entries) ? s.entries : [];
  if (s.stats === undefined) s.stats = true;
  return s;
}
function bufToB64(buf){
  var bytes = new Uint8Array(buf), s = '', chunk = 0x8000;
  for (var i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}
function b64ToBuf(b64){
  var s = atob(b64), bytes = new Uint8Array(s.length);
  for (var i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}

/* ---------- workbook ---------- */
async function openWorkbook(buf){
  var w = new ExcelJS.Workbook();
  await w.xlsx.load(buf);
  if (!w.worksheets.length) throw new Error('no sheets');
  wb = w;
}
function setN(n){
  n = Math.max(1, Math.min(MAX_Q, n | 0));
  state.n = n;
  resizeQ(ws, state.headerRow, maxCol, state.map, n);
  while (state.max.length < n) state.max.push('');
  state.max.length = n;
}
function guessAll(){
  state.headerRow = state.headerRow || 1;
  var detected = detectQuestionCount(ws, state.headerRow, maxCol);
  state.n = detected || state.n || 3;
  state.map = guessMapping(ws, state.headerRow, maxCol, state.n);
  while (state.max.length < state.n) state.max.push('');
  state.max.length = state.n;
}
function useSheet(name){
  ws = wb.getWorksheet(name) || wb.worksheets[0];
  state.sheetName = ws.name;
  maxCol = lastUsedCol(ws);
  state.headerRow = detectHeaderRow(ws);
  guessAll();
  rebuildAll();
}
function rebuildAll(){
  buildFields(); buildMaxInputs(); buildScorebox(); refreshRoster();
}
function refreshRoster(){
  roster = (wb && !mappingProblems().length) ? buildRoster(ws, state.headerRow, state.map) : null;
}
function mappingProblems(){
  var m = state.map, p = [];
  if (!m) return ['Load a sheet first.'];
  if (!m.id) p.push('Pick the column with student IDs.');
  if (!m.name) p.push('Pick the column with student names.');
  m.q.forEach(function(c, i){ if (!c) p.push('Pick the Q' + (i + 1) + ' column.'); });
  var used = [['Student ID', m.id], ['Name', m.name], ['Surname', m.surname]];
  m.q.forEach(function(c, i){ used.push(['Q' + (i + 1), c]); });
  used.push(['Total', typeof m.total === 'number' ? m.total : 0]);
  var seen = {};
  used.forEach(function(u){
    if (!u[1]) return;
    if (seen[u[1]]) p.push(seen[u[1]] + ' and ' + u[0] + ' both point to column ' + colLetter(u[1]) + '.');
    else seen[u[1]] = u[0];
  });
  return p;
}
function maxStatus(){
  var n = state.n, vals = [], errs = [], filled = 0, bad = [];
  for (var i = 0; i < n; i++){
    var r = parseHalf(state.max[i]);
    if (r.empty) continue;
    filled++;
    if (r.error){ errs.push('Q' + (i + 1) + ': ' + r.error + '.'); bad[i] = true; }
    else if (r.value <= 0){ errs.push('Q' + (i + 1) + ': the max has to be above 0.'); bad[i] = true; }
    else vals[i] = r.value;
  }
  var complete = true, sum = 0;
  for (var j = 0; j < n; j++){ if (vals[j] == null) complete = false; else sum += vals[j]; }
  var conflict = null;
  if (complete){
    outer: for (var k = 0; k < state.entries.length; k++){
      var e = state.entries[k];
      for (var q = 0; q < n; q++){
        if (e.q[q] > vals[q]){
          conflict = (e.name || e.id) + ' already has ' + fmt(e.q[q]) + ' on Q' + (q + 1) + ', which is above this max.';
          break outer;
        }
      }
    }
  }
  return { vals:vals, errs:errs, bad:bad, filled:filled, complete:complete, sum:sum, conflict:conflict,
           ok: complete && !errs.length && sum === 100 && !conflict };
}
function ready(){ return !!(wb && roster && maxStatus().ok); }

/* ---------- building controls ---------- */
function esc(s){ return String(s).replace(/[&<>"']/g, function(c){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]; }); }

function buildFields(){
  var box = $('fields');
  box.innerHTML = '';
  if (!wb) return;
  var hs = readHeaders(ws, state.headerRow, maxCol);
  function field(labelHtml, el){
    var l = document.createElement('label'); l.className = 'f';
    var s = document.createElement('span'); s.innerHTML = labelHtml;
    l.appendChild(s); l.appendChild(el); box.appendChild(l);
  }
  function colSelect(attrName, attrVal, first, value){
    var sel = document.createElement('select');
    sel.setAttribute(attrName, attrVal);
    first.forEach(function(o){ var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
    for (var c = 1; c <= maxCol; c++){
      var h = hs[c] ? hs[c] : '(no header)';
      if (h.length > 28) h = h.slice(0, 27) + '…';
      var op = document.createElement('option'); op.value = String(c); op.textContent = colLetter(c) + ': ' + h; sel.appendChild(op);
    }
    sel.value = String(value == null ? 0 : value);
    return sel;
  }
  if (wb.worksheets.length > 1){
    var ss = document.createElement('select'); ss.id = 'sheetSel';
    wb.worksheets.forEach(function(w){ var o = document.createElement('option'); o.value = w.name; o.textContent = w.name; ss.appendChild(o); });
    ss.value = state.sheetName;
    field('Sheet', ss);
  }
  var hr = document.createElement('input');
  hr.className = 'txt'; hr.type = 'number'; hr.id = 'headerRow'; hr.min = '1'; hr.max = '50'; hr.step = '1'; hr.inputMode = 'numeric';
  hr.value = state.headerRow;
  field('Header row', hr);
  var nq = document.createElement('input');
  nq.className = 'txt'; nq.type = 'number'; nq.id = 'nQ'; nq.min = '1'; nq.max = String(MAX_Q); nq.step = '1'; nq.inputMode = 'numeric';
  nq.value = state.n;
  field('Number of questions', nq);
  var sep = document.createElement('div'); sep.className = 'sep'; sep.setAttribute('aria-hidden', 'true'); box.appendChild(sep);
  var m = state.map;
  field('Student ID', colSelect('data-key', 'id', [['0','Choose a column']], m.id));
  field('Name', colSelect('data-key', 'name', [['0','Choose a column']], m.name));
  field('Surname <em>if separate</em>', colSelect('data-key', 'surname', [['0','None']], m.surname));
  for (var i = 0; i < state.n; i++) field('Q' + (i + 1), colSelect('data-q', String(i), [['0','Choose a column']], m.q[i]));
  field('Total', colSelect('data-key', 'total', [['new','Add a new Total column'],['0','Don’t write a total']], m.total));
}

function buildMaxInputs(){
  var row = $('maxRow');
  row.innerHTML = '';
  for (var i = 0; i < state.n; i++){
    var l = document.createElement('label'); l.className = 'f'; l.id = 'maxF' + i;
    var s = document.createElement('span'); s.textContent = 'Q' + (i + 1);
    var inp = document.createElement('input');
    inp.className = 'txt'; inp.inputMode = 'decimal'; inp.autocomplete = 'off'; inp.dataset.mi = String(i);
    inp.value = state.max[i] || '';
    l.appendChild(s); l.appendChild(inp); row.appendChild(l);
  }
  var sum = document.createElement('p'); sum.className = 'sum'; sum.id = 'maxSum'; sum.setAttribute('aria-live', 'polite');
  row.appendChild(sum);
}

var narrowMQ = window.matchMedia('(max-width: 620px)');
function buildScorebox(){
  var box = $('scorebox');
  box.innerHTML = '';
  qIn = []; qCell = [];
  var idCell = document.createElement('div');
  idCell.className = 'cell idcell'; idCell.id = 'cellId';
  idCell.innerHTML = '<label class="head" for="inId"><span>Student ID</span></label><input id="inId" type="text" autocomplete="off" spellcheck="false" placeholder="ID">';
  box.appendChild(idCell);
  for (var i = 0; i < state.n; i++){
    var c = document.createElement('div'); c.className = 'cell';
    c.innerHTML = '<label class="head" for="inQ' + i + '"><span>Q' + (i + 1) + '</span><span class="max" data-mx="' + i + '"></span></label>' +
                  '<input id="inQ' + i + '" type="text" inputmode="decimal" autocomplete="off">';
    box.appendChild(c);
    qCell.push(c); qIn.push(c.querySelector('input'));
  }
  var tot = document.createElement('div');
  tot.className = 'cell totalcell'; tot.id = 'cellTotal';
  tot.innerHTML = '<div class="head"><span>Total</span><span class="max">/ 100</span></div><output id="outTotal" aria-live="polite">–</output>';
  box.appendChild(tot);
  wireEntry();
  layoutScorebox();
}
function layoutScorebox(){
  var box = $('scorebox'), idCell = $('cellId'), tot = $('cellTotal');
  if (!idCell) return;
  var cells = state.n + 1, narrow = narrowMQ.matches;
  if (!narrow && cells <= 5){
    box.style.gridTemplateColumns = 'minmax(10rem,2.2fr) repeat(' + cells + ',minmax(0,1fr))';
    idCell.style.gridColumn = ''; tot.style.gridColumn = '';
    return;
  }
  var k = Math.min(cells, narrow ? 4 : 6);
  box.style.gridTemplateColumns = 'repeat(' + k + ',minmax(0,1fr))';
  idCell.style.gridColumn = '1 / -1';
  var rem = cells % k;
  tot.style.gridColumn = rem ? 'span ' + (k - rem + 1) : '';
}
if (narrowMQ.addEventListener) narrowMQ.addEventListener('change', layoutScorebox); else narrowMQ.addListener(layoutScorebox);

/* ---------- rendering ---------- */
function render(){
  var hasFile = !!wb;
  var locked = state.entries.length > 0;
  var probs = hasFile ? mappingProblems() : [];
  var ms = hasFile ? maxStatus() : null;

  // Step 1
  $('drop').hidden = hasFile;
  $('loaded').hidden = !hasFile;
  $('stepFile').classList.toggle('done', hasFile);
  $('fileState').textContent = hasFile ? 'Loaded' : '';
  if (hasFile){
    $('fileName').textContent = state.fileName;
    $('fileMeta').textContent = roster ? (roster.list.length + ' students on “' + state.sheetName + '”') : ('Sheet “' + state.sheetName + '”');
  }

  // Step 2
  $('stepCols').classList.toggle('off', !hasFile);
  $('stepCols').classList.toggle('done', hasFile && !probs.length);
  $('colsState').textContent = hasFile && !probs.length ? 'Matched' : '';
  $('colsLocked').hidden = !locked;
  document.querySelectorAll('#fields select, #fields input').forEach(function(el){ el.disabled = !hasFile || locked; });
  var pl = $('colProblems'); pl.innerHTML = '';
  if (hasFile) probs.forEach(function(t){ var li = document.createElement('li'); li.textContent = t; pl.appendChild(li); });
  renderPreview();

  // Step 3
  var maxOn = hasFile && !probs.length;
  $('stepMax').classList.toggle('off', !maxOn);
  $('stepMax').classList.toggle('done', !!(maxOn && ms && ms.ok));
  $('maxState').textContent = maxOn && ms && ms.ok ? 'Adds up to 100' : '';
  document.querySelectorAll('#maxRow input').forEach(function(el){ el.disabled = !maxOn; });
  var sumEl = $('maxSum'), mp = $('maxProblems');
  mp.innerHTML = '';
  if (sumEl && ms){
    sumEl.className = 'sum';
    if (ms.complete && !ms.errs.length){
      if (ms.sum === 100){ sumEl.textContent = 'Sum: 100'; sumEl.classList.add('ok'); }
      else {
        var diff = 100 - ms.sum;
        sumEl.textContent = 'Sum: ' + fmt(ms.sum) + '. It has to be 100, so ' + (diff > 0 ? fmt(diff) + ' points are missing.' : fmt(-diff) + ' points too many.');
        sumEl.classList.add('bad');
      }
    } else if (ms.filled){
      sumEl.textContent = 'Sum so far: ' + fmt(ms.sum);
    } else {
      sumEl.textContent = 'The maxes have to add up to 100.';
    }
    ms.errs.concat(ms.conflict ? [ms.conflict] : []).forEach(function(t){ var li = document.createElement('li'); li.textContent = t; mp.appendChild(li); });
    for (var i = 0; i < state.n; i++){ var f = $('maxF' + i); if (f) f.classList.toggle('bad', !!ms.bad[i]); }
  } else if (sumEl){ sumEl.textContent = ''; }

  // Grading
  var on = ready();
  $('gate').hidden = on;
  $('scorebox').classList.toggle('off', !on);
  document.querySelectorAll('#scorebox input').forEach(function(el){ el.disabled = !on; });
  $('saveBtn').disabled = !on;
  document.querySelectorAll('#scorebox [data-mx]').forEach(function(el){
    var v = ms && ms.vals[Number(el.dataset.mx)];
    el.textContent = v != null ? '/ ' + fmt(v) : '';
  });

  if (roster){
    var doneRows = {};
    state.entries.forEach(function(e){ doneRows[e.row] = true; });
    var done = roster.list.filter(function(s){ return s.hasScores || doneRows[s.row]; }).length;
    var total = roster.list.length;
    $('progress').innerHTML = '<strong>' + done + '</strong> of ' + total + ' students have scores';
    $('barFill').style.width = total ? (done / total * 100) + '%' : '0';
  } else {
    $('progress').textContent = '';
    $('barFill').style.width = '0';
  }
  $('statsChk').checked = state.stats !== false;
  renderLog();
}

function renderPreview(){
  var box = $('preview');
  if (!roster){ box.hidden = true; return; }
  box.hidden = false;
  var list = roster.list;
  var info = list.length
    ? list.length + ' students found, rows ' + list[0].row + ' to ' + list[list.length - 1].row + '.'
    : 'No students found under the header row. Check the header row and the Student ID column.';
  var dupes = Object.keys(roster.byId).filter(function(k){ return roster.byId[k].length > 1; });
  if (dupes.length) info += ' ' + dupes.length + (dupes.length === 1 ? ' ID appears' : ' IDs appear') + ' more than once (' + dupes.slice(0, 3).join(', ') + (dupes.length > 3 ? ', …' : '') + '); those students can’t be graded until the sheet is fixed.';
  var already = list.filter(function(s){ return s.hasScores; }).length;
  if (already) info += ' ' + already + ' already ' + (already === 1 ? 'has' : 'have') + ' scores and will be skipped.';
  $('rosterInfo').textContent = info;
  var m = state.map;
  var totalHead = m.total === 'new' ? 'Total (new)' : (m.total ? 'Total' : null);
  var html = '<thead><tr><th>Row</th><th>Student ID</th><th>Name</th>' +
             m.q.map(function(c, i){ return '<th class="n">Q' + (i + 1) + '</th>'; }).join('') +
             (totalHead ? '<th class="n">' + totalHead + '</th>' : '') + '</tr></thead><tbody>';
  list.slice(0, 4).forEach(function(s){
    html += '<tr><td>' + s.row + '</td><td>' + esc(s.idRaw) + '</td><td>' + esc(s.name || '(no name)') + '</td>' +
      s.current.map(function(v){ return '<td class="n">' + esc(v || '–') + '</td>'; }).join('') +
      (totalHead ? '<td class="n">' + esc(s.totalNow || '–') + '</td>' : '') + '</tr>';
  });
  $('previewTable').innerHTML = html + '</tbody>';
}

function renderLog(){
  var entries = state.entries.slice().reverse();
  $('logWrap').hidden = !entries.length;
  $('logEmpty').hidden = !!entries.length;
  $('clearBtn').disabled = !entries.length;
  $('dlBtn').disabled = !entries.length || !roster;
  if (entries.length){
    var n = state.n;
    var head = '<thead><tr><th>Row</th><th>Student ID</th><th>Name</th>';
    for (var i = 0; i < n; i++) head += '<th class="n">Q' + (i + 1) + '</th>';
    head += '<th class="n">Total</th><th><span class="visually-hidden">Actions</span></th></tr></thead><tbody>';
    var body = entries.map(function(e){
      return '<tr' + (e.at === lastSavedAt ? ' class="fresh"' : '') + '><td>' + e.row + '</td><td>' + esc(e.id) + '</td><td>' + esc(e.name || '') + '</td>' +
        e.q.map(function(v){ return '<td class="n">' + fmt(v) + '</td>'; }).join('') +
        '<td class="n tot">' + fmt(e.total) + '</td>' +
        '<td><button type="button" class="linkbtn" data-del="' + e.at + '">Delete</button></td></tr>';
    }).join('');
    $('logTable').innerHTML = head + body + '</tbody>';
  }
  var det = $('leftDetails');
  if (!roster){ det.hidden = true; return; }
  var doneRows = {};
  state.entries.forEach(function(e){ doneRows[e.row] = true; });
  var left = roster.list.filter(function(s){ return !s.hasScores && !doneRows[s.row]; });
  det.hidden = false;
  $('leftSummary').textContent = left.length ? 'Still without scores (' + left.length + ')' : 'Everyone on the sheet has scores';
  $('leftList').innerHTML = left.map(function(s){
    return '<li><span class="lid">' + esc(s.idRaw) + '</span>' + esc(s.name || '(no name)') + '</li>';
  }).join('');
}

/* ---------- entry ---------- */
function lookup(raw){
  var id = normId(raw);
  if (!id) return { kind:'empty' };
  var hits = roster && roster.byId[id];
  if (!hits) return { kind:'missing', id:raw.trim() };
  if (hits.length > 1) return { kind:'dupe', rows:hits.map(function(h){ return h.row; }) };
  var s = hits[0];
  var entry = state.entries.filter(function(e){ return e.row === s.row; })[0];
  if (entry) return { kind:'entered', s:s, entry:entry };
  if (s.hasScores) return { kind:'onsheet', s:s };
  return { kind:'ok', s:s };
}
function showWho(strict){
  var L = lookup($('inId').value), who = $('who');
  who.className = 'who';
  $('cellId').classList.remove('bad');
  function bad(msg){ who.classList.add('error'); who.textContent = msg; $('cellId').classList.add('bad'); }
  switch (L.kind){
    case 'empty': who.textContent = ''; break;
    case 'ok':
      who.classList.add('ok');
      who.innerHTML = '<strong>' + esc(L.s.name || '(no name on the sheet)') + '</strong><span class="rowref">row ' + L.s.row + '</span>';
      break;
    case 'missing':
      if (strict) bad('No student with ID ' + L.id + ' on the sheet.');
      else who.textContent = '';
      break;
    case 'dupe': bad('This ID is on rows ' + L.rows.join(' and ') + '. Fix the sheet before grading this student.'); break;
    case 'entered': bad((L.s.name || 'This student') + ' was already entered (' + fmt(L.entry.total) + '). Delete that entry below to redo it.'); break;
    case 'onsheet': bad((L.s.name || 'This student') + ' already has scores on the sheet, so this is blocked.'); break;
  }
  return L;
}
function checkQ(i, strict){
  var ms = maxStatus();
  var r = parseHalf(qIn[i].value);
  var err = null;
  if (r.empty){ if (strict) err = 'Enter a score (0 if left blank).'; }
  else if (r.error) err = r.error + '.';
  else if (ms.vals[i] != null && r.value > ms.vals[i]) err = 'Over the max of ' + fmt(ms.vals[i]) + '.';
  qCell[i].classList.toggle('bad', !!err);
  return { ok:!err && !r.empty, value:r.value, err:err };
}
function updateTotalAndErrors(strictIdx){
  var sum = 0, all = true, errs = [];
  for (var i = 0; i < qIn.length; i++){
    var c = checkQ(i, strictIdx === 'all' || strictIdx === i);
    if (c.ok) sum += c.value; else all = false;
    if (c.err) errs.push('Q' + (i + 1) + ': ' + c.err);
  }
  var anyFilled = qIn.some(function(x){ return x.value.trim() !== ''; });
  var out = $('outTotal');
  out.textContent = anyFilled ? fmt(sum) : '–';
  out.classList.toggle('partial', !all);
  var ul = $('entryErrors'); ul.innerHTML = '';
  errs.forEach(function(t){ var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
  return { all:all, sum:sum };
}
function clearRow(){
  var id = $('inId'); if (id) id.value = '';
  qIn.forEach(function(x){ x.value = ''; });
  qCell.forEach(function(c){ c.classList.remove('bad'); });
  if ($('cellId')) $('cellId').classList.remove('bad');
  $('who').textContent = ''; $('who').className = 'who';
  $('entryErrors').innerHTML = '';
  var out = $('outTotal');
  if (out){ out.textContent = '–'; out.classList.remove('partial'); }
}
var flashTimer = null;
function flash(msg){
  var f = $('flash'); f.textContent = msg; f.hidden = false;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(function(){ f.hidden = true; }, 4500);
}
function save(){
  if (!ready()) return;
  var L = showWho(true);
  if (L.kind !== 'ok'){ $('inId').focus(); return; }
  var t = updateTotalAndErrors('all');
  if (!t.all){
    for (var i = 0; i < qIn.length; i++){ if (qCell[i].classList.contains('bad')){ qIn[i].focus(); qIn[i].select(); return; } }
    return;
  }
  var qs = qIn.map(function(x){ return parseHalf(x.value).value; });
  var total = qs.reduce(function(a, b){ return a + b; }, 0);
  if (total > 100){ flash('The total is over 100. Check the scores.'); return; }
  var at = Date.now();
  if (state.entries.length && at <= state.entries[state.entries.length - 1].at) at = state.entries[state.entries.length - 1].at + 1;
  state.entries.push({ row:L.s.row, id:L.s.idRaw, name:L.s.name, q:qs, total:total, at:at });
  lastSavedAt = at;
  persist();
  clearRow();
  render();
  flash('Saved ' + (L.s.name || L.s.idRaw) + ': ' + fmt(total) + ' of 100.');
  $('dlMsg').hidden = true;
  $('inId').focus();
}
function wireEntry(){
  var idIn = $('inId');
  idIn.addEventListener('input', function(){ showWho(false); });
  idIn.addEventListener('blur', function(){ if (this.value.trim()) showWho(true); });
  idIn.addEventListener('keydown', function(e){
    if (e.key === 'Enter'){ e.preventDefault(); var L = showWho(true); if (L.kind === 'ok' && qIn[0]) qIn[0].focus(); }
    else if (e.key === 'Escape'){ clearRow(); }
  });
  qIn.forEach(function(inp, i){
    inp.addEventListener('input', function(){ updateTotalAndErrors(-1); });
    inp.addEventListener('focus', function(){ inp.select(); });
    inp.addEventListener('keydown', function(e){
      if (e.key === 'Enter'){
        e.preventDefault();
        var c = checkQ(i, true);
        updateTotalAndErrors(i);
        if (!c.ok) return;
        if (i < qIn.length - 1) qIn[i + 1].focus(); else save();
      } else if (e.key === 'Escape'){ clearRow(); $('inId').focus(); }
    });
  });
}

/* ---------- two-click confirm ---------- */
function armed(btn, armedLabel, action){
  if (btn.dataset.armed === '1'){
    btn.dataset.armed = ''; clearTimeout(btn._t);
    if (btn._label) btn.textContent = btn._label;
    btn.classList.remove('armed');
    action(); return;
  }
  btn.dataset.armed = '1';
  btn._label = btn._label || btn.textContent;
  btn.textContent = armedLabel;
  btn.classList.add('armed');
  btn._t = setTimeout(function(){ btn.dataset.armed = ''; btn.textContent = btn._label; btn.classList.remove('armed'); }, 4000);
}

/* ---------- download ---------- */
function saveBlob(blob, filename){
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = filename; a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 4000);
}
function gradedName(name){ return String(name || 'grades.xlsx').replace(/\.xlsx$/i, '') + '_graded.xlsx'; }
function dlMsg(text, kind){
  var el = $('dlMsg'); el.textContent = text; el.className = 'dlmsg' + (kind ? ' ' + kind : ''); el.hidden = false;
}
async function download(){
  var btn = $('dlBtn');
  btn.disabled = true;
  dlMsg('Preparing the file…');
  try {
    var copy = new ExcelJS.Workbook();
    await copy.xlsx.load(b64ToBuf(state.fileB64));
    var cfg = { sheetName:state.sheetName, headerRow:state.headerRow, map:state.map };
    applyEntries(copy, cfg, state.entries);
    var stats = null, note = '';
    var ms = maxStatus();
    if (state.stats !== false && ms.ok){
      stats = addStatsSheet(copy, { sheetName:state.sheetName, headerRow:state.headerRow, map:state.map, max:ms.vals });
    }
    var out = await copy.xlsx.writeBuffer();
    if (stats){
      if (typeof JSZip !== 'undefined'){
        try { out = await addCharts(out, stats.sheetName, stats.charts); note = ' and a “' + stats.sheetName + '” sheet with charts'; }
        catch (e){ note = ' and a “' + stats.sheetName + '” sheet (the charts couldn’t be added: ' + e.message + ')'; }
      } else note = ' and a “' + stats.sheetName + '” sheet (quiz-grader-jszip.min.js didn’t load, so no charts)';
    }
    var blob = new Blob([out], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    saveBlob(blob, gradedName(state.fileName));
    dlMsg('Downloaded ' + gradedName(state.fileName) + ' with ' + state.entries.length + (state.entries.length === 1 ? ' new score' : ' new scores') + note + '.', 'ok');
  } catch (e){
    dlMsg('Couldn’t build the file: ' + (e && e.message ? e.message : 'unknown error') + '.', 'error');
  } finally {
    btn.disabled = !state.entries.length;
  }
}

/* ---------- loading a file ---------- */
async function loadFile(file){
  var fe = $('fileError');
  fe.hidden = true; fe.innerHTML = '';
  if (!file) return;
  if (!/\.xlsx$/i.test(file.name)){
    fe.innerHTML = '<li>This needs an .xlsx file. If yours is .xls or .csv, open it in Excel and save it as .xlsx.</li>';
    fe.hidden = false; return;
  }
  try {
    var buf = await file.arrayBuffer();
    var b64 = bufToB64(buf);
    await openWorkbook(buf);
    var keepStats = state.stats;
    state = freshState();
    state.stats = keepStats;
    state.fileName = file.name;
    state.fileB64 = b64;
    useSheet(wb.worksheets[0].name);
    clearRow();
    $('dlMsg').hidden = true;
    persist();
    render();
  } catch (e){
    fe.innerHTML = '<li>Couldn’t read this file. Make sure it’s a normal .xlsx workbook that isn’t password-protected.</li>';
    fe.hidden = false;
  }
}
function resetAll(){
  var keepStats = state.stats;
  state = freshState(); state.stats = keepStats;
  wb = null; ws = null; roster = null; maxCol = 0;
  try { localStorage.removeItem(STORE_KEY); } catch (e){}
  $('fields').innerHTML = ''; $('maxRow').innerHTML = '';
  buildScorebox();
  clearRow();
  $('fileInput').value = '';
  $('dlMsg').hidden = true;
  render();
}

/* ---------- events ---------- */
$('fileInput').addEventListener('change', function(e){ loadFile(e.target.files[0]); });
var drop = $('drop');
['dragenter','dragover'].forEach(function(t){ drop.addEventListener(t, function(e){ e.preventDefault(); drop.classList.add('over'); }); });
['dragleave','drop'].forEach(function(t){ drop.addEventListener(t, function(){ drop.classList.remove('over'); }); });
drop.addEventListener('drop', function(e){ e.preventDefault(); if (e.dataTransfer && e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });

$('replaceBtn').addEventListener('click', function(){
  if (!state.entries.length){ resetAll(); setTimeout(function(){ $('fileInput').focus(); }, 0); return; }
  armed(this, 'Discard ' + state.entries.length + ' entered ' + (state.entries.length === 1 ? 'score' : 'scores') + '?', resetAll);
});

$('fields').addEventListener('change', function(e){
  var t = e.target, refocus = null;
  if (t.id === 'sheetSel'){
    useSheet(t.value); refocus = 'sheetSel';
  } else if (t.id === 'headerRow'){
    var r = parseInt(t.value, 10);
    if (!(r >= 1)) r = 1;
    state.headerRow = Math.min(r, Math.max(1, ws.rowCount));
    guessAll(); rebuildAll(); refocus = 'headerRow';
  } else if (t.id === 'nQ'){
    setN(parseInt(t.value, 10) || 1);
    buildFields(); buildMaxInputs(); buildScorebox(); refocus = 'nQ';
  } else if (t.dataset.q != null){
    state.map.q[Number(t.dataset.q)] = Number(t.value);
  } else if (t.dataset.key){
    var key = t.dataset.key, v = t.value;
    state.map[key] = (key === 'total' && v === 'new') ? 'new' : Number(v);
  }
  refreshRoster(); persist(); render();
  if (refocus && $(refocus)) $(refocus).focus();
});
$('maxRow').addEventListener('input', function(e){
  var t = e.target;
  if (t.dataset.mi == null) return;
  state.max[Number(t.dataset.mi)] = t.value;
  persist(); render();
});
$('saveBtn').addEventListener('click', save);
$('dlBtn').addEventListener('click', download);
$('forgetBtn').addEventListener('click', function(){
  armed(this, 'Forget it all?', function(){ resetAll(); flash('Saved progress removed from this browser.'); });
});
$('statsChk').addEventListener('change', function(){ state.stats = this.checked; persist(); });
$('clearBtn').addEventListener('click', function(){
  armed(this, 'Clear all ' + state.entries.length + '?', function(){
    state.entries = []; persist(); render(); flash('List cleared.');
  });
});
$('logTable').addEventListener('click', function(e){
  var b = e.target.closest('button[data-del]');
  if (!b) return;
  armed(b, 'Confirm', function(){
    var at = Number(b.dataset.del);
    var gone = state.entries.filter(function(x){ return x.at === at; })[0];
    state.entries = state.entries.filter(function(x){ return x.at !== at; });
    persist(); render();
    if (gone) flash('Deleted ' + (gone.name || gone.id) + '. You can enter them again.');
  });
});

/* ---------- boot ---------- */
async function boot(){
  try { localStorage.setItem(STORE_KEY + ':probe', '1'); localStorage.removeItem(STORE_KEY + ':probe'); }
  catch (e){ storageWorks = false; }
  $('storageNote').hidden = storageWorks;
  buildScorebox();
  if (typeof ExcelJS === 'undefined'){
    $('libError').hidden = false; $('fileInput').disabled = true; render(); return;
  }
  var saved = restore();
  if (saved && saved.fileB64){
    try {
      await openWorkbook(b64ToBuf(saved.fileB64));
      state = migrate(saved);
      ws = wb.getWorksheet(state.sheetName) || wb.worksheets[0];
      state.sheetName = ws.name;
      maxCol = lastUsedCol(ws);
      if (!state.map) guessAll();
      rebuildAll();
      persist();
      if (state.entries.length) flash('Picked up where you left off: ' + state.entries.length + (state.entries.length === 1 ? ' score' : ' scores') + ' entered.');
    } catch (e){
      state = freshState(); wb = null; ws = null; roster = null;
      buildScorebox();
    }
  }
  render();
}
boot();
})();
