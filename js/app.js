/* 计算思维导论 · 在线答题系统（含模拟考试 / 题型专练 / 快捷键） */
(function(){
"use strict";
const BANK = (window.QUESTION_BANK && window.QUESTION_BANK.questions) || [];

/* ===== 存储：Cookie + localStorage 双写 ===== */
const KEY = "cts_quiz_v3";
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
let state = readStore() || { answered:{}, wrong:{}, mode:"all", idx:0, examHistory:[], streak:{}, settings:{}, pos:{}, judged:{}, answers:{}, modeAnswers:{} };
state.answered = state.answered || {}; state.wrong = state.wrong || {};
state.answers = state.answers || {};   // 每题作答记录 id -> {mine:[], ok, ans}，用于退出后恢复显示
state.modeAnswers = state.modeAnswers || {}; // 各模式已作答题 id 集合，用于"是否继续"判断
state.mode = state.mode || "all"; state.idx = state.idx || 0;
state.examHistory = state.examHistory || [];
state.streak = state.streak || {};       // 错题连续答对次数
state.settings = state.settings || {};   // 用户设置
state.pos = state.pos || {};             // 各模式独立练习位置
state.judged = state.judged || {};       // 每题最后一次判定是否正确（用于正确率统计）
const HISTORY_MAX = 5;                   // 只保留最近5次考试
function save(){ writeStore(state); }

/* ===== 运行时状态 ===== */
let currentList = [], pos = 0, answeredNow = false, selected = new Set();
const $ = id => document.getElementById(id);
function shuffle(a){ a=[...a]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; }
function byId(id){ return BANK.find(q=>q.id===id); }
function wrongIds(){ return Object.keys(state.wrong).map(Number).filter(id=>byId(id)); }
function correctKeys(q){ return q.type==="tf" ? [q.answer] : q.answer.split(""); }
function isCorrect(q, mine){ const c = correctKeys(q), m = new Set(mine), cs = new Set(c); return m.size===cs.size && [...cs].every(x=>m.has(x)); }
function typeName(t){ return t==="single"?"单选题":t==="multi"?"多选题":t==="tf"?"判断题":"题目"; }
function typeClass(t){ return t==="single"?"single":t==="multi"?"multi":"tf"; }
function fmtTime(ms){
  const t = Math.floor(ms/1000), h = Math.floor(t/3600), m = Math.floor(t%3600/60), s = t%60;
  const p = n => String(n).padStart(2,"0");
  return h>0 ? p(h)+":"+p(m)+":"+p(s) : p(m)+":"+p(s);
}

/* ===== 考试状态 ===== */
const EXAM_COUNT = 50, EXAM_SCORE = 2, EXAM_LIMIT_SEC = 3600;
const EXAM_PLAN = { single:30, multi:10, tf:10 };
let examActive = false, examList = [], examPos = 0, examSel = new Set();
let examAnswers = {}, examStart = 0, examTimer = null, examWrong = [], examTimed = false, examDeadline = 0;
let currentPaper = null, paperFilter = "all", paperFromHistory = false;
let browsePos = 0, typePracticeType = null, currentPosKey = "all";
let practiceStart = 0, practiceCorrect = 0; // 本轮练习统计（完成小结用）
let sessionAnswered = new Set();           // 本轮实际作答过的题（用于"本组已答"进度，跨模式/跨轮独立）
let quizReturnTo = "home"; // 答题页返回目标：home 或 list（错题集）

/* ============================================================
   视图切换
   ============================================================ */
function showView(v){
  const map = {home:"homeView", setup:"examSetupView", type:"typeView", quiz:"quizView",
               browse:"browseView", list:"listView", history:"historyView", result:"resultView"};
  Object.keys(map).forEach(x=>$(map[x]).classList.toggle("hidden", v!==x));
}
function goHome(){
  if(examActive && !confirm("考试正在进行，确定返回首页并退出考试吗？")) return;
  stopExam(); renderHomeStats(); showView("home"); refreshBadges();
}
// 答题页的返回按钮：根据来源回到首页或错题集
function quizBack(){
  if(quizReturnTo==="list"){
    wrongFilter="all"; renderWrongList(); showView("list");
    $("btnHome").textContent = "← 返回首页"; quizReturnTo="home";
  }else{
    goHome();
  }
}
// 从错题集进入单题查看
function viewWrongQuestion(id){
  quizReturnTo = "list";
  $("btnHome").textContent = "← 返回错题集";
  currentList=[id]; pos=0; state.mode="single";
  practiceStart = Date.now(); practiceCorrect = 0; sessionAnswered = new Set();
  showView("quiz"); renderQuestion();
}

/* ============================================================
   首页统计 / 题型专练选择
   ============================================================ */
function renderHomeStats(){
  const answered = Object.keys(state.answered).length;
  const judgedVals = Object.values(state.judged);
  const right = judgedVals.filter(v=>v===true).length;
  const rate = judgedVals.length ? Math.round(right/judgedVals.length*100) : 0;
  const last = state.examHistory[0];
  const box = $("homeStats"); box.innerHTML = "";
  const stats = [
    ["已练", answered+" / "+BANK.length],
    ["错题", wrongIds().length+" 题"],
    ["练习正确率", answered ? rate+"%" : "—"],
    ["最近成绩", last ? last.score+" 分" : "—"]
  ];
  stats.forEach(([label,val])=>{
    const d = document.createElement("div"); d.className="stat";
    d.innerHTML = "<b>"+val+"</b>"+label;
    box.appendChild(d);
  });
}
function openTypeSelect(){
  $("typeCountSingle").textContent = BANK.filter(q=>q.type==="single").length+" 题";
  $("typeCountMulti").textContent  = BANK.filter(q=>q.type==="multi").length+" 题";
  $("typeCountTf").textContent     = BANK.filter(q=>q.type==="tf").length+" 题";
  showView("type");
}

/* ============================================================
   练习模式（顺序 / 错题 / 题型专练）
   ============================================================ */
function startPractice(mode, type){
  if(examActive) stopExam();
  quizReturnTo = "home"; $("btnHome").textContent = "← 返回首页";
  state.mode = mode;
  if(mode==="wrong"){
    currentList = shuffle(wrongIds());
    if(currentList.length===0){ alert("错题集还是空的，先去答题吧！"); return; }
    $("modeLabel").textContent = "错题练习";
  }else if(mode==="type"){
    typePracticeType = type;
    currentList = shuffle(BANK.filter(q=>q.type===type).map(q=>q.id));
    if(currentList.length===0){ alert("该题型暂无题目"); return; }
    $("modeLabel").textContent = typeName(type)+"专练";
  }else{
    currentList = BANK.map(q=>q.id);
    $("modeLabel").textContent = "顺序练习";
  }
  pos = 0;
  const pkey = mode==="type" ? "type_"+type : mode; // 题型专练按题型分开记
  // 用"当前模式下是否有答题记录"判断，而非位置（位置会因跳题/上一题失准）
  const answeredInMode = Object.keys(state.modeAnswers[pkey]||{}).length;
  const savedPos = state.pos[pkey] || 0;
  if(answeredInMode>0){
    const resumePos = (savedPos>0 && savedPos<currentList.length) ? savedPos : 0;
    if(confirm("检测到"+ $("modeLabel").textContent +"有 "+answeredInMode+" 道答题记录，是否继续？\n\n点「确定」继续上次进度；点「取消」清空本模式作答记录，从第一题重新开始。")){
      pos = resumePos; // 继续：保留记录与位置
    }else{
      // 取消：清空本模式的作答记录，真正从头开始
      Object.keys(state.modeAnswers[pkey]||{}).forEach(id=>{
        delete state.answers[id]; delete state.answered[id]; delete state.judged[id];
      });
      state.modeAnswers[pkey] = {};
      state.pos[pkey] = 0;
      if(mode==="all") state.idx = 0;
      if(mode==="wrong") Object.keys(state.streak).forEach(k=>delete state.streak[k]);
    }
  }
  currentPosKey = pkey;
  practiceStart = Date.now(); practiceCorrect = 0; sessionAnswered = new Set(); // 开启新一轮练习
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
// 原 PDF 中确实缺图、但题干又引用了图的题目（核对确认，非网页故障）
const MISSING_IMG_IDS = [92];
function renderImages(q, into){
  const ibox = $(into); ibox.innerHTML = "";
  if(MISSING_IMG_IDS.indexOf(q.id)>=0){
    const tip = document.createElement("div");
    tip.className = "no-image-tip";
    tip.textContent = "ℹ 原题引用的电路图在原 PDF 中缺失，不影响作答";
    ibox.appendChild(tip);
  }
  (q.images||[]).forEach(src=>{
    const img = document.createElement("img");
    img.src = src; img.alt = "第"+q.id+"题配图";
    img.onclick = ()=>img.classList.toggle("zoom");
    ibox.appendChild(img);
  });
}
function setTypeTag(q){
  const tag = $("qTypeTag");
  tag.className = "badge type-big badge-"+typeClass(q.type);
  tag.textContent = typeName(q.type);
}

function renderQuestion(){
  const q = byId(currentList[pos]);
  if(!q){ endPractice(); return; }
  state.pos[currentPosKey] = pos; // 记住本模式位置
  save();
  answeredNow = false; selected = new Set();
  setTypeTag(q);
  $("qNum").textContent = "第 "+(pos+1)+" / "+currentList.length+" 题";
  $("qText").textContent = q.stem;
  $("result").className = "result"; $("result").innerHTML = "";
  $("btnNext").classList.add("hidden");
  $("btnPrev").classList.toggle("hidden", pos===0); // 练习模式上一题按钮
  // 跳过本题：仅顺序练习模式、且本题未作答时显示
  $("btnSkip").classList.toggle("hidden", !(state.mode==="all" && !state.answers[q.id]));
  $("btnRetry").classList.add("hidden");
  $("btnSubmitMulti").classList.toggle("hidden", q.type!=="multi");
  $("btnSubmitMulti").textContent = "提交答案";
  updateStar(q); renderImages(q,"qImages"); renderOptions(q, choose, false);
  updateProgress();
  // 恢复已作答过的题：显示当时的选择、对错、正确答案
  const saved = state.answers[q.id];
  if(saved) restoreAnswerDisplay(q, saved);
}
/* 恢复已作答题目的显示（选项标记 + 结果条），不再计入统计 */
function restoreAnswerDisplay(q, saved){
  answeredNow = true;
  selected = new Set(saved.mine||[]);
  const correct = correctKeys(q);
  document.querySelectorAll("#options .opt").forEach(o=>{
    const k = o.dataset.key;
    o.classList.add("locked"); o.classList.remove("sel");
    if(correct.includes(k)) o.classList.add("correct");
    else if(selected.has(k)) o.classList.add("wrong");
  });
  const r = $("result");
  if(saved.ok){
    r.className = "result show right";
    r.innerHTML = "<b>✔ 回答正确！</b><br>正确答案："+q.answer+
      "<br><span style='font-size:12px;color:var(--muted)'>（历史作答记录）</span>";
  }else{
    r.className = "result show false";
    r.innerHTML = "<b>✘ 回答错误</b><br>你的选择："+((saved.mine||[]).join("、")||"未作答")+
      "　｜　<b>正确答案："+q.answer+"</b>"+
      "<br><span style='font-size:12px;color:var(--muted)'>（历史作答记录）</span>";
  }
  $("btnSubmitMulti").classList.add("hidden");
  $("btnSkip").classList.add("hidden");
  $("btnRetry").classList.remove("hidden");
  $("btnNext").textContent = (pos===currentList.length-1) ? "完成 ✓" : "下一题 →";
  $("btnNext").classList.remove("hidden");
}
let isRetryNow = false; // 重做题标记：重做只用于本次学习展示，不写统计与掌握度
let justMastered = false; // 本题刚因连对2次被移出错题集（仅错题练习模式）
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
  const correct = correctKeys(q), mine = [...selected], ok = isCorrect(q, mine);
  document.querySelectorAll("#options .opt").forEach(o=>{
    const k = o.dataset.key;
    o.classList.add("locked"); o.classList.remove("sel");
    if(correct.includes(k)) o.classList.add("correct");
    else if(selected.has(k)) o.classList.add("wrong");
  });
  if(!isRetryNow){
    sessionAnswered.add(q.id); // 本组已答（本轮独立统计，重做不重复计）
    // 记录到当前模式（用于"是否继续"判断，重做不重复记）
    const mk = state.mode==="type" ? "type_"+typePracticeType : state.mode;
    if(!state.modeAnswers[mk]) state.modeAnswers[mk] = {};
    state.modeAnswers[mk][q.id] = true;
    if(ok) practiceCorrect++; // 本轮答对数（重做不计）
    // 持久化本题作答（退出后恢复用）：记录选项与对错
    state.answers[q.id] = { mine:[...selected], ok, ans:q.answer };
    // 统计：每题只记最后一次判定
    state.judged[q.id] = ok;
    // 答错自动加入错题集：所有模式通用
    if(!ok){ state.wrong[q.id] = true; }
    // 【"连对2次自动移出"的掌握度逻辑只在错题练习模式生效，与顺序/题型专练隔离】
    if(state.mode==="wrong"){
      if(!ok){
        state.streak[q.id] = 0;
      }else if(state.wrong[q.id]){
        state.streak[q.id] = (state.streak[q.id]||0) + 1;
        if(state.streak[q.id] >= 2){ delete state.wrong[q.id]; delete state.streak[q.id]; justMastered = true; }
      }
    }
  }
  const wasRetry = isRetryNow;
  const mastered = justMastered;
  isRetryNow = false; justMastered = false;
  save(); updateStar(q); refreshBadges();
  const r = $("result");
  if(ok){
    r.className="result show right";
    let msg = "<b>✔ 回答正确！</b><br>正确答案："+q.answer;
    if(wasRetry) msg += "<br><span style='font-size:13px'>（重做模式，不计入统计）</span>";
    else if(mastered) msg += "<br><span style='font-size:13px;color:#166534;font-weight:600'>🎉 连续答对 2 次，本题已移出错题集！</span>";
    else if(state.mode==="wrong" && state.streak[q.id]) msg += "<br><span style='font-size:13px'>错题连对 "+state.streak[q.id]+"/2 次，再对 1 次即可移出错题集</span>";
    r.innerHTML = msg;
  }else{
    r.className="result show false";
    r.innerHTML="<b>✘ 回答错误</b><br>你的选择："+(mine.join("、")||"未作答")+
      "　｜　<b>正确答案："+q.answer+"</b>"+
      (wasRetry?"<br><span style='font-size:13px'>（重做模式，不计入统计）</span>":"")+
      (q.type==="multi"?"<br><span style='font-size:13px'>（多选题，请记住所有正确选项）</span>":"");
  }
  $("btnSubmitMulti").classList.add("hidden");
  $("btnSkip").classList.add("hidden"); // 已作答不再显示跳过
  $("btnRetry").classList.remove("hidden");
  $("btnNext").textContent = (pos===currentList.length-1) ? "完成 ✓" : "下一题 →";
  $("btnNext").classList.remove("hidden");
  updateProgress();
}
function retryQuestion(){
  const q = byId(currentList[pos]); if(!q) return;
  isRetryNow = true; justMastered = false; // 重做不写统计/掌握度
  answeredNow = false; selected = new Set();
  $("result").className="result"; $("result").innerHTML="";
  $("btnRetry").classList.add("hidden"); $("btnNext").classList.add("hidden");
  $("btnSubmitMulti").classList.toggle("hidden", q.type!=="multi");
  renderOptions(q, choose, false);
}
function endPractice(){
  const total = currentList.length;
  const done = currentList.filter(id=>state.answers[id]).length;
  const elapsed = practiceStart ? Date.now()-practiceStart : 0;
  const msg = "🎉 本组练习完成！\n\n"+
    "本组题数："+total+" 题\n"+
    "已作答："+done+" 题\n"+
    "答对："+practiceCorrect+" 题\n"+
    "用时："+fmtTime(elapsed)+"\n\n"+
    "点「确定」从第一题重新开始，点「取消」回首页";
  if(confirm(msg)){
    pos = 0; state.pos[currentPosKey]=0;
    practiceStart = Date.now(); practiceCorrect = 0; sessionAnswered = new Set();
    if(state.mode==="wrong"){
      // 重新从最新错题集构建：本轮已连对2次移出的题不再进入下一轮
      const remain = wrongIds();
      if(remain.length===0){ startPractice("all"); return; }
      currentList = shuffle(remain);
    }
    save(); renderQuestion();
  }else{
    goHome();
  }
}
function updateProgress(){
  let total, done;
  if(examActive){
    // 考试模式：按本卷答题卡统计
    total = examList.length;
    done = examList.filter(id=>examAnswers[id]).length;
    $("progText").textContent = "本卷已答 "+done+" / "+total+" 题";
  }else{
    // 练习模式：统计本组中有作答记录的题（含退出后恢复的历史作答）
    total = currentList.length || BANK.length;
    done = currentList.filter(id=>state.answers[id]).length;
    $("progText").textContent = "本组已答 "+done+" / "+total+" 题";
  }
  $("bar").style.width = (total ? done/total*100 : 0)+"%";
}
function updateStar(q){
  const on = !!state.wrong[q.id];
  $("btnStar").classList.toggle("on", on);
  $("btnStar").textContent = on ? "★" : "☆";
  $("btnStar").title = on ? "已在错题集中" : "点击加入错题集";
  $("btnRemoveWrong").classList.toggle("hidden", !on);
}
function refreshBadges(){
  $("listCount").textContent = "共 "+wrongIds().length+" 题";
  $("homeWrongCount").textContent = wrongIds().length;
}
let wrongFilter = "all";
function renderWrongList(){
  document.querySelectorAll(".wrong-filter button").forEach(b=>{
    b.className = b.dataset.wf===wrongFilter ? "primary" : "ghost";
  });
  const box=$("wrongList"); box.innerHTML="";
  let ids=wrongIds();
  if(wrongFilter!=="all") ids = ids.filter(id=>{ const q=byId(id); return q && q.type===wrongFilter; });
  if(ids.length===0){ box.innerHTML='<div class="empty">'+(wrongIds().length===0?"错题集为空。答错自动加入，答对连续2次自动移出。":"该题型下暂无错题。")+'</div>'; return; }
  ids.forEach(id=>{
    const q=byId(id), row=document.createElement("div"); row.className="row";
    row.innerHTML='<span class="num">'+q.id+'</span><span class="txt">'+q.stem+'</span>'+
      '<button class="ghost" data-a="v">查看</button><button class="danger" data-a="d">移除</button>';
    row.querySelector('[data-a="v"]').onclick=()=>viewWrongQuestion(id);
    row.querySelector('[data-a="d"]').onclick=()=>{
      delete state.wrong[id]; delete state.streak[id]; save(); renderWrongList(); refreshBadges();
    };
    box.appendChild(row);
  });
}

/* ============================================================
   浏览全部题目（搜索 / 跳转）
   ============================================================ */
function openBrowse(){
  browsePos = 0;
  $("browseSearchInput").value=""; $("browseJumpInput").value="";
  $("browseResultBox").classList.add("hidden"); $("btnBrowseClearSearch").classList.add("hidden");
  showView("browse"); renderBrowse();
}
function renderBrowse(){
  const q = BANK[browsePos];
  if(!q) return;
  const tag = $("browseTypeTag");
  tag.className = "badge type-big badge-"+typeClass(q.type);
  tag.textContent = typeName(q.type);
  $("browseNum").textContent = "第 "+(browsePos+1)+" / "+BANK.length+" 题";
  $("browseText").textContent = q.stem;
  renderImages(q,"browseImages");
  const box = $("browseOptions"); box.innerHTML = "";
  const correct = correctKeys(q);
  const pairs = q.type==="tf" ? [["正确","正确","√"],["错误","错误","×"]]
                              : q.options.map(o=>[o.key, o.key+"、 "+o.text, o.key]);
  pairs.forEach(([key,label,badge])=>{
    const d = document.createElement("div");
    d.className = "opt locked" + (correct.includes(key) ? " correct" : "");
    d.innerHTML = '<span class="letter">'+badge+'</span><span>'+label+'</span>';
    box.appendChild(d);
  });
  $("browseAnswer").innerHTML = "正确答案：<b>"+q.answer+"</b>";
  $("btnBrowsePrev").disabled = browsePos===0;
  $("btnBrowseNext").disabled = browsePos===BANK.length-1;
}
function doBrowseSearch(){
  const kw = $("browseSearchInput").value.trim();
  if(!kw){ alert("请输入关键词"); return; }
  const low = kw.toLowerCase();
  const hits = BANK.filter(q=>{
    const opts = (q.options||[]).map(o=>o.text).join(" ");
    return (q.stem+" "+opts+" "+q.answer).toLowerCase().includes(low);
  });
  $("browseResultBox").classList.remove("hidden");
  $("btnBrowseClearSearch").classList.remove("hidden");
  $("browseResultCount").textContent = "找到 "+hits.length+" 道与「"+kw+"」相关的题目";
  const box = $("browseResultList"); box.innerHTML = "";
  if(hits.length===0){ box.innerHTML='<div class="browse-noresult">没有找到匹配的题目，换个关键词试试</div>'; return; }
  const escRe = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(escRe, "gi");
  hits.forEach(q=>{
    const row = document.createElement("div"); row.className="browse-result-item";
    row.innerHTML = '<span class="rid">题号 '+q.id+'</span><span class="rstem">'+q.stem.replace(re, m=>"<mark>"+m+"</mark>")+'</span>';
    row.onclick = ()=>{ const idx = BANK.findIndex(x=>x.id===q.id); if(idx>=0){ browsePos=idx; renderBrowse(); } };
    box.appendChild(row);
  });
}

/* ============================================================
   模拟考试
   ============================================================ */
function buildExamList(){
  // 按 30单选 + 10多选 + 10判断 抽题
  const pool = { single: shuffle(BANK.filter(q=>q.type==="single").map(q=>q.id)),
                 multi:  shuffle(BANK.filter(q=>q.type==="multi").map(q=>q.id)),
                 tf:     shuffle(BANK.filter(q=>q.type==="tf").map(q=>q.id)) };
  const picked = [];
  Object.keys(EXAM_PLAN).forEach(t=>{ picked.push(...pool[t].slice(0, EXAM_PLAN[t])); });
  return shuffle(picked);
}
function startExam(){
  quizReturnTo = "home"; $("btnHome").textContent = "← 返回首页";
  examTimed = !!$("examTimed").checked;
  examDeadline = examTimed ? Date.now() + EXAM_LIMIT_SEC*1000 : 0;
  examActive = true;
  examList = buildExamList();
  examPos = 0; examAnswers = {}; examWrong = []; examSel = new Set();
  examStart = Date.now();
  $("examBar").classList.remove("hidden");
  $("examSheet").classList.remove("hidden");
  $("jumpbar").classList.add("hidden");
  $("btnStar").classList.add("hidden");
  $("btnRemoveWrong").classList.add("hidden");
  $("modeLabel").textContent = "模拟考试";
  $("examTimeLabel").textContent = examTimed ? "剩余" : "用时";
  $("btnSubmitExam").classList.remove("hidden"); $("btnQuitExam").classList.remove("hidden");
  $("btnNext").textContent = "下一题 →";
  if(examTimer) clearInterval(examTimer);
  examTimer = setInterval(tickExam, 1000);
  showView("quiz"); renderExamQuestion();
}
function tickExam(){
  if(examTimed){
    const remainMs = examDeadline - Date.now(); // 绝对时间，切后台也准
    $("examTime").textContent = fmtTime(Math.max(0, remainMs));
    if(remainMs<=0){
      clearInterval(examTimer); examTimer=null;
      alert("考试时间到，系统自动交卷！");
      finishExam(); return;
    }
  }else{
    $("examTime").textContent = fmtTime(Date.now()-examStart);
  }
}
function stopExam(){
  examActive = false;
  if(examTimer){ clearInterval(examTimer); examTimer = null; }
  $("examBar").classList.add("hidden");
  $("examSheet").classList.add("hidden");
  $("jumpbar").classList.remove("hidden");
  $("btnStar").classList.remove("hidden");
  $("btnPrev").classList.add("hidden");
  $("btnRemoveWrong").classList.add("hidden");
  $("result").className = "result"; $("result").innerHTML = "";
}
function renderExamQuestion(){
  const q = byId(examList[examPos]);
  examSel = new Set(examAnswers[q.id] || []);
  setTypeTag(q);
  $("qNum").textContent = "考试第 "+(examPos+1)+" / "+EXAM_COUNT+" 题";
  $("qText").textContent = q.stem;
  $("result").className = "result"; $("result").innerHTML = "";
  $("btnPrev").classList.toggle("hidden", examPos===0);
  $("btnRetry").classList.add("hidden");
  $("btnSubmitMulti").classList.add("hidden"); // 考试模式点选即暂存，只需一个「下一题」按钮
  $("btnNext").classList.remove("hidden");
  $("btnNext").textContent = examPos===EXAM_COUNT-1 ? "交卷 ✓" : "下一题 →";
  renderImages(q,"qImages"); renderOptions(q, pickExam, false);
  examSel.forEach(k=>{ const el=document.querySelector('#options .opt[data-key="'+k+'"]'); if(el) el.classList.add("sel"); });
  renderSheet(); updateExamBar(); updateProgress();
}
function pickExam(key,q,el){
  // 考试模式：所有题型点选即暂存；多选可切换，其它题型单选切换
  if(examSel.has(key)){ examSel.delete(key); el.classList.remove("sel"); }
  else{
    if(q.type!=="multi"){ examSel.clear(); document.querySelectorAll("#options .opt").forEach(o=>o.classList.remove("sel")); }
    examSel.add(key); el.classList.add("sel");
  }
  recordExamAnswer();
}
function recordExamAnswer(){
  const id = examList[examPos];
  if(examSel.size===0) delete examAnswers[id]; else examAnswers[id] = [...examSel];
  renderSheet(); updateExamBar(); updateProgress();
}
function updateExamBar(){
  $("examDone").textContent = Object.keys(examAnswers).filter(id=>examList.includes(Number(id))).length;
}
function renderSheet(){
  const box = $("examSheet"); box.innerHTML = "";
  examList.forEach((id,i)=>{
    const b = document.createElement("button");
    b.className = "sheet-btn" + (examAnswers[id] ? " answered" : " unanswered") + (i===examPos ? " current" : "");
    b.textContent = i+1;
    b.title = "第 "+id+" 题"+(examAnswers[id]?"（已作答）":"");
    b.onclick = ()=>{ if(i!==examPos){ recordExamAnswer(); examPos=i; renderExamQuestion(); } };
    box.appendChild(b);
  });
}
function finishExam(){
  if(!examActive) return;
  examActive = false;
  if(examTimer){ clearInterval(examTimer); examTimer = null; }
  const elapsed = Date.now()-examStart;
  const details = examList.map((id,idx)=>{
    const q = byId(id), mine = examAnswers[id] || [];
    return { no: idx+1, id, type:q.type, stem:q.stem, mine, ans:q.answer, ok:isCorrect(q, mine) };
  });
  const right = details.filter(d=>d.ok).length;
  const score = right * EXAM_SCORE;
  state.examHistory.unshift({ date:Date.now(), score, right, elapsed, details });
  state.examHistory = state.examHistory.slice(0, HISTORY_MAX); // 只留最近5次
  save();
  paperFromHistory = false;
  openPaper({ date:Date.now(), score, right, elapsed, details });
  stopExam(); showView("result");
}
function openPaper(rec){
  currentPaper = {
    date:rec.date, score:rec.score, right:rec.right, elapsed:rec.elapsed,
    details:(rec.details||[]).map(d=>({ no:d.no, id:d.id, type:d.type, stem:d.stem,
                                        mine:d.mine||[], ans:d.ans, ok:!!d.ok }))
  };
  paperFilter = "all";
  $("resultTitle").textContent = paperFromHistory ? "📋 考试记录详情" : "📊 模拟考试成绩";
  $("btnResultBack").textContent = paperFromHistory ? "← 返回考试记录" : "← 返回首页";
  $("scoreVal").textContent = currentPaper.score;
  $("scoreTime").textContent = fmtTime(currentPaper.elapsed);
  $("scoreRight").textContent = currentPaper.right;
  const wrongN = currentPaper.details.filter(d=>!d.ok).length;
  $("scoreWrongCount").textContent = wrongN;
  $("paperWrongBadge").textContent = "("+wrongN+")";
  if(paperFromHistory && currentPaper.date){
    const d = new Date(currentPaper.date);
    $("scoreDate").style.display="";
    $("scoreDate").textContent = "考试日期："+d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")+
      " "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
  }else $("scoreDate").style.display="none";
  $("btnExamAgain").classList.toggle("hidden", paperFromHistory);
  renderPaperNav(); renderPaper();
}
function renderPaperNav(){
  const box = $("paperNav"); box.innerHTML = "";
  if(!currentPaper) return;
  currentPaper.details.forEach(d=>{
    const b = document.createElement("button");
    b.className = d.ok ? "r" : "w";
    b.textContent = d.no;
    b.title = "第"+d.no+"题（题库"+d.id+"）"+(d.ok?"正确":"错误");
    b.onclick = ()=>{
      const el = document.getElementById("paper-item-"+d.no);
      if(el) el.scrollIntoView({behavior:"smooth",block:"center"});
    };
    box.appendChild(b);
  });
}
function renderPaper(){
  const box = $("paperList"); box.innerHTML = "";
  if(!currentPaper) return;
  const list = currentPaper.details.filter(d=> paperFilter==="wrong" ? !d.ok : true);
  if(list.length===0){ box.innerHTML='<div class="empty">'+(paperFilter==="wrong"?"🎉 本卷没有错题！":"暂无题目")+'</div>'; return; }
  list.forEach(d=>{
    const q = byId(d.id);
    const row = document.createElement("div"); row.className = "paper-item "+(d.ok?"right":"wrong");
    row.id = "paper-item-"+d.no;
    const inWrong = !!state.wrong[d.id];
    row.innerHTML =
      '<div class="pno">第 '+d.no+' 题<small>题库编号 '+d.id+'</small></div>'+
      '<div class="pbody"><div class="pstem"><span class="ptag '+(d.ok?"r":"w")+'">'+(d.ok?"✔ 正确":"✘ 错误")+'</span>'+
      '<span style="color:var(--muted);font-size:12px;font-weight:400">'+(q?typeName(q.type):"")+'</span><br>'+d.stem+'</div>'+
      '<div class="pmeta">你的答案：<span class="'+(d.ok?"mine-good":"mine-bad")+'">'+(d.mine.join("、")||"未作答")+'</span>'+
      '　正确答案：<span class="correct">'+d.ans+'</span></div></div>'+
      '<div class="pact"><button class="ghost" data-a="add">'+(inWrong?"已收藏":"+ 加入错题集")+'</button></div>';
    const addBtn = row.querySelector('[data-a="add"]');
    if(inWrong) addBtn.disabled = true;
    addBtn.onclick = ()=>{
      state.wrong[d.id] = true; save(); refreshBadges();
      addBtn.textContent = "已收藏"; addBtn.disabled = true; toast("已加入错题集");
    };
    box.appendChild(row);
  });
}
let toastTimer = null;
function toast(msg){
  let el = $("inlineToast");
  if(!el){ el = document.createElement("div"); el.id="inlineToast"; el.className="inline-toast";
    $("resultView").querySelector(".card").insertBefore(el, $("paperList")); }
  el.textContent = msg;
  if(toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>{ el.textContent=""; }, 2200);
}
function renderHistoryTrend(){
  const box = $("historyTrend"); box.innerHTML = "";
  const hist = state.examHistory || [];
  if(hist.length===0) return;
  // 按时间从旧到新排列
  const list = hist.slice().reverse();
  list.forEach(rec=>{
    const d = new Date(rec.date);
    const label = (d.getMonth()+1)+"/"+d.getDate();
    const col = document.createElement("div"); col.className="trend-col";
    const h = Math.max(4, Math.round(rec.score/100*120));
    col.innerHTML = '<div class="trend-bar" style="height:'+h+'px"><span>'+rec.score+'</span></div>'+
                    '<div class="trend-label">'+label+'</div>';
    box.appendChild(col);
  });
}
function renderHistory(){
  renderHistoryTrend();
  const box = $("historyList"); box.innerHTML = "";
  const hist = state.examHistory || [];
  $("historyCount").textContent = "共 "+hist.length+" / "+HISTORY_MAX+" 次";
  if(hist.length===0){ box.innerHTML='<div class="empty">还没有考试记录，完成一次模拟考试后会自动记录。</div>'; return; }
  hist.forEach((rec,i)=>{
    const d = new Date(rec.date);
    const dateStr = d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")+
      " "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
    const wrongN = (rec.details||[]).filter(x=>!x.ok).length;
    const row = document.createElement("div"); row.className="row history-row";
    row.innerHTML = '<span class="num">#'+(hist.length-i)+'</span>'+
      '<span class="txt">'+dateStr+'　得分 <b style="color:var(--brand2)">'+rec.score+'</b> 分　答对 '+rec.right+'/50　用时 '+fmtTime(rec.elapsed)+'　错题 '+wrongN+' 题</span>'+
      '<button class="ghost" data-a="detail">查看详情 →</button>'+
      '<button class="danger" data-a="del">删除</button>';
    row.querySelector('[data-a="detail"]').onclick = ()=>{ paperFromHistory=true; openPaper(rec); showView("result"); };
    row.querySelector('[data-a="del"]').onclick = ()=>{
      state.examHistory.splice(i,1); save(); renderHistory();
    };
    box.appendChild(row);
  });
}

/* ============================================================
   键盘快捷键
   ============================================================ */
function onKey(e){
  // Esc 关闭放大的图片
  if(e.key==="Escape"){
    const zoomed = document.querySelector("img.zoom");
    if(zoomed){ zoomed.classList.remove("zoom"); return; }
  }
  if($("quizView").classList.contains("hidden")) return;
  if(e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.toUpperCase();
  if(examActive){
    if(["A","B","C","D"].includes(k)){
      const q = byId(examList[examPos]);
      const valid = q.type==="tf" ? ["正确","错误"] : q.options.map(o=>o.key);
      const key = q.type==="tf" ? (k==="A"?"正确":k==="B"?"错误":null) : k;
      if(key && valid.includes(key)){
        const el = document.querySelector('#options .opt[data-key="'+key+'"]');
        if(el) pickExam(key,q,el);
      }
    }else if(e.key==="ArrowLeft" && examPos>0){ examPos--; renderExamQuestion(); }
    else if(e.key==="ArrowRight" && examPos<examList.length-1){ examPos++; renderExamQuestion(); }
    else if(e.key==="Enter") examNextOrSubmit();
    return;
  }
  const q = byId(currentList[pos]); if(!q) return;
  if(["A","B","C","D"].includes(k)){
    const valid = q.type==="tf" ? ["正确","错误"] : q.options.map(o=>o.key);
    const key = q.type==="tf" ? (k==="A"?"正确":k==="B"?"错误":null) : k;
    if(key && valid.includes(key)){
      const el = document.querySelector('#options .opt[data-key="'+key+'"]');
      if(el && !answeredNow) choose(key,q,el);
    }
  }else if(e.key==="ArrowLeft" && pos>0){ pos--; renderQuestion(); }
  else if(e.key==="ArrowRight" && pos<currentList.length-1){ pos++; renderQuestion(); }
  else if(e.key==="Enter"){
    if(answeredNow){ if(pos<currentList.length-1){ pos++; renderQuestion(); } else endPractice(); }
    else if(q.type==="multi" && selected.size>0) checkAnswer(q);
  }
}

/* ============================================================
   控件绑定
   ============================================================ */
$("cardExam").onclick = ()=>showView("setup");
$("btnStartExam").onclick = ()=>startExam();
$("btnExamSetupHome").onclick = ()=>goHome();
$("cardSeq").onclick = ()=>startPractice("all");
$("cardWrong").onclick = ()=>startPractice("wrong");
$("cardType").onclick = ()=>openTypeSelect();
$("btnTypeHome").onclick = ()=>goHome();
document.querySelectorAll(".type-card").forEach(c=>{
  c.onclick = ()=>startPractice("type", c.dataset.type);
});
$("homeExamHistory").onclick = e=>{ e.stopPropagation(); renderHistory(); showView("history"); };
$("homeBrowseAll").onclick = e=>{ e.stopPropagation(); openBrowse(); };
$("homeWrongList").onclick = e=>{ e.stopPropagation(); wrongFilter="all"; renderWrongList(); showView("list"); };
document.querySelectorAll(".wrong-filter button").forEach(b=>{
  b.onclick = ()=>{ wrongFilter=b.dataset.wf; renderWrongList(); };
});
$("homeReset").onclick = e=>{
  e.stopPropagation();
  if(!confirm("确定清除所有答题进度、错题和考试记录吗？")) return;
  state = { answered:{}, wrong:{}, mode:"all", idx:0, examHistory:[], streak:{}, settings:state.settings||{}, pos:{}, judged:{}, answers:{}, modeAnswers:{} };
  save(); refreshBadges(); renderHomeStats();
};
$("btnHistoryBack").onclick = ()=>goHome();
$("btnClearHistory").onclick = ()=>{
  if(!confirm("确定清空所有考试记录吗？")) return;
  state.examHistory=[]; save(); renderHistory();
};
$("btnBrowseHome").onclick = ()=>goHome();
$("btnBrowsePrev").onclick = ()=>{ if(browsePos>0){ browsePos--; renderBrowse(); } };
$("btnBrowseNext").onclick = ()=>{ if(browsePos<BANK.length-1){ browsePos++; renderBrowse(); } };
$("btnBrowseSearch").onclick = ()=>doBrowseSearch();
$("browseSearchInput").onkeydown = e=>{ if(e.key==="Enter") doBrowseSearch(); };
$("btnBrowseClearSearch").onclick = ()=>{
  $("browseSearchInput").value=""; $("browseResultBox").classList.add("hidden"); $("btnBrowseClearSearch").classList.add("hidden");
};
$("btnBrowseResultClose").onclick = ()=>$("browseResultBox").classList.add("hidden");
$("btnBrowseJump").onclick = ()=>{
  const n = parseInt($("browseJumpInput").value,10);
  if(isNaN(n)){ alert("请输入有效题号"); return; }
  const idx = BANK.findIndex(q=>q.id===n);
  if(idx<0){ alert("题库中没有第 "+n+" 题"); return; }
  browsePos=idx; renderBrowse();
};
$("btnHome").onclick = ()=>quizBack();
$("btnBack").onclick = ()=>goHome();
$("btnClearWrong").onclick = ()=>{
  if(!confirm("确定清空错题集吗？")) return;
  state.wrong={}; state.streak={}; save(); renderWrongList(); refreshBadges();
};
function examNextOrSubmit(){
  if(examPos<examList.length-1){ examPos++; renderExamQuestion(); }
  else { // 最后一题：交卷
    recordExamAnswer();
    const unIdx = examList.map((id,i)=>examAnswers[id]?null:i+1).filter(x=>x!==null);
    if(unIdx.length>0){
      const preview = unIdx.slice(0,20).join("、")+(unIdx.length>20?" …":"");
      if(!confirm("还有 "+unIdx.length+" 题未作答（第 "+preview+" 题），确定交卷吗？")) return;
    }
    finishExam();
  }
}
$("btnNext").onclick = ()=>{
  if(examActive){ examNextOrSubmit(); return; }
  if(pos<currentList.length-1){ pos++; renderQuestion(); } else endPractice();
};
$("btnPrev").onclick = ()=>{
  if(examActive && examPos>0){ examPos--; renderExamQuestion(); }
  else if(!examActive && pos>0){ pos--; renderQuestion(); }
};
// 跳过本题：仅顺序练习，直接跳到下一题，不写任何作答/错题记录
$("btnSkip").onclick = ()=>{
  if(state.mode!=="all") return;
  if(pos<currentList.length-1){ pos++; renderQuestion(); } else endPractice();
};
$("btnRetry").onclick = ()=>retryQuestion();
$("btnSubmitMulti").onclick = ()=>{
  if(examActive){ examNextOrSubmit(); return; }
  const q = byId(currentList[pos]);
  if(q && q.type==="multi" && !answeredNow) checkAnswer(q);
};
$("btnStar").onclick = ()=>{
  if(examActive) return;
  const q = byId(currentList[pos]); if(!q) return;
  if(state.wrong[q.id]){ alert("该题已在错题集中"); return; }
  state.wrong[q.id]=true; save(); updateStar(q); refreshBadges();
};
$("btnRemoveWrong").onclick = ()=>{
  if(examActive) return;
  const q = byId(currentList[pos]); if(!q) return;
  delete state.wrong[q.id]; delete state.streak[q.id]; save(); updateStar(q); refreshBadges();
};
$("btnJump").onclick = ()=>{
  const n = parseInt($("jumpInput").value,10); if(isNaN(n)) return;
  const idx = currentList.findIndex(id=>id===n);
  if(idx<0){ alert("当前练习模式中没有第 "+n+" 题"); return; }
  pos=idx; renderQuestion();
};
$("btnSubmitExam").onclick = ()=>{
  recordExamAnswer();
  const unIdx = examList.map((id,i)=>examAnswers[id]?null:i+1).filter(x=>x!==null);
  if(unIdx.length>0){
    const preview = unIdx.slice(0,20).join("、")+(unIdx.length>20?" …":"");
    if(!confirm("还有 "+unIdx.length+" 题未作答（第 "+preview+" 题），确定交卷吗？")) return;
  }
  finishExam();
};
$("btnQuitExam").onclick = ()=>{
  if(confirm("退出考试？本次作答不会保存。")){ stopExam(); goHome(); }
};
$("btnShowAll").onclick = ()=>{ paperFilter="all"; renderPaper(); };
$("btnShowWrong").onclick = ()=>{ paperFilter="wrong"; renderPaper(); };
$("btnAddAllWrong").onclick = ()=>{
  if(!currentPaper) return;
  const wrongs = currentPaper.details.filter(d=>!d.ok);
  if(wrongs.length===0){ toast("本卷没有错题"); return; }
  wrongs.forEach(d=>{ state.wrong[d.id]=true; });
  save(); refreshBadges(); renderPaper(); toast("已将本卷 "+wrongs.length+" 道错题加入错题集");
};
$("btnExamAgain").onclick = ()=>showView("setup");
$("btnResultBack").onclick = ()=>{
  if(paperFromHistory){ renderHistory(); showView("history"); } else goHome();
};
document.addEventListener("keydown", onKey);

/* ===== 初始化 ===== */
$("totalCount").textContent = BANK.length;
$("footTotal").textContent = BANK.length;
currentList = BANK.map(q=>q.id);
if(state.mode==="wrong" && wrongIds().length>0) currentList=shuffle(wrongIds());
else if(state.idx>0 && state.idx<BANK.length) pos=state.idx;
refreshBadges(); renderHomeStats(); showView("home");
})();
