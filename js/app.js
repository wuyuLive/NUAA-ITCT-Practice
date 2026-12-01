/* 计算思维导论 · 在线答题系统（含模拟考试） */
(function(){
"use strict";
const BANK = (window.QUESTION_BANK && window.QUESTION_BANK.questions) || [];

/* ===== 存储：Cookie + localStorage 双写 ===== */
const KEY = "cts_quiz_v1";
function readStore(){
  let raw = null;
  try{ raw = localStorage.getItem(KEY); }catch(e){}
  if(!raw){
    const m = document.cookie.match(new RegExp('(?:^|; )'+KEY+'=([^;]*)'));
    if(m) raw = decodeURIComponent(m[1]);
  }
  if(!raw) return null;
  try{ return JSON.parse(raw); }catch(e){ return null; }
}
function writeStore(obj){
  const raw = JSON.stringify(obj);
  try{ localStorage.setItem(KEY, raw); }catch(e){}
  try{
    const d = new Date(); d.setFullYear(d.getFullYear()+1);
    document.cookie = KEY+"="+encodeURIComponent(raw)+";expires="+d.toUTCString()+";path=/;SameSite=Lax";
  }catch(e){}
}
let state = readStore() || { answered:{}, wrong:{}, mode:"all", idx:0, examHistory:[] };
state.answered = state.answered || {}; state.wrong = state.wrong || {};
state.mode = state.mode || "all"; state.idx = state.idx || 0;
state.examHistory = state.examHistory || [];
function save(){ writeStore(state); }

/* ===== 运行时状态 ===== */
let currentList = [], pos = 0, answeredNow = false, selected = new Set();
const $ = id => document.getElementById(id);
function shuffle(a){ a=[...a]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; }
function byId(id){ return BANK.find(q=>q.id===id); }
function wrongIds(){ return Object.keys(state.wrong).map(Number).filter(id=>byId(id)); }
function correctKeys(q){ return q.type==="tf" ? [q.answer] : q.answer.split(""); }
function isCorrect(q, mine){ const c = correctKeys(q), m = new Set(mine), cs = new Set(c); return m.size===cs.size && [...cs].every(x=>m.has(x)); }
function fmtTime(ms){
  const t = Math.floor(ms/1000), h = Math.floor(t/3600), m = Math.floor(t%3600/60), s = t%60;
  const p = n => String(n).padStart(2,"0");
  return h>0 ? p(h)+":"+p(m)+":"+p(s) : p(m)+":"+p(s);
}

/* ===== 考试状态 ===== */
const EXAM_COUNT = 50, EXAM_SCORE = 2;
let examActive = false, examList = [], examPos = 0, examSel = new Set();
let examAnswers = {}, examStart = 0, examTimer = null, examWrong = [];

/* ===== 控件绑定 ===== */
// 首页入口
$("cardExam").onclick = ()=>startExam();
$("cardSeq").onclick = ()=>startPractice("all");
$("cardWrong").onclick = ()=>startPractice("wrong");
$("homeWrongList").onclick = ()=>{ renderWrongList(); showView("list"); };
$("homeExamHistory").onclick = ()=>{ renderHistory(); showView("history"); };
$("btnHistoryBack").onclick = ()=>goHome();
$("btnClearHistory").onclick = ()=>{
  if(!confirm("确定清空所有考试记录吗？")) return;
  state.examHistory = []; save(); renderHistory();
};
$("homeReset").onclick = ()=>{
  if(!confirm("确定清除所有答题进度和错题记录吗？")) return;
  state = { answered:{}, wrong:{}, mode:"all", idx:0, examHistory:state.examHistory||[] }; save(); refreshBadges();
};
$("btnHome").onclick = ()=>goHome();

$("btnAll").onclick = ()=>startPractice("all");
$("btnWrong").onclick = ()=>startPractice("wrong");
$("btnWrongList").onclick = ()=>{ renderWrongList(); showView("list"); };
$("btnBack").onclick = ()=>showView("quiz");
$("btnReset").onclick = ()=>{
  if(!confirm("确定清除所有答题进度和错题记录吗？")) return;
  state = { answered:{}, wrong:{}, mode:"all", idx:0, examHistory:state.examHistory||[] }; save(); startPractice("all");
};
$("btnClearWrong").onclick = ()=>{
  if(!confirm("确定清空错题集吗？")) return;
  state.wrong = {}; save(); renderWrongList(); refreshBadges();
};
$("btnNext").onclick = ()=>{
  if(examActive){ if(examPos < examList.length-1){ examPos++; renderExamQuestion(); } return; }
  if(pos < currentList.length-1){ pos++; renderQuestion(); } else{ endPractice(); }
};
$("btnPrev").onclick = ()=>{ if(examActive && examPos>0){ examPos--; renderExamQuestion(); } };
$("btnSubmitMulti").onclick = ()=>{
  if(examActive){ recordExamAnswer(); if(examPos<examList.length-1){ examPos++; renderExamQuestion(); } return; }
  const q = byId(currentList[pos]);
  if(q && q.type==="multi" && !answeredNow) checkAnswer(q);
};
$("btnStar").onclick = ()=>{
  if(examActive) return;
  const q = byId(currentList[pos]); if(!q) return;
  if(state.wrong[q.id]){ alert("该题已在错题集中，如需移除请点“移出错题集”"); return; }
  state.wrong[q.id] = true;
  save(); updateStar(q); refreshBadges();
};
$("btnRemoveWrong").onclick = ()=>{
  if(examActive) return;
  const q = byId(currentList[pos]); if(!q) return;
  if(confirm("将第 "+q.id+" 题移出错题集？")){
    delete state.wrong[q.id]; save(); updateStar(q); refreshBadges();
  }
};
$("btnJump").onclick = ()=>{
  const n = parseInt($("jumpInput").value, 10);
  if(isNaN(n)) return;
  const idx = currentList.findIndex(id=>id===n);
  if(idx<0){ alert("当前练习模式中没有第 "+n+" 题"); return; }
  pos = idx; renderQuestion();
};

/* ===== 视图 ===== */
function showView(v){
  const map = {home:"homeView", quiz:"quizView", list:"listView", result:"resultView", history:"historyView"};
  Object.keys(map).forEach(x=>$(map[x]).classList.toggle("hidden", v!==x));
}
function goHome(){
  if(examActive && !confirm("考试正在进行，确定返回首页并退出考试吗？")) return;
  stopExam(); showView("home"); refreshBadges();
}

/* ===== 练习模式 ===== */
function startPractice(mode){
  if(examActive) stopExam();
  state.mode = mode;
  if(mode==="wrong"){
    currentList = shuffle(wrongIds());
    if(currentList.length===0){ alert("错题集还是空的，先去答题吧！"); return; }
  }else{
    currentList = BANK.map(q=>q.id);
  }
  pos = 0;
  if(mode==="all" && state.idx>0 && state.idx<currentList.length){
    if(confirm("检测到上次进度（第 "+(state.idx+1)+" 题），是否从那里继续？")) pos = state.idx;
  }
  save(); showView("quiz"); renderQuestion(); refreshBadges();
}

function renderOptions(q, onPick, locked){
  const box = $("options"); box.innerHTML = "";
  const pairs = q.type==="tf"
    ? [["正确","正确","√"],["错误","错误","×"]]
    : q.options.map(o=>[o.key, o.key+"、 "+o.text, o.key]);
  pairs.forEach(([key,label,badge])=>{
    const d = document.createElement("div");
    d.className = "opt"; d.dataset.key = key;
    d.innerHTML = '<span class="letter">'+badge+'</span><span>'+label+'</span>';
    if(!locked) d.onclick = ()=>onPick(key, q, d); else d.classList.add("locked");
    box.appendChild(d);
  });
}
function renderImages(q){
  const ibox = $("qImages"); ibox.innerHTML = "";
  (q.images||[]).forEach(src=>{
    const img = document.createElement("img");
    img.src = src; img.alt = "第"+q.id+"题配图";
    img.onclick = ()=>img.classList.toggle("zoom");
    ibox.appendChild(img);
  });
}

function renderQuestion(){
  const q = byId(currentList[pos]);
  if(!q){ endPractice(); return; }
  answeredNow = false; selected = new Set();
  $("qNum").textContent = "第 "+(pos+1)+" / "+currentList.length+" 题 · 题号 "+q.id;
  $("qTypeTf").classList.toggle("hidden", q.type!=="tf");
  $("qTypeMulti").classList.toggle("hidden", q.type!=="multi");
  $("qText").textContent = q.stem;
  $("result").className = "result"; $("result").innerHTML = "";
  $("btnNext").classList.add("hidden"); $("btnPrev").classList.add("hidden");
  $("btnSubmitMulti").classList.toggle("hidden", q.type!=="multi");
  updateStar(q); renderImages(q);
  renderOptions(q, choose, false);
  updateProgress();
}
function choose(key,q,el){
  if(answeredNow) return;
  if(q.type==="multi"){
    if(selected.has(key)){ selected.delete(key); el.classList.remove("sel"); }
    else{ selected.add(key); el.classList.add("sel"); }
    return;
  }
  selected = new Set([key]);
  checkAnswer(q);
}
function checkAnswer(q){
  if(answeredNow) return;
  if(q.type==="multi" && selected.size===0){ alert("请至少选择一个选项"); return; }
  answeredNow = true;
  state.answered[q.id] = true;
  if(state.mode==="all") state.idx = pos;
  save();
  const correct = correctKeys(q), mine = [...selected], ok = isCorrect(q, mine);
  document.querySelectorAll("#options .opt").forEach(o=>{
    const k = o.dataset.key;
    o.classList.add("locked"); o.classList.remove("sel");
    if(correct.includes(k)) o.classList.add("correct");
    else if(selected.has(k)) o.classList.add("wrong");
  });
  // 答错自动加入错题集；答对不再自动移除，需手动移除
  if(!ok) state.wrong[q.id] = true;
  save(); updateStar(q); refreshBadges();
  const r = $("result");
  if(ok){
    r.className="result show right";
    r.innerHTML="<b>✔ 回答正确！</b><br>正确答案："+q.answer;
  }else{
    r.className="result show false";
    r.innerHTML="<b>✘ 回答错误</b><br>你的选择："+(mine.join("、")||"未作答")+
      "　｜　<b>正确答案："+q.answer+"</b>"+
      (q.type==="multi"?"<br><span style='font-size:13px'>（多选题，请记住所有正确选项）</span>":"");
  }
  $("btnSubmitMulti").classList.add("hidden");
  $("btnNext").textContent = (pos===currentList.length-1) ? "完成 ✓" : "下一题 →";
  $("btnNext").classList.remove("hidden");
  updateProgress();
}
function endPractice(){
  pos = 0;
  if(state.mode==="wrong" && wrongIds().length===0){
    alert("恭喜！错题已全部复习完成，错题集已清空。");
    startPractice("all"); return;
  }
  renderQuestion();
}
function updateProgress(){
  const done = Object.keys(state.answered).length;
  $("progText").textContent = "已答 "+done+" / "+BANK.length+" 题";
  $("bar").style.width = (done/BANK.length*100)+"%";
}
function updateStar(q){
  const on = !!state.wrong[q.id];
  $("btnStar").classList.toggle("on", on);
  $("btnStar").textContent = on ? "★" : "☆";
  $("btnStar").title = on ? "已在错题集中" : "点击加入错题集";
  $("btnRemoveWrong").classList.toggle("hidden", !on);
}
function refreshBadges(){
  const n = wrongIds().length;
  $("wrongBadge").textContent = n ? "("+n+")" : "";
  $("listCount").textContent = "共 "+n+" 题";
  $("homeWrongCount").textContent = n;
}
function renderWrongList(){
  const box=$("wrongList"); box.innerHTML="";
  const ids=wrongIds();
  if(ids.length===0){ box.innerHTML='<div class="empty">错题集为空。答错的题会自动加入，答对的题也可点 ☆ 手动加入。</div>'; return; }
  ids.forEach(id=>{
    const q=byId(id), row=document.createElement("div"); row.className="row";
    row.innerHTML='<span class="num">'+q.id+'</span><span class="txt">'+q.stem+'</span>'+
      '<button class="ghost" data-a="v">查看</button><button class="danger" data-a="d">移除</button>';
    row.querySelector('[data-a="v"]').onclick=()=>{ currentList=[id]; pos=0; showView("quiz"); renderQuestion(); };
    row.querySelector('[data-a="d"]').onclick=()=>{
      if(confirm("将第 "+id+" 题移出错题集？")){ delete state.wrong[id]; save(); renderWrongList(); refreshBadges(); }
    };
    box.appendChild(row);
  });
}

/* ===== 模拟考试 ===== */
function startExam(){
  if(BANK.length < EXAM_COUNT){ alert("题库不足 "+EXAM_COUNT+" 题"); return; }
  examActive = true;
  examList = shuffle(BANK.map(q=>q.id)).slice(0, EXAM_COUNT);
  examPos = 0; examAnswers = {}; examWrong = []; examSel = new Set();
  examStart = Date.now();
  $("examBar").classList.remove("hidden");
  $("examSheet").classList.remove("hidden");
  $("jumpbar").classList.add("hidden");
  $("btnStar").classList.add("hidden");
  $("btnAll").classList.add("hidden"); $("btnWrong").classList.add("hidden");
  $("btnWrongList").classList.add("hidden"); $("btnReset").classList.add("hidden");
  $("btnSubmitExam").classList.remove("hidden"); $("btnQuitExam").classList.remove("hidden");
  $("btnNext").textContent = "下一题 →";
  if(examTimer) clearInterval(examTimer);
  examTimer = setInterval(()=>{ $("examTime").textContent = fmtTime(Date.now()-examStart); }, 1000);
  showView("quiz"); renderExamQuestion();
}
function stopExam(){
  examActive = false;
  if(examTimer){ clearInterval(examTimer); examTimer = null; }
  $("examBar").classList.add("hidden");
  $("examSheet").classList.add("hidden");
  $("jumpbar").classList.remove("hidden");
  $("btnStar").classList.remove("hidden");
  $("btnAll").classList.remove("hidden"); $("btnWrong").classList.remove("hidden");
  $("btnWrongList").classList.remove("hidden"); $("btnReset").classList.remove("hidden");
  $("btnPrev").classList.add("hidden");
  $("result").className = "result"; $("result").innerHTML = "";
}
function renderExamQuestion(){
  const q = byId(examList[examPos]);
  examSel = new Set(examAnswers[q.id] || []);
  $("qNum").textContent = "考试第 "+(examPos+1)+" / "+EXAM_COUNT+" 题 · 题号 "+q.id;
  $("qTypeTf").classList.toggle("hidden", q.type!=="tf");
  $("qTypeMulti").classList.toggle("hidden", q.type!=="multi");
  $("qText").textContent = q.stem;
  $("result").className = "result"; $("result").innerHTML = "";
  $("btnPrev").classList.toggle("hidden", examPos===0);
  $("btnSubmitMulti").classList.toggle("hidden", q.type!=="multi");
  $("btnNext").classList.remove("hidden");
  $("btnNext").textContent = examPos===EXAM_COUNT-1 ? "最后一题" : "下一题 →";
  renderImages(q);
  renderOptions(q, pickExam, false);
  examSel.forEach(k=>{ const el=document.querySelector('#options .opt[data-key="'+k+'"]'); if(el) el.classList.add("sel"); });
  renderSheet(); updateExamBar();
}
function pickExam(key,q,el){
  if(q.type==="multi"){
    if(examSel.has(key)){ examSel.delete(key); el.classList.remove("sel"); }
    else{ examSel.add(key); el.classList.add("sel"); }
  }else{
    examSel = new Set([key]);
    document.querySelectorAll("#options .opt").forEach(o=>o.classList.remove("sel"));
    el.classList.add("sel");
  }
  recordExamAnswer();
}
function recordExamAnswer(){
  const id = examList[examPos];
  if(examSel.size===0) delete examAnswers[id];
  else examAnswers[id] = [...examSel];
  renderSheet(); updateExamBar();
}
function updateExamBar(){
  $("examDone").textContent = Object.keys(examAnswers).filter(id=>examList.includes(Number(id))).length;
  $("examTime").textContent = fmtTime(Date.now()-examStart);
}
function renderSheet(){
  const box = $("examSheet"); box.innerHTML = "";
  examList.forEach((id,i)=>{
    const b = document.createElement("button");
    b.className = "sheet-btn" + (examAnswers[id] ? " answered" : "") + (i===examPos ? " current" : "");
    b.textContent = i+1;
    b.title = "第 "+id+" 题"+(examAnswers[id]?"（已作答）":"");
    b.onclick = ()=>{ if(i!==examPos){ recordExamAnswer(); examPos=i; renderExamQuestion(); } };
    box.appendChild(b);
  });
}
$("btnSubmitExam").onclick = ()=>{
  recordExamAnswer();
  const un = examList.filter(id=>!examAnswers[id]).length;
  if(un>0 && !confirm("还有 "+un+" 题未作答，确定交卷吗？")) return;
  finishExam();
};
$("btnQuitExam").onclick = ()=>{
  if(confirm("退出考试？本次作答不会保存。")){ stopExam(); startPractice("all"); }
};
function finishExam(){
  if(!examActive) return;
  examActive = false; // 防重复交卷
  if(examTimer){ clearInterval(examTimer); examTimer = null; }
  const elapsed = Date.now()-examStart;
  examWrong = [];
  examList.forEach(id=>{
    const q = byId(id), mine = examAnswers[id] || [];
    if(!isCorrect(q, mine)) examWrong.push({ id, mine, ans:q.answer, stem:q.stem });
  });
  const right = EXAM_COUNT - examWrong.length;
  const score = right * EXAM_SCORE;
  // 保存考试记录
  state.examHistory.unshift({
    date: Date.now(), score, right, elapsed,
    wrong: examWrong.map(w=>({ id:w.id, mine:w.mine, ans:w.ans, stem:w.stem }))
  });
  save();
  $("scoreVal").textContent = score;
  $("scoreTime").textContent = fmtTime(elapsed);
  $("scoreRight").textContent = right;
  $("examWrongCount").textContent = "共 "+examWrong.length+" 题";
  const box = $("examWrongList"); box.innerHTML = "";
  if(examWrong.length===0){ box.innerHTML='<div class="empty">🎉 全部答对，没有错题！</div>'; }
  else examWrong.forEach(w=>{
    const row = document.createElement("div"); row.className = "wrong-item";
    row.innerHTML = '<div class="stem">第 '+w.id+' 题 · '+w.stem+'</div>'+
      '<div class="ans">你的答案：'+(w.mine.join("、")||"未作答")+
      '　正确：<em>'+w.ans+'</em></div>';
    box.appendChild(row);
  });
  stopExam(); showView("result");
}
$("btnExamAgain").onclick = ()=>startExam();
$("btnAddExamWrong").onclick = ()=>{
  if(examWrong.length===0){ alert("本次没有错题"); return; }
  examWrong.forEach(w=>{ state.wrong[w.id] = true; });
  save(); refreshBadges();
  alert("已将 "+examWrong.length+" 道错题加入错题集");
};
/* ===== 考试记录 ===== */
function renderHistory(){
  const box = $("historyList"); box.innerHTML = "";
  const hist = state.examHistory || [];
  $("historyCount").textContent = "共 "+hist.length+" 次";
  if(hist.length===0){ box.innerHTML='<div class="empty">还没有考试记录，完成一次模拟考试后会自动记录。</div>'; return; }
  hist.forEach((rec,i)=>{
    const d = new Date(rec.date);
    const dateStr = d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")+
      " "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
    const row = document.createElement("div"); row.className = "row";
    row.innerHTML = '<span class="num">#'+(hist.length-i)+'</span>'+
      '<span class="txt">'+dateStr+'　得分 <b style="color:var(--brand2)">'+rec.score+'</b> 分　答对 '+rec.right+'/50　用时 '+fmtTime(rec.elapsed)+'　错题 '+(rec.wrong||[]).length+' 题</span>'+
      '<button class="ghost" data-a="detail">详情</button>';
    row.querySelector('[data-a="detail"]').onclick = ()=>{
      const lines = (rec.wrong||[]).map(w=>"第"+w.id+"题 · "+(w.stem||"")+"\n  你的答案："+(w.mine&&w.mine.join("、")||"未作答")+"　正确："+w.ans);
      alert("考试 #"+(hist.length-i)+"\n成绩："+rec.score+" 分　答对："+rec.right+"/50　用时："+fmtTime(rec.elapsed)+
        "\n\n错题 "+((rec.wrong||[]).length)+" 题：\n"+(lines.join("\n\n")||"无"));
    };
    box.appendChild(row);
  });
}

/* ===== 初始化 ===== */
$("btnExam").onclick = ()=>startExam();
$("btnResultBack").onclick = ()=>goHome();
$("totalCount").textContent = BANK.length;
currentList = BANK.map(q=>q.id);
if(state.mode==="wrong" && wrongIds().length>0) currentList=shuffle(wrongIds());
else if(state.idx>0 && state.idx<BANK.length) pos=state.idx;
refreshBadges(); renderQuestion(); showView("home");
})();
