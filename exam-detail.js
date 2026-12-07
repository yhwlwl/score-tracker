/* One exam, one place to read its scores, ranks and saved papers. */
(function () {
  'use strict';
  var view = null, editor = null, generation = 0, exposureOwner = '', exposureSeen = new Set(), exposureObserver = null, exposureNodes = new Set();
  function observeReflection(node, source) {
    if (!node || !owner()) return;
    var key = owner() + ':' + state.token;
    if (key !== exposureOwner) { exposureOwner = key; exposureSeen.clear(); exposureNodes.clear(); if (exposureObserver) exposureObserver.disconnect(); exposureObserver = null; }
    if (exposureSeen.has(source)) return;
    if (!window.IntersectionObserver) return;
    if (!exposureObserver) exposureObserver = new IntersectionObserver(function (entries) { entries.forEach(function (entry) { if (!entry.isIntersecting || !entry.target.isConnected || exposureOwner !== owner() + ':' + state.token) return; var src=entry.target.dataset.reflectionExposure; if (!src || exposureSeen.has(src)) return; exposureSeen.add(src); track('exam_reflection_entry_shown',{source:src}); exposureNodes.forEach(function (n) { if (n.dataset.reflectionExposure === src || !n.isConnected) { exposureObserver.unobserve(n); exposureNodes.delete(n); } }); }); }, {threshold:.5});
    exposureNodes.forEach(function (n) { if (!n.isConnected) { exposureObserver.unobserve(n); exposureNodes.delete(n); } });
    node.dataset.reflectionExposure=source; exposureNodes.add(node); exposureObserver.observe(node);
  }
  var esc = function (v) { return escapeHtml(v == null ? '' : String(v)); };
  function number(v) { return v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v); }
  function fmt(v) { return v == null ? '—' : String(Math.round(v * 10) / 10); }
  function signed(v) { return (v > 0 ? '+' : '') + fmt(v); }
  function owner() { return String(state.user && state.user.id || ''); }
  function allExams() { return state.allExams || state.exams || []; }
  function currentExam() { return view && allExams().find(function (e) { return e.id === view.id; }); }
  function active(v) { return view === v && v.user === owner() && v.token === state.token && state.page === 'records'; }
  function track(event, metadata) { try { var fn = window.__scoreTrackerTrack || window.__stTrack; if (typeof fn === 'function') fn(event, metadata || {}); } catch (_) {} }
  function paperReviewAvailable() { return !!(window.ScorePaperReview && typeof window.ScorePaperReview.api === 'function' && typeof window.ScorePaperReview.mount === 'function'); }
  function leave() {
    if (window.ScoreExamReflection && !window.ScoreExamReflection.leave()) return false;
    if (editor && editor.canLeave && !editor.canLeave()) return false;
    if (editor && editor.dispose) editor.dispose();
    editor = null; generation++; return true;
  }
  function button(label, action, extra) { return '<button type="button" class="ed-button ' + (extra || '') + '" data-ed="' + esc(action) + '">' + esc(label) + '</button>'; }
  function rank(exam, subject, scope) {
    var r = rankInfoByScopeV16(exam, subject, scope), n = number(r.rank), count = number(r.participants);
    if (!(n >= 1 && Number.isInteger(n))) n = null;
    if (!(count >= 1 && Number.isInteger(count))) count = null;
    if (n !== null && count !== null && n > count) return { n: n, count: count, percent: null, invalid: true, recordedPercent: r.directPercent ? number(r.positionPercent) : null };
    var direct = r.directPercent ? number(r.positionPercent) : null;
    return { n: n, count: count, percent: direct !== null && direct >= 0 && direct <= 100 ? direct : n !== null && count !== null ? n / count * 100 : null };
  }
  function rankText(r) {
    return r.n !== null ? '第 ' + fmt(r.n) + ' 名' : r.percent !== null ? '前 ' + fmt(r.percent) + '%' : '未录入';
  }
  function rankSub(r) {
    if (r.invalid) return '共 '+fmt(r.count)+' 人'+(r.recordedPercent!==null&&r.recordedPercent!==undefined?' · 录入位比 前'+fmt(r.recordedPercent)+'%':'')+' · 名次超过人数，请核对';
    return [r.count !== null ? '共 ' + fmt(r.count) + ' 人' : r.n !== null ? '未填参考人数' : '', r.percent !== null && r.n !== null ? '前 ' + fmt(r.percent) + '%' : ''].filter(Boolean).join(' · ');
  }
  function model(exam) {
    var moduleNames = new Set((state.modulesV18 || []).map(function (m) { return m.name; }));
    var rawKeys = Object.keys(exam.scores || {}).filter(function (name) { return !moduleNames.has(name); });
    var orderFallback = ['语文', '数学', '英语', '物理', '历史', '化学', '生物', '地理', '政治'];
    var keys = typeof window !== 'undefined' && typeof window.sortSubjectNames === 'function'
      ? window.sortSubjectNames(rawKeys)
      : rawKeys.slice().sort(function (a, b) {
          var ai = orderFallback.indexOf(a), bi = orderFallback.indexOf(b);
          return (ai >= 0 ? ai : 1000 + rawKeys.indexOf(a)) - (bi >= 0 ? bi : 1000 + rawKeys.indexOf(b));
        });
    var rows = keys.map(function (name) {
      var s = exam.scores[name], actual = number(examScore(exam, name, 'actual')), max = number(examMax(exam, name));
      if(finalOnlySubjectV62(name)&&number(s.actual)===null&&number(s.raw)!==null)max=number(s.rawMax)||max;
      return { name: name, actual: actual, max: max, raw: number(s.raw), rawMax: number(s.rawMax) || max,
        fallback: number(s.actual) === null && actual !== null, target: number(s.target), excluded: !!s.excludeFromTotal,
        rate: actual !== null && actual >= 0 && max > 0 && actual <= max ? actual / max * 100 : null,
        year: rank(exam, name, 'year'), class: rank(exam, name, 'class') };
    });
    var included = rows.filter(function (r) { return !r.excluded; }), scored = included.filter(function (r) { return r.actual !== null; });
    var manual = number(exam.total_actual_score), complete = included.length > 0 && scored.length === included.length;
    var max = included.every(function (r) { return r.max > 0; }) ? included.reduce(function (n, r) { return n + r.max; }, 0) : null;
    var total = manual !== null ? manual : scored.length ? scored.reduce(function (n, r) { return n + r.actual; }, 0) : null;
    var target = included.length && included.every(function (r) { return r.target !== null; }) ? included.reduce(function (n, r) { return n + r.target; }, 0) : null;
    return { rows: rows, included: included, scored: scored, complete: complete, manual: manual !== null, max: max, total: total,
      rate: manual === null && complete && max > 0 && included.every(function (r) { return r.rate !== null; }) ? total / max * 100 : null,
      gap: manual === null && complete && target !== null ? total - target : null,
      year: rank(exam, '总分', 'year'), class: rank(exam, '总分', 'class') };
  }
  var quadrants = {
    strength: { title: '优势巩固', text: '得分率较高，排名也较靠前。保留有效方法。', color: '#2b886d' },
    potential: { title: '抢分突破', text: '排名较靠前，卷面仍有失分空间。优先找可追回的分。', color: '#427cc4' },
    compete: { title: '竞争提升', text: '得分率较高，排名相对靠后。关注区分度较高的题。', color: '#aa761c' },
    support: { title: '优先补强', text: '得分率和排名都相对靠后。先补基础与常见失分。', color: '#b56862' },
    neutral: { title: '接近均值', text: '至少一项指标位于均值线上，结合具体试题判断。', color: '#7b8493' }
  };
  function quadrantData(m, scope) {
    var eligible = m.included.filter(function (r) { return r.rate !== null && r[scope].percent !== null; });
    var meanRate = eligible.reduce(function (sum, r) { return sum + r.rate; }, 0) / eligible.length;
    var meanPosition = eligible.reduce(function (sum, r) { return sum + r[scope].percent; }, 0) / eligible.length;
    return { mode: 'performance', palette: quadrants, rate: meanRate, position: meanPosition, points: eligible.map(function (r, i) {
      var x = r.rate - meanRate, y = meanPosition - r[scope].percent;
      var group = Math.abs(x) < 0.000001 || Math.abs(y) < 0.000001 ? 'neutral' : x > 0 ? y > 0 ? 'strength' : 'compete' : y > 0 ? 'potential' : 'support';
      return { row: r, index: i + 1, x: x, y: y, group: group };
    }) };
  }
  var movementGroups = {
    strength: { title: '优势上升', text: '当前排名相对靠前，最近也在进步。继续保持有效的方法。', color: '#2b886d' },
    potential: { title: '优势回落', text: '当前仍是相对优势科目，最近出现回落。对照试题找找失分变化。', color: '#aa761c' },
    compete: { title: '弱科改善', text: '当前排名相对靠后，但最近正在改善。继续观察有效的练习方法。', color: '#427cc4' },
    support: { title: '优先关注', text: '当前排名相对靠后，最近也在回落。优先核对失分原因。', color: '#b56862' },
    neutral: { title: '持平或临界', text: '变化基本持平，或当前排名位于强弱科分界线上，结合具体试题判断。', color: '#7b8493' }
  };
  function median(values) {
    if (!values.length) return null;
    var sorted = values.slice().sort(function (a, b) { return a - b; }), mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }
  function validDate(value) { return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value; }
  function movementData(exam, m, scope, windowSize, sameCategory) {
    var current = m.included.filter(function (r) { return r[scope].percent !== null; });
    var divider = median(current.map(function (r) { return r[scope].percent; }));
    var category = String(exam.grade_level || '').trim();
    var candidates = validDate(exam.exam_date) ? allExams().filter(function (e) {
      return e.id !== exam.id && !e.is_hidden && validDate(e.exam_date) && e.exam_date < exam.exam_date && (!sameCategory || String(e.grade_level || '').trim() === category);
    }).slice().sort(function (a, b) { return b.exam_date.localeCompare(a.exam_date) || String(b.created_at || '').localeCompare(String(a.created_at || '')) || String(b.id).localeCompare(String(a.id)); }) : [];
    var points = [], missing = [], required = windowSize === 'recent' ? 2 : 1;
    m.included.forEach(function (r) {
      if (r[scope].percent === null) {
        missing.push({ row: r, reason: r[scope].invalid ? '名次与人数不一致' : '缺少本次位比（请补名次与人数）' }); return;
      }
      // Use actual exam dates, not the manually arranged record order. Same-day records do not imply a sequence.
      var dates = new Set(), history = [];
      candidates.forEach(function (e) {
        var row = e.scores && e.scores[r.name]; if (!row || row.excludeFromTotal || dates.has(e.exam_date)) return;
        var info = rank(e, r.name, scope); if (info.percent === null) return;
        dates.add(e.exam_date); history.push({ exam: e, info: info });
      });
      if (history.length < required) { missing.push({ row: r, reason: required === 2 ? '近3次趋势需要本次及之前2次可比排名，目前共 ' + (history.length + 1) + ' 次' : '没有更早的' + (sameCategory ? '同分类、' : '') + '同科目、同排名范围的有效排名' }); return; }
      var observations = history.slice(0, required).reverse().concat([{ exam: exam, info: r[scope] }]);
      var x;
      if (required === 1) x = observations[0].info.percent - r[scope].percent;
      else {
        // Fit by exam sequence, never by the irregular days between exams. Positive means moving forward.
        var center = (observations.length - 1) / 2, mean = observations.reduce(function (n, o) { return n + o.info.percent; }, 0) / observations.length;
        var numerator = 0, denominator = 0;
        observations.forEach(function (o, i) { numerator += (i - center) * (o.info.percent - mean); denominator += (i - center) * (i - center); });
        x = -numerator / denominator;
      }
      var y = divider - r[scope].percent;
      var group = Math.abs(x) < 0.005 || Math.abs(y) < 0.000001 ? 'neutral' : y > 0 ? x > 0 ? 'strength' : 'potential' : x > 0 ? 'compete' : 'support';
      points.push({ row: r, index: points.length + 1, x: x, y: y, group: group, observations: observations });
    });
    return { mode: 'movement', palette: movementGroups, position: divider, positions: current.map(function (r) { return r[scope].percent; }), currentCount: current.length, points: points, missing: missing, windowSize: windowSize, sameCategory: !!sameCategory };
  }
  function fmtChange(value) { return String(Math.round((value + Number.EPSILON) * 100) / 100); }
  function changeText(point, recent) { return Math.abs(point.x) < 0.005 ? '基本持平' : (point.x > 0 ? '进步 ' : '退步 ') + fmtChange(Math.abs(point.x)) + (recent ? ' 个百分点 / 场' : ' 个百分点'); }
  function metric(label, value, sub) { return '<div class="ed-metric"><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong><small>' + esc(sub || '') + '</small></div>'; }
  function header(exam) {
    return '<div class="ed-top">' + button(view && view.originPage === 'home' ? '← 返回首页' : view && view.originPage === 'stats' ? '← 返回题型分析' : '← 返回考试记录', 'back') + button('编辑 / 补录', 'edit') + '</div><header class="ed-heading"><span class="ed-eyebrow">单次考试详情</span><h1 tabindex="-1">' + esc(exam.name) + '</h1><p>' + esc(fmtYearDate(exam.exam_date) + (exam.end_date && exam.end_date !== exam.exam_date ? ' — ' + fmtYearDate(exam.end_date) : '') + ' · ' + (exam.grade_level || '未分类')) + (exam.is_hidden ? ' · 已从趋势图隐藏，仍可查看完整记录' : '') + '</p></header>';
  }
  function overview(exam, m) {
    var totalLabel = m.manual ? '已录入总分' : m.complete ? '本次总分' : '已录入科目小计';
    var totalSub = m.manual ? '使用手动填写的总分' : '计入总分的 ' + m.scored.length + ' / ' + m.included.length + ' 科已出分';
    var rateSub = m.manual ? '手动总分不推算满分与得分率' : m.complete ? '总分 ÷ 本次各科满分之和' : '全部计分科目出分后计算';
    var extra = [['city_rank','city_participants','市排名'],['district_rank','district_participants','区排名']].map(function (pair) {
      var r = number(exam[pair[0]]), n = number(exam[pair[1]]); return r > 0 || n > 0 ? '<span>' + pair[2] + ' <b>' + (r > 0?'第 '+fmt(r)+' 名':'未录入名次') + '</b>' + (n > 0 ? ' / ' + fmt(n) + ' 人' : '') + '</span>' : '';
    }).join('');
    var rawTotal=number(exam.total_raw_score);if(rawTotal!==null)extra+='<span>原始总分 <b>'+esc(String(rawTotal))+'</b></span>';extra+=referenceSummary(exam,'总分');
    var explicit=exam.exam_goals?.items?.total;
    var targetText = explicit||m.gap === null ? '' : m.gap >= 0 ? '已达到本次总目标' + (m.gap ? '，超出 ' + fmt(m.gap) + ' 分' : '') : '距离本次总目标还差 ' + fmt(-m.gap) + ' 分';
    return '<section class="ed-overview" aria-label="考试整体概况"><div class="ed-metrics">' +
      metric(totalLabel, fmt(m.total), totalSub) + metric('总得分率', m.rate === null ? '—' : fmt(m.rate) + '%', rateSub) +
      metric('年级排名', rankText(m.year), rankSub(m.year)) + metric('班级排名', rankText(m.class), rankSub(m.class)) +
      '</div>' + (targetText || extra || explicit ? '<div class="ed-context">' + (targetText ? '<span>' + targetText + '</span>' : '') + (explicit?goalSummary(exam,'total',null):'')+extra + '</div>' : '') +
      '<nav class="ed-nav" aria-label="考试详情目录">' + button('各科成绩', 'jump:scores') + button('本场变化', 'jump:changes') + button('强弱科四象限', 'jump:quadrants') + button('考后反思', 'jump:reflection', 'ed-reflection-nav') + (paperReviewAvailable() ? button('已录入试题', 'jump:papers') : '') + '</nav></section>';
  }
  function cell(label, text) { return '<td data-label="' + label + '">' + text + '</td>'; }
  function rankCell(r) { return '<span>' + esc(rankText(r)) + '</span><small>' + esc(rankSub(r)) + '</small>'; }
  // The saved reference value can exist even if it is no longer comparable
  // (e.g. a subject's full marks or a combination's membership changed).
  function referenceSummary(exam,name){
    var api=window.ScoreAverages,key=api?.key(name)||(name==='总分'?'total':'s:'+name),saved=exam.averages?.[key];if(!saved)return '';
    var list=[['year','年级均分'],['yearMax','年级最高分'],['class','班级均分'],['classMax','班级最高分'],['undergraduate','本科线'],['specialCutoff','特控线']].map(function(p){
      var v=number(saved[p[0]]);if(v===null)return '';var cutoff=p[0]==='undergraduate'||p[0]==='specialCutoff',personal=cutoff&&api?api.finalScore(exam,name):null,line=cutoff&&api?api.value(exam,name,p[0],false):null;var gap=personal!==null&&line!==null?signed(personal-line)+' 分':'';return '<span class="ed-saved-item"><span>'+p[1]+'</span> <b>'+esc(String(v))+'</b>'+(gap?' <small>（'+esc(gap)+'）</small>':'')+'</span>';
    }).filter(Boolean);
    if(!list.length)return '';
    var comparable=!!api&&saved.basis===api.basis(exam,name);
    return '<div class="ed-saved-reference">'+list.join('')+(!comparable?'<small>原录入口径可能不同，仅展示原记录。</small>':'')+'</div>';
  }
  function goalSummary(exam,key,row){
    var api=window.ScoreExamGoalReview,G=window.ScoreExamGoals;
    var g=api?.goalOf(exam,key,false)||(row&&row.target!==null?{score:row.target,max:row.max}:null);
    if(!g)return '未设置';
    var actual=key.startsWith('s:')?api?.subjectActual(exam,key.slice(2)):api?.groupActual(exam,key);
    var bits=[];
    function status(kind){
      var result=actual&&G?.evaluate(g,actual,kind);
      if(!result)return '待补录';
      if(result.met)return '已达标';
      var unit=kind==='score'?(number(g.max)===number(actual.max)?'分':'个百分点'):g.rankType==='number'?'名':'个百分点';
      return '差'+fmt(Math.abs(result.gap))+unit;
    }
    if(number(g.score)!==null)bits.push('<span class="ed-saved-goal"><b>分数 '+esc(String(g.score))+(number(g.max)!==null?' / '+esc(String(g.max)):'')+'</b><small>'+esc(status('score'))+'</small></span>');
    if(number(g.rank)!==null)bits.push('<span class="ed-saved-goal"><b>排名 前'+esc(String(g.rank))+(g.rankType==='percent'?'%':'名')+'</b><small>'+esc(status('rank'))+'</small></span>');
    return bits.join('')||'未设置';
  }
  function referenceCards(exam,m) {
    var api=window.ScoreAverages;if(!api)return '';
    var subjects=[{name:'总分',actual:m.total,max:m.manual?null:m.max}].concat(m.rows);
    (state.modulesV18||[]).filter(function(mod){return (exam.moduleIds||[]).includes(mod.id);}).forEach(function(mod){var rows=mod.subjects.map(function(n){return m.rows.find(function(r){return r.name===n;});});subjects.push({name:mod.name,actual:api.finalScore(exam,mod.name),max:rows.every(function(r){return r&&r.max>0;})?rows.reduce(function(n,r){return n+r.max;},0):null});});
    var cards=subjects.map(function(r){
      var personal=api.finalScore(exam,r.name);if(personal===null||r.actual===null||Math.abs(personal-r.actual)>0.000001)return '';
      var panels=['year','class'].map(function(scope){
        var mean=api.value(exam,r.name,scope,false),top=api.value(exam,r.name,scope+'Max',false);
        if(mean===null&&top===null)return '';
        var dots=[{label:'我的',v:personal,color:'var(--accent)'},{label:'均分',v:mean,color:'#d38429'},{label:'最高',v:top,color:'#369b85'}].filter(function(d){return d.v!==null;});
        return '<div class="ed-ref-panel" data-reference-scope="'+scope+'">'+(r.max>0&&dots.every(function(d){return d.v>=0&&d.v<=r.max;})?'<div class="ed-ref-track"><i style="width:'+personal/r.max*100+'%"></i>'+dots.map(function(d){return '<b style="left:'+d.v/r.max*100+'%;background:'+d.color+'"></b>';}).join('')+'</div><div class="ed-ref-axis"><span>0</span><span>'+fmt(r.max)+'</span></div>':'')+'<div class="ed-ref-values">'+dots.map(function(d){return '<span><i style="background:'+d.color+'"></i>'+d.label+' <strong>'+fmt(d.v)+'</strong></span>';}).join('')+'</div><div class="ed-ref-diff">'+(mean===null?'':'<span>较均分 '+signed(personal-mean)+' 分</span>')+(top===null||top<personal?'':'<span>距最高分 '+fmt(top-personal)+' 分</span>')+'</div></div>';
      });
      if(!panels.some(Boolean))return '';
      var year=!!panels[0],cls=!!panels[1];
      return '<article class="ed-ref-card" data-ref-selected="'+(year?'year':'class')+'"><div class="ed-ref-head"><strong>'+esc(r.name)+'</strong><span>'+fmt(personal)+(r.max>0?' / '+fmt(r.max):'')+'</span></div><div class="ed-ref-switch">'+(year?'<button type="button" data-reference-toggle="year" aria-pressed="true">年级</button>':'')+(cls?'<button type="button" data-reference-toggle="class" aria-pressed="'+(!year)+'">班级</button>':'')+'</div>'+panels.join('')+'</article>';
    }).filter(Boolean);
    return cards.length?'<details class="ed-combinations ed-reference-charts"><summary>参考成绩对比图</summary><div class="ed-ref-grid">'+cards.join('')+'</div></details>':'';
  }
  function scores(exam, m) {
    var hasAverages = m.rows.some(function(r){return !!referenceSummary(exam,r.name);});
    return '<section class="ed-section" id="ed-scores" tabindex="-1"><div class="ed-section-head"><div><span class="ed-eyebrow">01 / 成绩</span><h2>各科得分与排名</h2><p>已录入的分数、排名、目标和参考成绩。</p></div></div>' +
      (m.rows.length ? '<div class="ed-table-wrap"><table class="ed-table"><thead><tr>' + ['科目','最终分 / 满分','得分率','目标 / 差值','年级排名','班级排名'].concat(hasAverages ? ['参考成绩'] : []).map(function (s) { return '<th scope="col">' + s + '</th>'; }).join('') + '</tr></thead><tbody>' + m.rows.map(function (r) {
        return '<tr><th scope="row">' + esc(r.name) + (r.excluded ? '<small>统计项 · 不计总分</small>' : '') + '</th>' +
          cell('最终分', '<b>' + fmt(r.actual) + '</b> / ' + fmt(r.max) + (r.fallback && !finalOnlySubjectV62(r.name) ? '<small>同满分原始分</small>' : '') + (r.raw!==null?'<small>原始分 '+esc(String(r.raw))+(finalOnlySubjectV62(r.name)||(r.rawMax>0&&r.rawMax!==r.max)?' / '+esc(String(r.rawMax??'—')):'')+'</small>':'')) +
          cell('得分率', r.rate === null ? '—' : fmt(r.rate) + '%') +
          cell('目标', goalSummary(exam,'s:'+r.name,r)) +
          cell('年级排名', rankCell(r.year)) + cell('班级排名', rankCell(r.class)) + (hasAverages ? cell('参考成绩', referenceSummary(exam,r.name) || '—') : '') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<p class="ed-empty">还没有科目数据，点击“编辑 / 补录”添加成绩。</p>') + (window.ScoreQuestionTypes ? window.ScoreQuestionTypes.detail(exam) : '') + combinations(exam, m) + referenceCards(exam,m) + '</section>';
  }
  function combinations(exam, m) {
    var selected = (state.modulesV18 || []).filter(function (mod) { return (exam.moduleIds || []).includes(mod.id); });
    if (!selected.length) return '';
    var ranks = exam.moduleRanks || {};
    if (!Object.keys(ranks).length) { try { ranks = JSON.parse(localStorage.getItem('st_moduleranks_v25_' + (state.user.username || 'anon')) || '{}')[exam.exam_date + '|' + exam.name] || {}; } catch (_) {} }
    return '<details class="ed-combinations" open><summary>科目组合 <span>' + selected.length + ' 组</span></summary><div class="ed-combo-grid">' + selected.map(function (mod) {
      var members = mod.subjects.map(function (s) { return m.rows.find(function (r) { return r.name === s; }); });
      var complete = members.length > 0 && members.every(function (r) { return r && r.actual !== null; });
      var total = complete ? members.reduce(function (n, r) { return n + r.actual; }, 0) : null, mr = ranks[mod.id] || {}, max=members.every(function(r){return r&&r.max>0;})?members.reduce(function(n,r){return n+r.max;},0):null, raw=members.length&&members.every(function(r){return r&&r.raw!==null;})?members.reduce(function(n,r){return n+r.raw;},0):null;
      return '<article><h3>' + esc(mod.name) + '</h3><p>' + esc(mod.subjects.join(' + ')) + '</p><b>' + (total === null ? '科目分数待补齐' : fmt(total)+(max>0?' / '+fmt(max):' 分')) + '</b>' + [['yearRank','yearParticipants','年排','yearPositionPercent'],['classRank','classParticipants','班排','classPositionPercent']].map(function (pair) {
        var n = number(mr[pair[0]]), people = number(mr[pair[1]]), pct=number(mr[pair[3]]); if(pct===null&&n>0&&people>=n)pct=n/people*100;var bits=[n!==null?'第 '+fmt(n)+' 名':'',people!==null?'共 '+fmt(people)+' 人':'',pct!==null?'前 '+fmt(pct)+'%':''].filter(Boolean);return bits.length?'<small>'+pair[2]+' '+bits.join(' · ')+'</small>':'';
      }).join('')+(raw!==null?'<small>原始分 '+fmt(raw)+'</small>':'')+'<div class="ed-combo-goals">'+(window.ScoreExamGoalReview?.goalOf(exam,'m:'+mod.id,false)?goalSummary(exam,'m:'+mod.id,null):'')+'</div>'+referenceSummary(exam,mod.name)+'</article>';
    }).join('') + '</div></details>';
  }
  function plot(data) {
    var movement = data.mode === 'movement', palette = data.palette;
    var compact = window.matchMedia && window.matchMedia('(max-width:620px)').matches;
    var host = document.getElementById('ed-quadrants'), box = host && window.getComputedStyle(host);
    var W = compact ? Math.max(240, Math.round(host.clientWidth - parseFloat(box.paddingLeft || 0) - parseFloat(box.paddingRight || 0))) : 660;
    var H = compact ? 300 : 430, left = compact ? 45 : 85, right = compact ? W - 18 : 575;
    var top = compact ? 22 : 62, bottom = compact ? 252 : 340, tickY = compact ? 278 : 365;
    var points = data.points, maxX = Math.max(10, Math.ceil(Math.max.apply(null, points.map(function (p) { return Math.abs(p.x); })) / 10) * 10), maxY = Math.max(10, Math.ceil(Math.max.apply(null, points.map(function (p) { return Math.abs(p.y); })) / 10) * 10);
    var low = 0, high = 100;
    if (movement) {
      var min = Math.min.apply(null, data.positions), max = Math.max.apply(null, data.positions), pad = Math.max(2, (max - min) * .15);
      low = Math.max(0, Math.floor((min - pad) / 5) * 5); high = Math.min(100, Math.ceil((max + pad) / 5) * 5);
      if (high - low < 10) { high = Math.min(100, low + 10); low = Math.max(0, high - 10); }
    }
    function positionY(value) { return top + (value - low) / (high - low) * (bottom - top); }
    var cx = (left + right) / 2, cy = movement ? positionY(data.position) : (top + bottom) / 2;
    var sx = (right - left) / 2 / maxX, sy = (bottom - top) / 2 / maxY, marks = '';
    function yFor(p) { return movement ? positionY(p.row[view.scope].percent) : cy - p.y * sy; }
    [-1, -.5, .5, 1].forEach(function (t) {
      var x = cx + t * (right - left) / 2;
      marks += '<line x1="' + x + '" y1="' + top + '" x2="' + x + '" y2="' + bottom + '" class="ed-grid-line"/><text x="' + x + '" y="' + tickY + '" text-anchor="middle">' + signed(t * maxX) + '</text>';
    });
    (movement ? [0, .25, .5, .75, 1] : [-1, -.5, 0, .5, 1]).forEach(function (t) {
      var position = low + t * (high - low), y = movement ? positionY(position) : cy - t * (bottom - top) / 2;
      marks += '<line x1="' + left + '" y1="' + y + '" x2="' + right + '" y2="' + y + '" class="ed-grid-line"/><text x="' + (left - 9) + '" y="' + (y + 4) + '" text-anchor="end">' + (movement ? fmtChange(position) + '%' : signed(t * maxY)) + '</text>';
    });
    var groups = new Map(); points.forEach(function (p) { var key = p.x.toFixed(6) + '|' + p.y.toFixed(6); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(p); });
    var dots = Array.from(groups.values()).map(function (ps) {
      var p = ps[0], label = ps.map(function (p) { return p.row.name; }).join('、'), x = cx + p.x * sx, y = yFor(p);
      return '<g role="button" tabindex="0" aria-label="' + esc(label + '，查看科目表现') + '" data-ed-point="' + p.index + '"><title>' + esc(label) + '</title><circle cx="' + x + '" cy="' + y + '" r="' + (compact ? 10 : 13) + '" fill="' + palette[p.group].color + '"/><text x="' + x + '" y="' + y + '" text-anchor="middle" dominant-baseline="central" class="ed-dot-number">' + (ps.length > 1 ? ps.length + (compact ? '' : '科') : p.index) + '</text></g>';
    }).join('');
    var xLabel = movement ? data.windowSize === 'recent' ? '← 退步 / 进步 →（百分点 / 场）' : '← 退步 / 进步 →（百分点）' : '得分率较均值（百分点）→';
    var accessible = movement ? '当前排名与变化四象限。上方排名较靠前，右侧正在进步，左侧正在退步。' : '本次考试强弱科四象限。右侧得分率较高，上方排名较靠前。';
    var regions = '<rect x="' + left + '" y="' + top + '" width="' + (cx - left) + '" height="' + (cy - top) + '" fill="' + palette.potential.color + '0a"/><rect x="' + cx + '" y="' + top + '" width="' + (right - cx) + '" height="' + (cy - top) + '" fill="' + palette.strength.color + '0a"/><rect x="' + left + '" y="' + cy + '" width="' + (cx - left) + '" height="' + (bottom - cy) + '" fill="' + palette.support.color + '0a"/><rect x="' + cx + '" y="' + cy + '" width="' + (right - cx) + '" height="' + (bottom - cy) + '" fill="' + palette.compete.color + '0a"/>';
    return '<svg class="ed-quadrant" data-layout="' + (compact ? 'compact' : 'wide') + '" viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="' + accessible + '详细数值见下方科目按钮。">' + regions + marks + '<path d="M' + left + ' ' + cy + 'H' + right + 'M' + cx + ' ' + top + 'V' + bottom + '" class="ed-axis"/><text x="' + cx + '" y="' + tickY + '" text-anchor="middle">0</text>' +
      (compact ? '' : '<text class="ed-axis-label" x="330" y="410" text-anchor="middle">' + xLabel + '</text><text class="ed-axis-label" transform="translate(16 201) rotate(-90)" text-anchor="middle">' + (movement ? '当前排名位比（越上越好）' : '排名较均值领先（百分点）→') + '</text>') + dots + '</svg>';
  }
  function quadrantsHtml(m, scope, d) {
    var movement = d.mode === 'movement', scopeName = scope === 'year' ? '年级' : '班级', palette = d.palette;
    var missing = movement ? d.missing : m.included.filter(function (r) { return !d.points.some(function (p) { return p.row === r; }); }).map(function (r) { return { row: r, reason: r.rate === null ? '缺少有效最终分或满分' : r[scope].invalid ? '名次与人数不一致' : '缺少' + scopeName + '位比（请补名次与人数）' }; });
    var ready = movement ? d.currentCount >= 2 && d.points.length > 0 : d.points.length >= 2;
    var modes = '<div class="ed-scope" role="group" aria-label="四象限视图">' + [['movement','排名与变化'],['performance','本次表现']].map(function (pair) { return '<button type="button" data-ed-mode="' + pair[0] + '" aria-pressed="' + (d.mode === pair[0]) + '">' + pair[1] + '</button>'; }).join('') + '</div>';
    var range = '<div class="ed-scope" role="group" aria-label="四象限排名范围">' + ['year','class'].map(function (s) { return '<button type="button" data-ed-scope="' + s + '" aria-pressed="' + (s === scope) + '">' + (s === 'year' ? '按年级' : '按班级') + '</button>'; }).join('') + '</div>';
    var method = movement ? '纵轴显示本次' + scopeName + '位比，以本次 ' + d.currentCount + ' 科位比中位数 <b>前 ' + fmt(d.position) + '%</b> 划分个人相对强弱。横轴以 0 为界，右进步、左退步。' + (d.windowSize === 'recent' ? '近3次趋势包含本次，按考试场次计算平均变化，不按间隔天数计算。' : '变化 = 上一次可比考试位比 − 本次位比。') + '只比较更早、' + (d.sameCategory ? '同分类、' : '') + '同科目、同排名范围的有效排名；已隐藏考试不参与历史比较，同一天不推断先后。变化四舍五入到 0.01 个百分点后为 0，标为基本持平。' : '以这 ' + d.points.length + ' 科的平均得分率 <b>' + fmt(d.rate) + '%</b>、平均' + scopeName + '位比 <b>前 ' + fmt(d.position) + '%</b> 为分界。各科等权，仅反映本次考试内的相对强弱，不代表试卷难度或长期水平。均值线上的科目标为“接近均值”。';
    var empty = movement ? d.currentCount < 2 ? '本次至少需要 2 门科目的有效' + scopeName + '位比，才能划分个人相对强弱。补充名次与参考人数，或直接填写位比即可。' : d.windowSize === 'recent' ? '还没有科目具备本次及之前2次的可比排名，可以先切换“较上次”，或查看“本次表现”。' : '还没有科目具备更早的可比排名，可以先查看“本次表现”。缺少历史不会记作持平。' : '至少需要 2 门科目的有效得分率和' + scopeName + '位比。补充名次与参考人数，或直接填写位比即可。';
    return '<div class="ed-section-head"><div><span class="ed-eyebrow">03 / 强弱科</span><h2>' + (movement ? '各科排名与变化' : '这一场，哪些科目值得重点关注') + '</h2><p>' + (movement ? '越靠上，当前排名越靠前；越靠右，最近进步越明显。' : '越靠右，得分率越高；越靠上，在同范围考生中排名越靠前。') + '</p></div></div><div class="ed-chart-controls">' + modes + range + (movement ? '<label class="ed-window">比较分类<select data-ed-category aria-label="排名变化比较分类"><option value="all" ' + (d.sameCategory ? '' : 'selected') + '>全部分类</option><option value="same" ' + (d.sameCategory ? 'selected' : '') + '>仅同分类</option></select></label><label class="ed-window">比较口径<select data-ed-window aria-label="排名变化比较口径"><option value="previous" ' + (view.trendWindow !== 'recent' ? 'selected' : '') + '>较上次可比考试</option><option value="recent" ' + (view.trendWindow === 'recent' ? 'selected' : '') + '>近3次趋势</option></select></label>' : '') + '</div>' +
      (!ready ? '<div class="ed-empty"><h3>' + (movement ? '暂时无法比较排名变化' : '还差一点数据，就能比较各科表现') + '</h3><p>' + empty + '</p>' + (movement ? '<button type="button" class="ed-button" data-ed-mode="performance">查看本次表现</button>' : button('补录成绩与排名', 'edit')) + '</div>' :
        '<div class="ed-chart-layout"><div>' + plot(d) + '<div class="ed-quadrant-key" aria-label="四象限区域说明">' + [['potential','左上'],['strength','右上'],['support','左下'],['compete','右下']].map(function (item) { return '<span><i style="background:' + palette[item[0]].color + '"></i><small>' + item[1] + '</small>' + palette[item[0]].title + '</span>'; }).join('') + '</div><p class="ed-chart-caption">' + (movement ? '横轴：位比变化（' + (d.windowSize === 'recent' ? '百分点 / 场' : '百分点') + '）；纵轴：本次排名位比。' : '横轴：得分率较均值；纵轴：排名位比相对均值的领先程度。') + '</p><div class="ed-point-list">' + d.points.map(function (p) { return '<button type="button" data-ed-point="' + p.index + '" aria-pressed="false"><i style="background:' + palette[p.group].color + '">' + p.index + '</i>' + esc(p.row.name) + '</button>'; }).join('') + '</div></div><aside class="ed-inspect" aria-live="polite"></aside></div>' +
        '<div class="ed-quadrant-groups">' + ['strength','potential','compete','support'].map(function (key) { var names = d.points.filter(function (p) { return p.group === key; }).map(function (p) { return p.row.name; }); return '<article><h3><i style="background:' + palette[key].color + '"></i>' + palette[key].title + '</h3><b>' + (names.length ? esc(names.join('、')) : '暂无科目') + '</b><p>' + palette[key].text + '</p></article>'; }).join('') + '</div><details class="ed-method"><summary>分界与比较说明</summary><p>' + method + '</p></details>') +
      (missing.length ? '<details class="ed-missing"><summary>' + missing.length + ' 科暂未参与' + (movement ? '变化比较' : '四象限') + '</summary><ul>' + missing.map(function (item) { return '<li>' + esc(item.row.name) + '：' + esc(item.reason) + '</li>'; }).join('') + '</ul></details>' : '') +
      (m.rows.some(function (r) { return r.excluded; }) ? '<p class="ed-method">“不计总分”的统计项保留在成绩表中，不参与强弱科比较。</p>' : '');
  }
  function bindQuadrants(exam, m) {
    var host = document.querySelector('#ed-quadrants'); if (!host) return;
    var d = view.chartMode === 'performance' ? quadrantData(m, view.scope) : movementData(exam, m, view.scope, view.trendWindow || 'previous', view.sameCategory === true);
    host.innerHTML = quadrantsHtml(m, view.scope, d);
    function select(index, userInitiated) {
      var p = d.points.find(function (p) { return p.index === Number(index); }), inspect = host.querySelector('.ed-inspect'); if (!p || !inspect) return;
      var r = p.row, scopeName = view.scope === 'year' ? '年级' : '班级', movement = d.mode === 'movement'; view.pointName = r.name;
      if (userInitiated) track('exam_detail_quadrant_subject_selected', { mode: d.mode, scope: view.scope });
      var history = movement ? '<ol class="ed-history">' + p.observations.map(function (o, i) { return '<li><span>' + esc((i === p.observations.length - 1 ? '本次 · ' : '') + o.exam.name) + '</span><small>' + esc(fmtYearDate(o.exam.exam_date)) + '</small><b>' + esc(rankText(o.info)) + '</b>' + (o.info.n !== null ? '<small>' + esc(rankSub(o.info)) + '</small>' : '') + '</li>'; }).join('') + '</ol>' : '';
      inspect.innerHTML = '<span class="ed-eyebrow">科目观察</span><h3>' + esc(r.name) + '</h3><span class="ed-tag" style="color:' + d.palette[p.group].color + '">' + d.palette[p.group].title + '</span><dl>' +
        (movement ? '<div><dt>' + scopeName + '排名</dt><dd>' + esc(rankText(r[view.scope])) + '</dd></div>' : '<div><dt>最终分 / 满分</dt><dd>' + fmt(r.actual) + ' / ' + fmt(r.max) + '</dd></div><div><dt>得分率</dt><dd>' + fmt(r.rate) + '%</dd></div>') +
        '<div><dt>本次' + scopeName + '位比</dt><dd>前 ' + fmt(r[view.scope].percent) + '%</dd></div>' + (movement ? '<div><dt>' + (d.windowSize === 'recent' ? '近3次趋势' : '较上次') + '</dt><dd class="ed-change">' + changeText(p, d.windowSize === 'recent') + '</dd></div>' : '') + '</dl><p>' + d.palette[p.group].text + '</p>' + history + '<small>' + (movement ? '强弱科按本次各科位比中位数划分。' : '相对本次参与比较的各科均值。') + '</small>';
      host.querySelectorAll('button[data-ed-point]').forEach(function (el) { el.setAttribute('aria-pressed', String(el.dataset.edPoint === String(index))); });
    }
    host.querySelectorAll('[data-ed-point]').forEach(function (el) { el.onclick = function () { select(el.dataset.edPoint, true); }; if (el.tagName.toLowerCase() === 'g') el.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(el.dataset.edPoint, true); } }; });
    host.querySelectorAll('[data-ed-scope]').forEach(function (b) { b.onclick = function () { view.scope = b.dataset.edScope; track('exam_detail_quadrant_scope_changed', { scope: view.scope }); bindQuadrants(exam, m); document.querySelector('[data-ed-scope="' + view.scope + '"]').focus(); }; });
    host.querySelectorAll('[data-ed-mode]').forEach(function (b) { b.onclick = function () { view.chartMode = b.dataset.edMode; track('exam_detail_quadrant_mode_changed', { mode: view.chartMode }); bindQuadrants(exam, m); host.querySelector('[data-ed-mode="' + view.chartMode + '"]').focus(); }; });
    var categorySelect = host.querySelector('[data-ed-category]'); if (categorySelect) categorySelect.onchange = function () { view.sameCategory = categorySelect.value === 'same'; track('exam_detail_quadrant_category_scope_changed', { same_category: view.sameCategory }); bindQuadrants(exam, m); host.querySelector('[data-ed-category]').focus(); };
    var windowSelect = host.querySelector('[data-ed-window]'); if (windowSelect) windowSelect.onchange = function () { view.trendWindow = windowSelect.value; track('exam_detail_quadrant_window_changed', { window: view.trendWindow }); bindQuadrants(exam, m); host.querySelector('[data-ed-window]').focus(); };
    var first = d.points.find(function (p) { return p.row.name === view.pointName; }) || d.points[0]; if (first) select(first.index, false);
  }
  function papersHtml(v) {
    var subjects = Array.from(new Set(v.papers.map(function (p) { return p.subject; })));
    var filtered = v.papers.filter(function (p) { return !v.subject || p.subject === v.subject; });
    return '<div class="ed-paper-tools"><label>科目<select data-ed-subject><option value="">全部科目</option>' + subjects.map(function (s) { return '<option value="' + esc(s) + '" ' + (v.subject === s ? 'selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>' + button('刷新', 'refresh-papers') + '</div>' +
      (filtered.length ? '<div class="ed-paper-grid">' + filtered.map(function (r) {
        var label = r.status === 'succeeded' ? r.options && r.options.purpose === 'record' ? '已录入' : '分析完成' : ({ running: '处理中', paused: '待继续', failed: '待恢复' })[r.status] || '待查看';
        return '<article class="ed-paper"><div><span class="ed-tag">' + esc(r.subject) + '</span><span class="ed-status">' + label + '</span></div><h3>' + esc(r.title || r.subject + '试卷') + '</h3><p>' + esc(r.created_at ? new Date(r.created_at).toLocaleString('zh-CN') : '') + '</p>' + (r.progress && r.status !== 'succeeded' ? '<p>' + esc(r.progress.message || '') + '</p>' : '') + '<footer>' + button(r.status === 'succeeded' ? '查看录入的题' : '查看进度 / 已保存题目', 'paper:' + r.request_id, 'ed-primary') + (r.status === 'succeeded' && (!r.options || r.options.purpose !== 'record') ? button('查看分析', 'report:' + r.request_id) : '') + '</footer></article>';
      }).join('') + '</div>' : '<div class="ed-empty"><h3>' + (v.subject ? '当前已加载记录中没有这科的试题' : '这次考试还没有已录入试题') + '</h3><p>在“编辑 / 补录”中选择科目录入试卷，保存后会集中显示在这里。已有分析也可以在分析页关联到这次考试。</p>' + button('去录入试卷', 'edit') + '</div>') +
      '<div class="ed-paper-status" role="status" aria-live="polite">' + esc(v.paperError || '') + '</div>' + (v.more ? button(v.loading ? '读取中…' : '加载更多试卷', 'more-papers') : '');
  }
  function drawPapers(v) {
    var host = document.querySelector('.ed-paper-content'); if (!active(v) || !host) return;
    host.innerHTML = papersHtml(v);
    host.querySelector('[data-ed-subject]').onchange = function (e) { v.subject = e.target.value; track('exam_detail_papers_filtered', { filtered: v.subject ? 1 : 0 }); drawPapers(v); };
    host.querySelectorAll('[data-ed="refresh-papers"],[data-ed="more-papers"]').forEach(function (b) { b.disabled = !!v.loading; });
  }
  async function loadPapers(v, append) {
    var gen = generation, host = document.querySelector('.ed-paper-content'); if (!host || v.loading) return;
    track('exam_detail_papers_load_started', { append: append ? 1 : 0 });
    v.loading = true; v.paperError = ''; if (v.papers) drawPapers(v); else host.innerHTML = '<p class="ed-empty" role="status">正在读取这次考试的试题…</p>';
    try {
      var data = await window.ScorePaperReview.api(v, 'list_all', { exam_id: v.id, offset: append ? v.offset : 0 });
      if (!active(v) || generation !== gen || !host.isConnected) return;
      var rows = data.reviews || [];
      v.offset = (append ? v.offset : 0) + rows.length;
      v.papers = (append ? v.papers : []).concat(rows.filter(function (r) { return r.exam_id === v.id; }));
      v.more = !!data.has_more; v.loading = false; drawPapers(v);
      track('exam_detail_papers_loaded', { append: append ? 1 : 0, count: rows.length, total: v.papers.length, has_more: v.more ? 1 : 0 });
    } catch (e) {
      if (!active(v) || generation !== gen || !host.isConnected) return;
      v.loading = false; v.paperError = '试题读取未完成：' + e.message;
      track('exam_detail_papers_load_failed', { append: append ? 1 : 0, status: Number(e && e.status) || 0 });
      if (v.papers) drawPapers(v); else host.innerHTML = '<p class="ed-empty" role="alert">' + esc(v.paperError) + '</p>' + button('重新读取', 'refresh-papers');
    }
  }
  function changeValue(value, metric) {
    var amount = String(Math.round(Math.abs(value) * 100) / 100);
    if (!value) return '持平';
    if (metric === 'rank') return (value > 0 ? '前进 ' : '退后 ') + amount + ' 名';
    if (metric === 'position') return (value > 0 ? '前进 ' : '退后 ') + amount + ' 个百分点';
    return (value > 0 ? '+' : '−') + amount + (metric === 'rate' ? ' 个百分点' : ' 分');
  }
  function changeOriginal(point, metric) {
    function value(n) { return String(Math.round(n * 100) / 100); }
    if (metric === 'rank') return '第 ' + value(point.before) + ' → ' + value(point.after) + ' 名';
    if (metric === 'position') return '前 ' + value(point.before) + '% → 前 ' + value(point.after) + '%';
    return value(point.before) + (metric === 'rate' ? '%' : '') + ' → ' + value(point.after) + (metric === 'rate' ? '%' : ' 分');
  }
  function changePeople(point) {
    if (!point.oldRank) return '';
    var a = point.oldRank.count, b = point.newRank.count;
    return a !== null && b !== null ? '参考人数 ' + fmt(a) + ' → ' + fmt(b) + ' 人' : '有参考人数未填写，位比请以有效记录为准';
  }
  function drawChanges(exam) {
    var host = document.getElementById('ed-changes'); if (!host) return;
    var options = view.changes || (view.changes = { metric: 'score', scope: 'year', sameCategory: false, compareId: '' });
    var data = window.ScoreExamChanges.build(exam, allExams(), options, model), metricName = { score: '分数', rate: '得分率', rank: '名次', position: '位比' };
    var rankMode = options.metric === 'rank' || options.metric === 'position';
    var title = '<div class="ed-section-head"><div><span class="ed-eyebrow">02 / 对比</span><h2>本场变化</h2><p>选一场此前的考试，看看各科的分数与排名发生了什么变化。</p></div></div>';
    var tabs = '<div class="ed-change-tabs" role="group" aria-label="变化指标">' + Object.keys(metricName).map(function (key) { return '<button type="button" data-change-metric="' + key + '" aria-pressed="' + (options.metric === key) + '">' + metricName[key] + '</button>'; }).join('') + '</div>';
    var filters = '<div class="ed-change-filters"><label>对比考试<select data-change-exam aria-label="本场变化对比考试"><option value="">自动选择最近可比考试</option>' + data.history.map(function (e) { return '<option value="' + esc(e.id) + '" ' + (options.compareId === e.id ? 'selected' : '') + '>' + esc(e.exam_date + ' · ' + e.name) + '</option>'; }).join('') + '</select></label><label>分类范围<select data-change-category aria-label="本场变化分类范围"><option value="all" ' + (!options.sameCategory ? 'selected' : '') + '>全部分类</option><option value="same" ' + (options.sameCategory ? 'selected' : '') + '>仅同分类</option></select></label>' +
      (rankMode ? '<label>排名范围<select data-change-scope aria-label="本场变化排名范围"><option value="year" ' + (options.scope === 'year' ? 'selected' : '') + '>年级</option><option value="class" ' + (options.scope === 'class' ? 'selected' : '') + '>班级</option></select></label>' : '') + '</div>';
    var chart;
    if (!data.previous) chart = '<div class="ed-empty"><h3>还没有更早的' + (options.sameCategory ? '同分类' : '') + '考试</h3><p>先记录这次成绩与反思，之后就能在这里对照变化。</p></div>';
    else {
      var limit = Math.max.apply(Math, [1].concat(data.points.map(function (p) { return Math.abs(p.value); })));
      var positive = data.points.filter(function (p) { return p.value > 0; }).length, negative = data.points.filter(function (p) { return p.value < 0; }).length;
      chart = '<div class="ed-change-context"><span>对比 <b>' + esc(data.previous.name) + '</b></span><time>' + esc(data.previous.exam_date) + '</time></div>';
      if (data.total) chart += '<div class="ed-change-total"><div><span>' + (rankMode ? (options.scope === 'year' ? '年级' : '班级') : '') + esc(data.total.name) + '</span><strong class="' + (data.total.value > 0 ? 'ed-gain' : data.total.value < 0 ? 'ed-loss' : '') + '">' + esc(changeValue(data.total.value, options.metric)) + '</strong></div><p>' + esc(changeOriginal(data.total, options.metric)) + (rankMode ? '<small>' + esc(changePeople(data.total)) + '</small>' : '') + '</p></div>';
      chart += '<div class="ed-change-key"><span>' + data.points.length + ' 科可比' + (data.points.length ? ' · ' + positive + ' 科' + (rankMode ? '前进' : '上升') + ' · ' + negative + ' 科' + (rankMode ? '退后' : '下降') : '') + '</span><span>← ' + (rankMode ? '退后' : '下降') + '　｜　' + (rankMode ? '前进' : '上升') + ' →</span></div>';
      chart += '<div class="ed-change-bars" role="list" aria-label="各科' + metricName[options.metric] + '变化">' + data.points.map(function (p) {
        var width = Math.abs(p.value) / limit * 48, direction = p.value > 0 ? 'ed-gain' : p.value < 0 ? 'ed-loss' : 'ed-flat';
        return '<div class="ed-change-row" role="listitem"><div class="ed-change-label"><b>' + esc(p.name) + '</b><span>' + esc(changeOriginal(p, options.metric)) + '</span>' + (rankMode ? '<small>' + esc(changePeople(p)) + '</small>' : '') + '</div><div class="ed-change-plot" aria-hidden="true"><i class="ed-change-zero"></i><i class="ed-change-bar ' + direction + '" style="' + (p.value < 0 ? 'right' : 'left') + ':50%;width:' + width + '%"></i>' + (!p.value ? '<i class="ed-change-tie"></i>' : '') + '</div><strong class="ed-change-delta ' + direction + '">' + esc(changeValue(p.value, options.metric)) + '</strong></div>';
      }).join('') + '</div>';
      if (!data.points.length) chart += '<p class="ed-empty">这两场暂无可比的科目' + (rankMode ? '排名' : '成绩') + '，可切换指标或对比考试。</p>';
      chart += '<p class="ed-change-note">' + (rankMode ? '排名不要求两场满分相同。名次越小越靠前；位比按各场参考人数计算。年级和班级分别比较，参考群体变化时请结合实际情况判断。' : '按最终分比较；满分不同可切换得分率。试卷难度也会影响成绩，变化不直接代表能力变化。') + (!data.total && data.totalReason ? ' ' + esc(data.totalReason) : '') + '</p>';
      if (data.missing.length) chart += '<details class="ed-missing"><summary>' + data.missing.length + ' 科暂未参与对比</summary><ul>' + data.missing.map(function (p) { return '<li><b>' + esc(p.name) + '</b>：' + esc(p.reason) + '</li>'; }).join('') + '</ul></details>';
    }
    host.innerHTML = title + tabs + filters + chart;
    function changed(kind) { track('exam_detail_comparison_changed', { control: kind, metric: options.metric, scope: options.scope, category: options.sameCategory ? 'same' : 'all' }); drawChanges(exam); }
    host.querySelectorAll('[data-change-metric]').forEach(function (b) { b.onclick = function () { options.metric = b.dataset.changeMetric; changed('metric'); var activeButton = host.querySelector('[data-change-metric="' + options.metric + '"]'); if (activeButton) activeButton.focus({ preventScroll: true }); }; });
    host.querySelector('[data-change-exam]').onchange = function (e) { options.compareId = e.target.value; changed('exam'); host.querySelector('[data-change-exam]').focus({ preventScroll: true }); };
    host.querySelector('[data-change-category]').onchange = function (e) { options.sameCategory = e.target.value === 'same'; options.compareId = ''; changed('category'); host.querySelector('[data-change-category]').focus({ preventScroll: true }); };
    if (rankMode) host.querySelector('[data-change-scope]').onchange = function (e) { options.scope = e.target.value; changed('scope'); host.querySelector('[data-change-scope]').focus({ preventScroll: true }); };
  }

  function renderDetail(exam) {
    var v = view, m = model(exam), content = document.getElementById('content');
    generation++; v.loading = false;
    if (!v.scope) v.scope = m.included.filter(function (r) { return r.year.percent !== null; }).length < 2 && m.included.filter(function (r) { return r.class.percent !== null; }).length >= 2 ? 'class' : 'year';
    content.innerHTML = '<div class="ed-page">' + header(exam) + (v.report ? '<div class="ed-reader"></div>' : overview(exam, m) + scores(exam, m) + (window.ScoreExamGoalReview?window.ScoreExamGoalReview.recap(exam):"") + '<section class="ed-section" id="ed-changes" tabindex="-1"></section><section class="ed-section" id="ed-quadrants" tabindex="-1"></section><section class="ed-section ed-reflection" id="ed-reflection" tabindex="-1"></section>' + (paperReviewAvailable() ? '<section class="ed-section" id="ed-papers" tabindex="-1"><div class="ed-section-head"><div><span class="ed-eyebrow">05 / 试题与作答</span><h2>这次考试的试卷</h2><p>按科目查看已录入的题目、作答、批改分与原始扫描件。查看已有内容不计分析次数。</p></div></div><div class="ed-paper-content"></div></section>' : '')) + '</div>';
    content.querySelector('.ed-page').onclick = function (e) {
      var toggle=e.target.closest('[data-reference-toggle]');if(toggle){var card=toggle.closest('.ed-ref-card');card.dataset.refSelected=toggle.dataset.referenceToggle;card.querySelectorAll('[data-reference-toggle]').forEach(function(b){b.setAttribute('aria-pressed',String(b===toggle));});return;}
      var b = e.target.closest('[data-ed]'); if (!b) return;
      var action = b.dataset.ed;
      if (action === 'back') {
        if (!leave()) return;
        track('exam_detail_closed', { reason: 'back' });
        var scroll = v.scroll; state.page = v.originPage === 'home' ? 'home' : v.originPage === 'stats' ? 'stats' : 'records'; view = null; render(); window.scrollTo(0, scroll);
        var original = v.originPage === 'home' ? document.querySelector('[data-home-reflection]') : v.originPage === 'stats' ? Array.from(document.querySelectorAll('[data-qta-exam]')).find(function(b){return b.dataset.qtaExam===exam.id;}) : Array.from(document.querySelectorAll(v.reflectionSource === 'records' ? '[data-exam-reflection]' : '[data-exam-detail]')).find(function (b) { return (b.dataset.examDetail || b.dataset.examReflection) === exam.id; }); if (original) original.focus({ preventScroll: true });
      } else if (action === 'edit') {
        track('exam_detail_edit_opened');
        if (editor) { if (!leave()) return; v.report = null; renderPage(); }
        openExam(currentExam());
      }
      else if (action.startsWith('jump:')) { var sectionName = action.slice(5), section = document.getElementById('ed-' + sectionName); if (section) { track('exam_detail_section_jumped', { section: sectionName }); if (sectionName === 'reflection') { v.reflectionSource = 'exam_detail'; jumpReflection('exam_detail'); return; } section.focus({ preventScroll: true }); if (section.scrollIntoView) section.scrollIntoView({ block: 'start' }); } }
      else if (action === 'refresh-papers' || action === 'more-papers') { track('exam_detail_papers_action', { action: action === 'more-papers' ? 'load_more' : 'refresh' }); loadPapers(v, action === 'more-papers'); }
      else if (action.startsWith('paper:') || action.startsWith('report:')) {
        var r = v.papers.find(function (p) { return p.request_id === action.slice(action.indexOf(':') + 1); });
        if (r && leave()) { track('exam_detail_paper_opened', { view: action.startsWith('paper:') ? 'questions' : 'report', status: r.status || 'unknown' }); v.report = r; v.questionsFirst = action.startsWith('paper:'); renderPage(); }
      }
    };
    if (v.report) {
      var r = v.report;
      editor = { user: v.user, token: v.token, host: content.querySelector('.ed-reader'), exam: exam, examId: exam.id, draftId: r.draft_id,
        sessions: {}, options: r.options, initialReport: r.request_id, initialSection: v.questionsFirst ? 'questions' : '', expectedExamId: exam.id,
        closeLabel: '← 返回本次考试详情', isActive: function () { return active(v) && view.report === r; },
        onClose: function () { editor = null; v.report = null; v.papers = null; renderPage(); } };
      window.ScorePaperReview.mount(editor, r.subject, null);
    } else { observeReflection(content.querySelector('.ed-reflection-nav'), 'exam_detail'); drawChanges(exam); bindQuadrants(exam, m); window.ScoreExamReflection.mount(document.getElementById('ed-reflection'), { userId: v.user, token: v.token, examId: v.id, source: function () { return v.reflectionSource; }, owns: function () { return v.user === owner() && v.token === state.token; } }); if (v.papers) drawPapers(v); else loadPapers(v, false); }
  }
  function reflectionIcon() { return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M14 15l-4 1 1-4 8-8a2.1 2.1 0 0 1 3 3z"/></svg>'; }
  function reflectionLabel(exam) { return typeof exam.reflection === 'string' && exam.reflection.trim() ? '查看反思' : '写反思'; }
  function jumpReflection(source) {
    var section = document.getElementById('ed-reflection'); if (!section) return;
    track('exam_reflection_entry_clicked', { source: source });
    section.focus({ preventScroll: true });
    if (section.scrollIntoView) section.scrollIntoView({ block: 'start' });
  }
  function open(id, source) {
    var exam = allExams().find(function (e) { return e.id === id; }); if (!exam || !leave()) return;
    view = { id: id, user: owner(), token: state.token, originPage: state.page, reflectionSource: source || 'exam_detail', scroll: window.scrollY || 0, papers: null, offset: 0, more: false, loading: false, subject: '', chartMode: 'movement', trendWindow: 'previous', sameCategory: false };
    track('exam_detail_opened', { source: source || 'records' });
    state.page = 'records'; render(); window.scrollTo(0, 0);
    if (source) jumpReflection(source); else { var heading = document.querySelector('.ed-heading h1'); if (heading) heading.focus({ preventScroll: true }); }
  }
  var recordBefore = recordHtml;
  recordHtml = function (exam) {
    return recordBefore.apply(this, arguments).replace(/(<div class="record-actions[^"]*">)/, '$1<button type="button" class="record-action-btn-v10 ed-view-button" data-exam-detail="' + esc(exam.id) + '">查看详情</button><button type="button" class="record-action-btn-v10 ed-reflection-quick" data-exam-reflection="' + esc(exam.id) + '">' + reflectionIcon() + reflectionLabel(exam) + '</button>');
  };
  var bindBefore = bindPage;
  bindPage = function () { bindBefore.apply(this, arguments); document.querySelectorAll('[data-exam-detail]').forEach(function (b) { b.onclick = function () { open(b.dataset.examDetail); }; }); document.querySelectorAll('[data-exam-reflection]').forEach(function (b) { b.onclick = function () { open(b.dataset.examReflection, 'records'); }; observeReflection(b, 'records'); }); };
  var renderBefore = renderPage;
  renderPage = function () {
    if (view && active(view)) {
      var exam = currentExam(); if (exam) { renderBefore.apply(this, arguments); renderDetail(exam); return; }
    }
    if (view && (view.user !== owner() || view.token !== state.token || !currentExam())) { if (editor && editor.dispose) editor.dispose(); editor = null; view = null; }
    return renderBefore.apply(this, arguments);
  };
  var navBefore = bindNav;
  bindNav = function () {
    navBefore.apply(this, arguments);
    document.querySelectorAll('.desktop-nav [data-page],.bottom-nav [data-page]').forEach(function (b) {
      var previous = b.onclick; b.onclick = function (event) { if (!leave()) return; if (view && active(view)) track('exam_detail_closed', { reason: 'navigation' }); view = null; if (previous) previous.call(this, event); };
    });
  };
  window.ScoreExamDetail = { open: open, openReflection: function (id, source) { open(id, source || 'exam_detail'); }, observeReflection: observeReflection };
  // Reflect while entering scores, before the existing save button. No post-save call to action.
  var entryOpen = openExam, entryApi = dataApiV7, entrySave = saveExam, entryWarnings = new WeakMap();
  openExam = function (exam) {
    var result = entryOpen.apply(this, arguments), modal = state.modal;
    if (!modal || !modal.querySelector('#examName') || modal.querySelector('[data-entry-reflection]')) return result;
    var actions = modal.querySelector('.modal-actions'); if (!actions) return result;
    var source = exam || modal._restoredExamV61 || {}, id = source.id || null;
    var snapshot = window.ScoreExamReflection.entrySnapshot(owner(), id, source);
    var section = document.createElement('section'); section.className = 'ed-entry-reflection';
    section.innerHTML = '<div class="ed-entry-reflection-heading"><span class="ed-entry-reflection-icon">'+reflectionIcon()+'</span><div><label for="edEntryReflection">考后反思 <small>选填</small></label><p>记录这次考试的收获、失分原因或下次的计划。</p></div></div><textarea id="edEntryReflection" data-entry-reflection rows="3" maxlength="10000" placeholder="随手记几句，也可以留空…"></textarea>';
    var field = section.querySelector('textarea'); field.value = snapshot.text;
    modal._entryReflection = snapshot; actions.before(section);
    observeReflection(section, 'score_entry');
    field.addEventListener('focus', function () { if (!field.dataset.tracked) { field.dataset.tracked='1'; track('exam_reflection_entry_clicked',{source:'score_entry'}); } });
    return result;
  };
  dataApiV7 = async function (action, payload) {
    var modal = state.modal, user = owner(), token = state.token;
    var field = action === 'save_exam' && modal && payload && payload.exam && modal.querySelector('[data-entry-reflection]');
    var snapshot = field && modal._entryReflection, value = field && field.value;
    // Do not attach a note from an unrelated dialog to another exam.
    var eligible = snapshot && (snapshot.id || null) === (payload.exam.id || null);
    if (eligible) field.disabled = true;
    try {
      var result = await entryApi.apply(this, arguments);
      if (eligible && result && result.ok && result.id && !result.planned && owner() === user && state.token === token && value !== snapshot.base) {
        // Reflection persists separately, so any earlier snapshot is no longer authoritative.
        delete result.examSnapshot;
        var saved = await window.ScoreExamReflection.saveEntry({userId:user,token:token,examId:result.id,owns:function(){return owner()===user&&state.token===token;}},snapshot,value);
        if (!saved.ok) entryWarnings.set(modal,saved.local?'成绩已保存，反思草稿已保留，可在考试详情继续同步':'成绩已保存，反思暂未同步，请在详情中重试（暂存于当前页面）');
      }
      return result;
    } finally { if (eligible) field.disabled = false; }
  };
  saveExam = async function (id, modal) {
    var user=owner(),token=state.token,result = await entrySave.apply(this, arguments), warning = modal && entryWarnings.get(modal);
    if (modal) entryWarnings.delete(modal);
    if (warning && !modal.isConnected && owner()===user && state.token===token) toast(warning);
    return result;
  };
  var style = document.createElement('style'); style.textContent = `
.ed-reflection-prompts{display:flex;flex-wrap:wrap;gap:7px;margin:0 0 12px}.ed-reflection-prompts button{font:inherit;font-size:12px;color:var(--accent);border:0;background:var(--accent-soft);border-radius:999px;padding:8px 12px;min-height:36px;cursor:pointer}.ed-reflection-prompts button:disabled{opacity:.5;cursor:default}.ed-reflection-quick{display:inline-flex!important;align-items:center;gap:5px;color:var(--accent)!important;font-weight:600!important;min-height:36px}.ed-reflection-quick svg{width:15px;height:15px;flex:none}.ed-nav .ed-reflection-nav{font-weight:650;border:1px solid var(--accent)!important}.ed-reflection-quick:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.ed-entry-reflection{margin:20px 0 14px;padding:14px 0 0;border-top:1px solid var(--line);min-width:0}.ed-entry-reflection-heading{display:flex;align-items:center;gap:10px;margin-bottom:10px}.ed-entry-reflection-icon{display:grid;place-items:center;width:36px;height:36px;flex:none;background:var(--accent-soft);color:var(--accent);border-radius:11px}.ed-entry-reflection-icon svg{width:20px;height:20px}.ed-entry-reflection-heading label{font-size:15px;font-weight:650;color:var(--text)}.ed-entry-reflection-heading label small{font-size:12px;font-weight:400;color:var(--muted);margin-left:6px}.ed-entry-reflection-heading p{font-size:12px;color:var(--muted);margin:3px 0 0;line-height:1.5}.ed-entry-reflection textarea{box-sizing:border-box;width:100%;min-height:84px;max-height:320px;resize:vertical;border:1px solid var(--line);border-radius:12px;background:var(--panel-solid);color:var(--text);padding:11px 12px;font:inherit;font-size:16px;line-height:1.55}.ed-entry-reflection textarea:focus{outline:2px solid var(--accent);outline-offset:1px}


.ed-page{max-width:1160px;margin:0 auto 64px;color:var(--text)}.ed-top{display:flex;justify-content:space-between;gap:10px;margin-bottom:24px}.ed-button,.ed-scope button,.ed-point-list button{font:inherit;font-size:13px;cursor:pointer;min-height:38px;padding:8px 13px;color:var(--text);border:1px solid var(--line);background:var(--panel-solid,#fff);border-radius:9px}.ed-primary,.ed-view-button{color:var(--accent)!important;background:var(--accent-soft)!important;border-color:transparent!important;font-weight:650}.ed-button:disabled{opacity:.55;cursor:wait}.ed-page button:focus-visible,.ed-quadrant g:focus-visible{outline:2px solid var(--accent);outline-offset:3px}.ed-heading{margin-bottom:25px}.ed-eyebrow{font-size:11px;font-weight:700;letter-spacing:.12em;color:var(--muted)}.ed-heading h1{font-size:30px;line-height:1.4;margin:8px 0;overflow-wrap:anywhere}.ed-heading p,.ed-section-head p{color:var(--muted);font-size:13px;line-height:1.75;margin:6px 0}.ed-overview{background:var(--panel-solid,#fff);border:1px solid var(--line);border-radius:18px;padding:25px;margin-bottom:28px}.ed-metrics{display:grid;grid-template-columns:1.15fr 1fr 1fr 1fr;gap:24px}.ed-metric{display:flex;flex-direction:column;gap:9px;min-width:0}.ed-metric>span{font-size:13px;color:var(--muted)}.ed-metric strong{font-size:28px;letter-spacing:-.04em;line-height:1.4;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.ed-metric:first-child strong{font-size:38px;line-height:1.03;color:var(--accent)}.ed-metric small{font-size:11px;line-height:1.6;color:var(--muted)}.ed-context{display:flex;gap:10px 25px;flex-wrap:wrap;font-size:12px;padding-top:22px;color:var(--muted)}.ed-nav{border-top:1px solid var(--line);display:flex;gap:9px;flex-wrap:wrap;margin-top:23px;padding-top:18px}.ed-nav .ed-button{border:0;background:var(--accent-soft);color:var(--accent)}.ed-section{background:var(--panel-solid,#fff);border:1px solid var(--line);border-radius:17px;padding:25px;margin:22px 0;scroll-margin-top:22px;min-width:0}.ed-section-head{display:flex;justify-content:space-between;align-items:center;gap:18px;margin-bottom:22px}.ed-section h2{font-size:21px;line-height:1.5;margin:6px 0}.ed-table-wrap{overflow-x:auto}.ed-table{width:100%;border-collapse:collapse;font-size:13px}.ed-table th,.ed-table td{padding:16px 10px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums;min-width:70px}.ed-table thead th{font-size:11px;font-weight:500;color:var(--muted);white-space:nowrap;background:var(--cell,#f8f9fc)}.ed-table tbody th{min-width:80px;font-size:14px;font-weight:650}.ed-table td b{font-size:16px}.ed-table small{display:block;font-size:11px;font-weight:400;color:var(--muted);line-height:1.6;margin-top:5px}.ed-combinations{margin-top:22px}.ed-combinations summary,.ed-missing summary{font-size:13px;cursor:pointer}.ed-combinations summary span{margin-left:8px;color:var(--muted)}.ed-combo-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:16px}.ed-combo-grid article{border:1px solid var(--line);border-radius:12px;padding:16px}.ed-combo-grid h3{font-size:14px;margin:0}.ed-combo-grid p,.ed-combo-grid small{font-size:12px;line-height:1.6;color:var(--muted)}.ed-combo-grid small{display:block}.ed-scope{display:flex;flex:none;padding:3px;border:1px solid var(--line);border-radius:10px}.ed-scope button{background:transparent;border:0;padding:7px 12px}.ed-scope [aria-pressed=true]{color:var(--accent);background:var(--accent-soft);font-weight:650}.ed-chart-layout{display:grid;grid-template-columns:minmax(0,1fr) 210px;gap:24px;align-items:center}.ed-quadrant{display:block;width:100%;height:auto;overflow:visible}.ed-quadrant text{font-family:inherit;font-size:11px;fill:var(--muted)}.ed-quadrant .ed-quadrant-title{font-size:13px;font-weight:650;fill:var(--text)}.ed-quadrant .ed-dot-number{fill:#fff;font-size:11px;font-weight:700;pointer-events:none}.ed-quadrant g{cursor:pointer}.ed-grid-line{stroke:var(--line);stroke-width:.65;stroke-dasharray:3 5}.ed-axis{stroke:var(--muted);stroke-width:1;stroke-dasharray:4 4;fill:none}.ed-point-list{display:flex;gap:7px;flex-wrap:wrap;justify-content:center;margin:14px 0}.ed-point-list button{display:flex;align-items:center;gap:7px;font-size:12px;padding:6px 10px;min-height:36px}.ed-point-list i{display:grid;place-items:center;font-size:10px;font-style:normal;width:19px;height:19px;border-radius:50%;color:#fff}.ed-point-list [aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent)}.ed-inspect{padding:22px 18px;background:var(--cell,#f7f9fc);border-radius:14px;min-width:0}.ed-inspect h3{font-size:24px;margin:9px 0 14px;overflow-wrap:anywhere}.ed-tag{display:inline-block;font-size:12px;font-weight:650;padding:4px 8px;border-radius:6px;background:var(--accent-soft);color:var(--accent)}.ed-inspect dl{margin:20px 0}.ed-inspect dl>div{display:flex;justify-content:space-between;gap:10px;margin:12px 0;font-size:12px}.ed-inspect dt{color:var(--muted)}.ed-inspect dd{font-variant-numeric:tabular-nums;margin:0;text-align:right}.ed-inspect p{font-size:13px;line-height:1.7}.ed-inspect small{font-size:11px;color:var(--muted)}.ed-quadrant-groups{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:15px;border-top:1px solid var(--line);padding-top:20px;margin-top:17px}.ed-quadrant-groups h3{font-size:13px;margin:0 0 12px;display:flex;align-items:center;gap:7px}.ed-quadrant-groups i{width:7px;height:7px;border-radius:50%;flex:none}.ed-quadrant-groups b{font-size:14px;overflow-wrap:anywhere}.ed-quadrant-groups p,.ed-method,.ed-missing{font-size:12px;color:var(--muted);line-height:1.8}.ed-method{margin:18px 0 0}.ed-missing{margin-top:16px}.ed-missing ul{padding-left:20px}.ed-empty{padding:28px 15px;color:var(--muted);text-align:center;font-size:13px;line-height:1.8}.ed-empty h3{font-size:17px;color:var(--text)}.ed-paper-tools{display:flex;justify-content:space-between;gap:12px;align-items:end;margin-bottom:18px}.ed-paper-tools label{display:flex;align-items:center;gap:9px;font-size:12px;color:var(--muted)}.ed-paper-tools select{font:inherit;font-size:13px;color:var(--text);background:var(--panel-solid,#fff);border:1px solid var(--line);padding:9px;border-radius:9px;max-width:200px}.ed-paper-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.ed-paper{border:1px solid var(--line);border-radius:13px;padding:18px;display:flex;flex-direction:column;min-width:0}.ed-paper>div{display:flex;justify-content:space-between;gap:8px;align-items:center}.ed-status{font-size:11px;color:var(--muted)}.ed-paper h3{font-size:17px;line-height:1.6;margin:14px 0 7px;overflow-wrap:anywhere}.ed-paper p{font-size:12px;color:var(--muted);line-height:1.6}.ed-paper footer{display:flex;flex-wrap:wrap;gap:7px;padding-top:15px;margin-top:auto}.ed-paper-status{font-size:13px;color:var(--danger);margin:12px 0}.ed-reader .pr-main{max-width:900px}.ed-reader .pr-tabs{display:none}.ed-reader .pr-head h2{font-size:21px}.record-actions.record-actions-v10:has(.ed-view-button){flex-wrap:wrap!important}
@media(max-width:900px){.ed-chart-layout{grid-template-columns:minmax(0,1fr)}.ed-inspect{display:block}.ed-inspect dl{display:flex;gap:25px;flex-wrap:wrap;margin:10px 0}.ed-inspect dl>div{gap:12px;margin:6px 0}.ed-inspect h3{font-size:20px;display:inline-block;margin-right:10px}.ed-inspect>.ed-eyebrow{display:block}.ed-quadrant-groups{grid-template-columns:repeat(2,minmax(0,1fr))}.ed-paper-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.ed-metrics{gap:18px}.ed-metric strong{font-size:23px}}
@media(max-width:620px){.ed-heading h1{font-size:25px}.ed-heading p{font-size:12px}.ed-overview,.ed-section{padding:18px 15px}.ed-metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:22px 14px}.ed-metric:first-child strong{font-size:34px}.ed-section-head{flex-direction:column;align-items:flex-start}.ed-section h2{font-size:19px}.ed-scope{align-self:flex-start}.ed-nav{gap:5px}.ed-nav .ed-button{padding:8px;font-size:12px}.ed-table,.ed-table tbody{display:block}.ed-table thead{display:none}.ed-table tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px;border:1px solid var(--line);border-radius:12px;padding:16px;margin:12px 0}.ed-table tbody th{grid-column:1/-1;font-size:17px;border-bottom:1px solid var(--line);padding:0 0 12px}.ed-table td{display:block;border:0;min-width:0;padding:0;font-size:13px}.ed-table td:before{content:attr(data-label);display:block;font-size:11px;color:var(--muted);margin-bottom:6px}.ed-table small{font-size:11px}.ed-table-wrap{overflow:visible}.ed-paper-grid,.ed-combo-grid{grid-template-columns:1fr}.ed-quadrant-groups{gap:18px 12px}.ed-chart-layout{gap:12px}.ed-quadrant{width:calc(100% + 16px);margin-left:-8px}.ed-reader .pr-head{flex-wrap:wrap}.ed-reader .pr-main{min-width:0}.ed-inspect{padding:17px}.ed-inspect dl{gap:8px 20px}.ed-inspect dl>div{flex-direction:column}.ed-inspect dd{text-align:left}.ed-top{margin-bottom:20px}.ed-page{margin-bottom:80px}}
`;
  style.textContent += '.ed-chart-controls{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:-4px 0 24px}.ed-window{display:flex;gap:8px;align-items:center;font-size:12px;color:var(--muted)}.ed-window select{font:inherit;padding:10px;border:1px solid var(--line);border-radius:9px;color:var(--text);background:var(--panel-solid,#fff);min-height:38px;max-width:100%}.ed-method summary{cursor:pointer}.ed-method p{margin:8px 0}.ed-history{padding:0;list-style:none;margin:18px 0;border-top:1px solid var(--line)}.ed-history li{padding:12px 0;border-bottom:1px solid var(--line);font-size:12px;overflow-wrap:anywhere}.ed-history span,.ed-history small,.ed-history b{display:block}.ed-history small{margin-top:4px}.ed-history b{font-size:13px;margin-top:6px}.ed-inspect .ed-change{font-weight:650;overflow-wrap:anywhere}@media(max-width:620px){.ed-chart-controls{gap:10px;margin-bottom:20px}.ed-chart-controls .ed-scope{padding:2px}.ed-chart-controls .ed-scope button{font-size:12px;padding:7px 10px}.ed-window{width:100%}.ed-window select{flex:1;min-width:0}.ed-inspect .ed-history{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.ed-inspect .ed-history li{min-width:0}}';
  // Shared reading scale for this detail page; retain the application's system font stack.
  style.textContent += `
.ed-page{--muted:color-mix(in srgb,var(--text) 72%,var(--panel-solid));--ed-positive:color-mix(in srgb,var(--green) 65%,var(--text));--ed-negative:color-mix(in srgb,var(--danger) 70%,var(--text));font-size:15px;line-height:1.65}
.ed-heading h1{font-size:30px;font-weight:650;letter-spacing:-.02em}.ed-heading p,.ed-section-head p{font-size:14px;line-height:1.75}.ed-eyebrow{font-size:12px;font-weight:600;letter-spacing:.06em}.ed-section h2{font-size:20px;font-weight:650}.ed-section{padding:26px;margin:24px 0}.ed-section-head{margin-bottom:20px}.ed-button,.ed-scope button{font-size:14px;min-height:42px}.ed-metric strong{font-weight:650}.ed-metric small,.ed-table small,.ed-combo-grid small{font-size:12px}.ed-metric>span{font-size:14px}.ed-context{font-size:14px}.ed-table{font-size:14px}.ed-table th,.ed-table td{padding:17px 9px}.ed-table thead th{font-size:12px;font-weight:500}.ed-table tbody th{font-size:15px;font-weight:600}.ed-table td b{font-size:18px;font-weight:600}.ed-combo-grid h3{font-size:15px}.ed-combo-grid p{font-size:14px}.ed-inspect p{font-size:15px}.ed-inspect dl>div,.ed-history li{font-size:13px}.ed-inspect small{font-size:12px}.ed-quadrant-groups p,.ed-method,.ed-missing{font-size:13px}.ed-point-list button{font-size:13px}.ed-chart-controls .ed-window{font-size:13px}.ed-chart-controls select{font-size:14px}.ed-paper p{font-size:14px}.ed-status{font-size:12px}.ed-empty{font-size:14px}.ed-gain{color:var(--ed-positive)}.ed-loss{color:var(--ed-negative)}
.ed-change-tabs{display:flex;gap:4px;padding:4px;border-radius:12px;background:var(--cell,#f6f7fa);width:fit-content;margin-bottom:22px}.ed-change-tabs button{font:inherit;font-size:14px;border:0;border-radius:9px;background:transparent;color:var(--muted);padding:9px 18px;min-height:42px}.ed-change-tabs [aria-pressed=true]{background:var(--panel-solid);color:var(--text);font-weight:600;box-shadow:0 2px 5px #18212f0c}.ed-change-filters{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:24px}.ed-change-filters label{display:grid;gap:7px;min-width:0;font-size:13px;color:var(--muted)}.ed-change-filters label:first-child{flex:1 1 250px}.ed-change-filters select{width:100%;min-width:0;max-width:100%;font:inherit;font-size:14px;min-height:44px;border:1px solid var(--line);border-radius:10px;color:var(--text);background:var(--panel-solid);padding:9px 34px 9px 12px;text-overflow:ellipsis}.ed-change-filters select:focus-visible,.ed-reflection textarea:focus-visible{outline:2px solid var(--accent);outline-offset:3px}.ed-change-context{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:14px;color:var(--muted);padding-top:20px;border-top:1px solid var(--line)}.ed-change-context b{font-weight:500;color:var(--text)}.ed-change-context time{font-size:13px}.ed-change-total{display:flex;justify-content:space-between;align-items:center;gap:20px;margin:22px 0 26px}.ed-change-total>div{display:grid;gap:4px}.ed-change-total span{font-size:13px;color:var(--muted)}.ed-change-total strong{font-size:28px;line-height:1.4;font-weight:600;font-variant-numeric:tabular-nums}.ed-change-total p{font-size:15px;text-align:right;margin:0;font-variant-numeric:tabular-nums}.ed-change-total small{display:block;font-size:12px;color:var(--muted);margin-top:6px}.ed-change-key{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin:22px 0 8px}.ed-change-bars{border-top:1px solid var(--line)}.ed-change-row{display:grid;grid-template-columns:170px minmax(100px,1fr) 150px;gap:22px;align-items:center;padding:18px 0;border-bottom:1px solid var(--line)}.ed-change-label{min-width:0}.ed-change-label b{display:block;font-size:15px;font-weight:600;overflow-wrap:anywhere}.ed-change-label span{display:block;font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}.ed-change-label small{display:block;font-size:12px;color:var(--muted);margin-top:3px}.ed-change-plot{position:relative;height:28px;background:linear-gradient(to right,transparent 24.9%,var(--line) 25%,transparent 25.1%,transparent 74.9%,var(--line) 75%,transparent 75.1%)}.ed-change-zero{position:absolute;left:50%;width:1px;background:var(--muted);top:-3px;bottom:-3px;opacity:.5}.ed-change-bar{position:absolute;top:7px;height:14px;min-width:0;border-radius:3px;background:currentColor;opacity:.85}.ed-change-tie{position:absolute;width:6px;height:6px;border-radius:50%;background:var(--muted);left:calc(50% - 2.5px);top:11px}.ed-change-delta{font-size:15px;font-weight:600;text-align:right;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.ed-change-note{font-size:13px;line-height:1.8;color:var(--muted);margin:20px 0 0}
.ed-reflection-private{font-size:12px;color:var(--muted);flex-shrink:0}.ed-reflection textarea{display:block;width:100%;min-height:180px;max-height:600px;resize:vertical;font:inherit;font-size:16px;line-height:1.8;border:1px solid var(--line);border-radius:12px;background:var(--panel-solid);color:var(--text);padding:17px 18px;box-sizing:border-box}.ed-reflection textarea::placeholder{color:var(--muted);opacity:1}.ed-reflection textarea:disabled{background:var(--cell,#f6f7fa);opacity:1}.ed-reflection-footer{display:flex;align-items:center;gap:10px 18px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin-top:13px}.ed-reflection-footer [data-reflection-status]{flex:1 1 220px;font-size:13px}.ed-reflection-error{color:var(--ed-negative)}.ed-reflection-conflict{margin-top:20px;padding:18px;border:1px solid var(--line);border-radius:12px;background:var(--cell,#f6f7fa);font-size:14px}.ed-reflection-conflict p{white-space:pre-wrap;overflow-wrap:anywhere;max-height:280px;overflow:auto;line-height:1.8}.ed-reflection-conflict>div{display:flex;gap:10px;flex-wrap:wrap}.ed-reflection-conflict small{display:block;color:var(--muted);margin-top:12px;font-size:12px}.ed-page [hidden]{display:none!important}
@media(min-width:621px) and (max-width:1050px){.ed-table,.ed-table tbody{display:block}.ed-table thead{display:none}.ed-table tbody{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.ed-table tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;border:1px solid var(--line);border-radius:12px;padding:18px}.ed-table tbody th{grid-column:1/-1;padding:0 0 12px;font-size:17px}.ed-table td{border:0;padding:0;min-width:0;display:block;font-size:14px}.ed-table td:before{content:attr(data-label);display:block;color:var(--muted);font-size:12px;margin-bottom:5px}.ed-table-wrap{overflow:visible}}
@media(max-width:900px){.ed-change-row{grid-template-columns:140px minmax(80px,1fr) 130px;gap:16px}}
@media(max-width:620px){.ed-page{margin-bottom:85px}.ed-heading h1{font-size:26px}.ed-heading p{font-size:13px}.ed-section{padding:22px 17px}.ed-overview{padding:22px 17px}.ed-section h2{font-size:19px}.ed-metric small{font-size:12px}.ed-nav .ed-button{font-size:13px;padding:8px 9px}.ed-table tr{padding:17px;gap:18px 14px}.ed-table td{font-size:14px}.ed-table td:before,.ed-table small{font-size:12px}.ed-table tbody th{font-size:17px}.ed-change-tabs{width:100%}.ed-change-tabs button{flex:1;padding:9px 6px}.ed-change-filters{gap:12px}.ed-change-filters label{flex:1 1 120px}.ed-change-filters label:first-child{flex-basis:100%}.ed-change-filters select{font-size:14px}.ed-change-total{align-items:flex-start;gap:10px}.ed-change-total strong{font-size:24px}.ed-change-total p{font-size:14px}.ed-change-key{font-size:12px;gap:8px;margin-top:22px}.ed-change-row{grid-template-columns:minmax(0,1fr) auto;gap:10px 16px;padding:18px 0}.ed-change-label{grid-column:1;grid-row:1}.ed-change-delta{grid-column:2;grid-row:1;max-width:130px;font-size:14px}.ed-change-plot{grid-column:1/-1;grid-row:2;width:100%;height:24px}.ed-change-bar{top:5px}.ed-change-tie{top:9px}.ed-change-label b{font-size:15px}.ed-reflection .ed-section-head{gap:8px}.ed-reflection textarea{padding:14px;min-height:200px}.ed-reflection-footer [data-reflection-status]{flex-basis:190px}.ed-reflection-conflict{padding:14px}.ed-top .ed-button{font-size:13px;padding:8px 10px}.ed-inspect dl>div{font-size:13px}.ed-chart-controls .ed-scope button{font-size:13px}.ed-chart-controls .ed-window select{font-size:14px}}
`;
  style.textContent += `
.ed-heading h1:focus,.ed-section:focus{outline:none}.ed-chart-caption{display:none}.ed-quadrant .ed-dot-number{font-weight:600}.ed-quadrant-key{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;margin:8px 0 20px;font-size:12px;line-height:1.7;color:var(--muted)}.ed-quadrant-key span{display:flex;align-items:center;gap:7px;min-width:0}.ed-quadrant-key i{width:6px;height:6px;border-radius:50%;flex:none;opacity:.8}.ed-quadrant-key small{font-size:11px;opacity:.8}.ed-point-list{margin:18px 0 24px}.ed-chart-controls{gap:16px;margin-top:8px;margin-bottom:28px}.ed-quadrant{overflow:visible}
@media(min-width:621px) and (max-width:1050px){.ed-table tr{align-content:start}}
@media(max-width:620px){.ed-quadrant{width:100%;margin:0}.ed-quadrant[data-layout=compact] text{font-size:12px;font-weight:400}.ed-quadrant[data-layout=compact] .ed-dot-number{font-size:11px;fill:#fff;font-weight:600}.ed-chart-caption{display:block;font-size:12px;line-height:1.8;color:var(--muted);margin:16px 0 22px}.ed-quadrant-key{font-size:12px;margin-top:4px;margin-bottom:0;gap:10px 14px}.ed-chart-controls{gap:16px 12px;margin:22px 0 28px}.ed-chart-controls .ed-scope{padding:3px}.ed-chart-controls .ed-scope button{padding:8px 10px;font-weight:500;font-size:13px;min-height:40px}.ed-chart-controls .ed-window{display:grid;gap:7px;flex:1 1 130px;min-width:0;width:auto;font-size:12px}.ed-chart-controls .ed-window select{width:100%;min-width:0;max-width:100%;font-size:13px;padding:10px 8px;min-height:42px}.ed-point-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:20px 0 26px}.ed-point-list button{justify-content:flex-start;min-width:0;font-size:13px;line-height:1.6;padding:7px 9px;min-height:38px;text-align:left;overflow-wrap:anywhere}.ed-point-list i{flex:none}.ed-inspect{padding:20px 17px}.ed-chart-layout{gap:18px}}
@media(max-width:360px){.ed-point-list{grid-template-columns:repeat(2,minmax(0,1fr))}.ed-chart-controls .ed-scope{width:100%;display:flex}.ed-chart-controls .ed-scope button{flex:1}}
`;
  var chartResizeTimer;
  window.addEventListener('resize', function () { clearTimeout(chartResizeTimer); chartResizeTimer = setTimeout(function () { if (view && active(view) && !view.report) { var exam = currentExam(); if (exam) bindQuadrants(exam, model(exam)); } }, 120); });
  document.head.appendChild(style);
})();

;(function(){var s=document.createElement('style');s.textContent='.ed-ref-section{margin-top:16px}.ed-ref-section h3{font-size:14px;margin:0 0 10px}.ed-ref-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:10px}.ed-ref-card{border:1px solid var(--line);border-radius:12px;padding:12px;min-width:0}.ed-ref-head,.ed-ref-axis,.ed-ref-values,.ed-ref-diff{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}.ed-ref-head{align-items:center}.ed-ref-head span,.ed-ref-axis,.ed-ref-values,.ed-ref-diff{font-size:12px;color:var(--muted)}.ed-ref-switch{display:flex;gap:5px;margin:10px 0}.ed-ref-switch button{border:0;border-radius:12px;background:transparent;color:var(--muted);padding:5px 10px;font:inherit;font-size:12px;cursor:pointer}.ed-ref-switch button[aria-pressed=true]{background:var(--accent);color:white}.ed-ref-track{margin:16px 5px 6px;height:8px;background:var(--line);border-radius:9px;position:relative}.ed-ref-track>i{height:100%;display:block;border-radius:9px;background:var(--accent);opacity:.6}.ed-ref-track>b{position:absolute;width:10px;height:10px;border:1px solid var(--card,#fff);border-radius:50%;top:50%;transform:translate(-50%,-50%)}.ed-ref-values{margin-top:10px}.ed-ref-values i{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:4px}.ed-ref-values strong{color:var(--text)}.ed-ref-diff{margin-top:8px}.ed-ref-card[data-ref-selected=year] [data-reference-scope=class],.ed-ref-card[data-ref-selected=class] [data-reference-scope=year]{display:none}';document.head.appendChild(s);})();
