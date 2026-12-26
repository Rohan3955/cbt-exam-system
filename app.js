const app = document.getElementById('app');
const who = document.getElementById('who');
let token = localStorage.getItem('cbt_token') || '';
let role = localStorage.getItem('cbt_role') || '';
let adminData = null, adminTab = 'students';
let exam = null, timerInt = null, autoRefreshInt = null;
let stuFilter = {q:'', stream:'All', status:'All'};
let qaStream='All';
let resSort = {key:'score', dir:-1};
let autoRefresh = true;
let settings = {school_name:'Demo School & Junior College',
  exam_name:'Information Technology Preliminary Examination - 1', exam_date:'2026-01-01'};
let adminHash = '';
function examDateLabel(){
  const d = new Date((settings.exam_date||'2026-01-01')+'T00:00:00');
  return isNaN(d) ? settings.exam_date
    : d.toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
}
function brandHtml(){
  return `<img class="crest" src="/static/logo.svg" alt="School logo"><div><div class="brand-main">${esc(settings.school_name)}</div>
    <div class="brand-sub">${esc(settings.exam_name)} &nbsp;<span class="gold">|</span>&nbsp; ${esc(examDateLabel())}</div></div>`;
}
function applyBrand(){ const b=document.getElementById('brand'); if(b) b.innerHTML=brandHtml(); }
async function loadSettings(){
  try{ const d=await api('/api/settings'); if(d.settings) settings={...settings,...d.settings}; }catch(e){}
  applyBrand();
}
function fmtDur(min){
  min=parseInt(min)||0;
  if(min>=60){ const h=Math.floor(min/60), m=min%60;
    return h+' hour'+(h>1?'s':'')+(m?' '+m+' minutes':''); }
  return min+' minutes';
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TYPE_LABEL = {mcq:'MCQ (one correct)', truefalse:'True / False', multi:'Choose correct options',
  fill:'Fill in the blank', match:'Match the following', brief:'Answer briefly', program:'Program'};
function isAnsweredVal(a){
  if(a===undefined||a===null) return false;
  if(Array.isArray(a)) return a.some(x=>x!==null&&x!==undefined&&x!==-1);
  if(typeof a==='string') return a.trim().length>0;
  return true;
}
const initials = n => String(n||'?').trim().split(/\s+/).slice(0,2).map(w=>w[0].toUpperCase()).join('');

async function api(path, method='GET', body=null) {
  const r = await fetch(path, {method, headers:{'Content-Type':'application/json','X-Token':token},
    body: body ? JSON.stringify(body) : null});
  const d = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong');
  return d;
}
function setWho(html){ who.innerHTML = html; }
function toast(text, type){
  let box = document.getElementById('toasts');
  if(!box){ box=document.createElement('div'); box.id='toasts'; document.body.appendChild(box); }
  if(!type) type = /⚠️|🚨|error|wrong|failed/i.test(text) ? 'error'
    : /⏰|⏸|warning|remaining/i.test(text) ? 'warn' : 'success';
  const icon = {success:'✔', error:'!', warn:'⏱', info:'ℹ'}[type] || '✔';
  const t = document.createElement('div');
  t.className = 'toast-item toast-'+type;
  t.innerHTML = '<span class="toast-icon">'+icon+'</span><span></span>';
  t.lastChild.textContent = text;
  box.appendChild(t);
  requestAnimationFrame(()=>t.classList.add('show'));
  setTimeout(()=>{ t.classList.add('hide'); setTimeout(()=>t.remove(), 380); }, 3400);
  while(box.children.length>4) box.firstChild.remove();
}
/* ---- interactive polish helpers ---- */
let lastAdminTabShown = '';
function animateView(){
  app.classList.remove('view-enter'); void app.offsetWidth; app.classList.add('view-enter');
  animateCounters(); animateCharts();
}
function animateCounters(){
  document.querySelectorAll('.stat .num[data-count]').forEach(el=>{
    const target=parseFloat(el.dataset.count), dec=el.dataset.dec?1:0, suf=el.dataset.suffix||'';
    if(isNaN(target)) return;
    const t0=performance.now(), dur=750;
    (function step(t){ const p=Math.min(1,(t-t0)/dur), e=1-Math.pow(1-p,3);
      el.textContent=(target*e).toFixed(dec)+suf;
      if(p<1) requestAnimationFrame(step); })(t0);
  });
}
function animateCharts(){
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    document.querySelectorAll('.bar[data-h]').forEach(b=>b.style.height=b.dataset.h+'px');
    document.querySelectorAll('.qa-fill[data-w],.progress>div[data-w]').forEach(b=>b.style.width=b.dataset.w+'%');
    document.querySelectorAll('.donut-arc').forEach(c=>c.style.strokeDasharray=c.dataset.dash);
  }));
}
function skeletonHtml(title){
  return `<div class="card skeleton-card" aria-busy="true">
    <div class="sk-line sk-title"></div><p class="small-note" style="margin:4px 0 14px">${esc(title||'Loading...')}</p>
    <div class="sk-grid"><div class="sk-box"></div><div class="sk-box"></div><div class="sk-box"></div><div class="sk-box"></div></div>
    <div class="sk-line"></div><div class="sk-line short"></div><div class="sk-line"></div></div>`;
}
function emptyState(icon,title,msg){
  return `<div class="empty-state"><div class="empty-icon">${icon}</div>
    <div class="empty-title">${esc(title)}</div><p class="small-note">${esc(msg||'')}</p></div>`;
}
function settleCharts(){
  document.querySelectorAll('.bar[data-h]').forEach(b=>{b.style.transition='none';b.style.height=b.dataset.h+'px';});
  document.querySelectorAll('.qa-fill[data-w],.progress>div[data-w]').forEach(b=>{b.style.transition='none';b.style.width=b.dataset.w+'%';});
  document.querySelectorAll('.donut-arc').forEach(c=>{c.style.transition='none';c.style.strokeDasharray=c.dataset.dash;});
  document.querySelectorAll('.stat .num[data-count]').forEach(el=>{
    el.textContent=parseFloat(el.dataset.count).toFixed(el.dataset.dec?1:0)+(el.dataset.suffix||'');});
}
function btnLoading(btn,on,label){
  if(!btn) return;
  if(on){ btn.dataset.orig=btn.innerHTML; btn.disabled=true;
    btn.innerHTML='<span class="spinner"></span> '+(label||'Please wait...'); }
  else { btn.disabled=false; if(btn.dataset.orig) btn.innerHTML=btn.dataset.orig; }
}
function logout(){ token=''; role=''; localStorage.removeItem('cbt_token'); localStorage.removeItem('cbt_role');
  clearInterval(timerInt); clearInterval(autoRefreshInt); exam=null; renderLogin('student'); }

/* ---------------- LOGIN ---------------- */
function renderLogin(r='student', err='') {
  setWho('');
  app.innerHTML = `<div class="login-wrap"><div class="card ${err?'shake':''}" id="loginCard">
    <div class="login-hero">
      <img class="crest" src="/static/logo.svg" alt="School logo">
      <h1>${esc(settings.school_name)}</h1>
      <p class="exam-title">${esc(settings.exam_name)}</p>
      <p class="small-note" style="margin:2px 0">${esc(examDateLabel())} &nbsp;|&nbsp; Standard XII &nbsp;|&nbsp; Science &amp; Commerce</p>
    </div>
    <div class="role-switch">
      <button class="${r==='student'?'active':''}" onclick="renderLogin('student')">Student Login</button>
      <button class="${r==='admin'?'active':''}" onclick="renderLogin('admin')">Admin Login</button>
    </div>
    ${err?`<div class="msg err">${esc(err)}</div>`:''}
    <label>${r==='admin'?'Admin ID':'Student ID'}</label>
    <input id="u" placeholder="${r==='admin'?'Admin ID':'Student ID'}" autocomplete="off" autocapitalize="characters">
    <label>Password</label>
    <div class="pw-wrap"><input id="p" type="password" placeholder="Password">
      <button type="button" title="Show / hide password" onclick="togglePw()">👁</button></div>
    <button class="green" style="width:100%;font-size:20px;padding:15px" onclick="doLogin('${r}')">Login</button>
    <p class="small-note" style="text-align:center">Please use the ID and password given by your teacher.</p>
  </div><p class="footer-note">${esc(settings.school_name)} &nbsp;|&nbsp; Computer Based Test (CBT)</p></div>`;
  animateView(); document.getElementById('u').focus();
  ['u','p'].forEach(id=>document.getElementById(id).addEventListener('keydown',
    e=>{ if(e.key==='Enter') doLogin(r); }));
}
function togglePw(){ const p=document.getElementById('p'); p.type = p.type==='password'?'text':'password'; p.focus(); }
async function doLogin(r){
  const btn=document.querySelector('#loginCard button.green'); btnLoading(btn,true,'Logging in...');
  try{
    const d = await api('/api/login','POST',{role:r, username:document.getElementById('u').value,
      password:document.getElementById('p').value});
    token=d.token; role=d.role;
    localStorage.setItem('cbt_token',token); localStorage.setItem('cbt_role',role);
    toast(r==='admin' ? '👋 Welcome, Admin!' : '👋 Login successful. All the best!');
    role==='admin' ? loadAdmin() : loadStudent();
  }catch(e){ btnLoading(btn,false); renderLogin(r, e.message); }
}

/* ---------------- ADMIN ---------------- */
async function loadAdmin(silent=false){
  setWho(`Admin &nbsp;<button class="small secondary" onclick="logout()">Logout</button>`);
  if(!silent && !adminData) app.innerHTML = skeletonHtml('Loading admin dashboard...');
  try{
    const data = await api('/api/admin/overview');
    const hash = JSON.stringify(data);
    if(silent){
      // Refresh flicker fix: if data is unchanged, or the teacher is typing/checking,
      // do not re-render. Scroll and input state are preserved.
      const busy = document.querySelector('.modal-back')
        || document.getElementById('checkArea')?.innerHTML.trim()
        || document.getElementById('paperEditor')?.innerHTML.trim()
        || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'');
      if(hash===adminHash || busy){ adminData=data; adminHash=hash; return; }
    }
    adminData=data; adminHash=hash;
    if(data.settings){ settings={...settings,...data.settings}; applyBrand(); }
    const y = window.scrollY;
    renderAdmin();
    if(silent) window.scrollTo(0,y);
    startAutoRefresh();
  }catch(e){ if(!silent) logout(); }
}
function startAutoRefresh(){
  clearInterval(autoRefreshInt);
  autoRefreshInt = setInterval(()=>{
    if(role==='admin' && autoRefresh && ['results','students','analysis'].includes(adminTab) && !document.hidden) loadAdmin(true);
  }, 10000);
}
async function saveSettings(){
  try{
    const d=await api('/api/admin/settings','POST',{
      school_name:document.getElementById('set_school').value,
      exam_name:document.getElementById('set_exam').value,
      exam_date:document.getElementById('set_date').value});
    settings={...settings,...d.settings}; applyBrand(); toast('Settings saved'); loadAdmin();
  }catch(e){ toast(e.message); }
}
function adminStats(){
  const d = adminData;
  const sci = d.students.filter(s=>s.stream==='Science').length;
  const com = d.students.length - sci;
  const sub = d.attempts.filter(a=>a.status==='submitted');
  const live = d.attempts.filter(a=>a.status==='in_progress').length;
  const pcts = sub.filter(a=>a.total>0).map(a=>a.score/a.total*100);
  const avg = pcts.length ? (pcts.reduce((x,y)=>x+y,0)/pcts.length).toFixed(1)+'%' : '—';
  const pub = d.papers.filter(p=>p.published).length;
  // score distribution bars (0-20,20-40,...80-100)
  const buckets=[0,0,0,0,0];
  pcts.forEach(p=>buckets[Math.min(4,Math.floor(p/20))]++);
  const maxB = Math.max(1,...buckets);
  const bars = buckets.map((n,i)=>`<div class="bar-col">
      <div class="bar-val">${n||''}</div>
      <div class="bar" data-h="${Math.max(3,n/maxB*105)}" style="height:3px"></div>
      <div class="bar-lbl">${i*20}–${i*20+20}%</div></div>`).join('');
  // stream donut
  const tot = Math.max(1, d.students.length), C = 2*Math.PI*52;
  const sciLen = sci/tot*C;
  const donut = `<svg width="140" height="140" viewBox="0 0 140 140">
      <circle cx="70" cy="70" r="52" fill="none" stroke="#e8760f" stroke-width="20"/>
      <circle class="donut-arc" cx="70" cy="70" r="52" fill="none" stroke="#5a1e52" stroke-width="20"
        stroke-dasharray="0 ${C}" data-dash="${sciLen} ${C-sciLen}" transform="rotate(-90 70 70)"/>
      <text x="70" y="66" text-anchor="middle" font-size="26" font-weight="800" fill="#16233a">${d.students.length}</text>
      <text x="70" y="88" text-anchor="middle" font-size="13" fill="#4a5a70" font-weight="600">students</text></svg>`;
  // average by stream
  const avgOf = st => { const v=sub.filter(a=>a.stream===st&&a.total>0).map(a=>a.score/a.total*100);
    return v.length ? v.reduce((x,y)=>x+y,0)/v.length : null; };
  const aSci=avgOf('Science'), aCom=avgOf('Commerce');
  const streamBar=(lbl,v,color)=>`<div style="margin:10px 0"><b>${lbl}</b>
    <span style="float:right;font-weight:800">${v===null?'—':v.toFixed(1)+'%'}</span>
    <div class="progress" style="margin:5px 0"><div data-w="${v||0}" style="width:0;background:${color}"></div></div></div>`;
  return `<div class="stats">
      <div class="stat blue"><div class="num" data-count="${d.students.length}">0</div><div class="lbl">👨‍🎓 Total Students</div></div>
      <div class="stat green"><div class="num" data-count="${pub}" data-suffix=" / ${d.papers.length}">0</div><div class="lbl">📝 Papers Published</div></div>
      <div class="stat red"><div class="num" data-count="${live}">0</div><div class="lbl">🔴 Live in Exam</div></div>
      <div class="stat purple"><div class="num" data-count="${sub.length}">0</div><div class="lbl">✅ Submitted</div></div>
      <div class="stat orange"><div class="num" ${avg==='—'?'':`data-count="${parseFloat(avg)}" data-dec="1" data-suffix="%"`}>${avg}</div><div class="lbl">📈 Average Score</div></div>
    </div>
    <div class="grid2">
      <div class="card" style="margin:0"><h3>🔬 Science vs 📊 Commerce</h3>
        <div class="chart-row">${donut}<div>
          <p><span class="legend-dot" style="background:#5a1e52"></span>Science — <b>${sci}</b></p>
          <p><span class="legend-dot" style="background:#e8760f"></span>Commerce — <b>${com}</b></p>
        </div></div>
        ${streamBar('🔬 Science average',aSci,'linear-gradient(90deg,#8a4a80,#5a1e52)')}
        ${streamBar('📊 Commerce average',aCom,'linear-gradient(90deg,#f5a65e,#e8760f)')}
      </div>
      <div class="card" style="margin:0"><h3>📊 Score Distribution</h3>
        ${sub.length?`<div class="bars">${bars}</div>
          <p class="small-note" style="text-align:center">Number of students in each score range</p>`
          :emptyState('📊','No results yet','The score chart will appear here once students submit their exam.')}
      </div>
    </div>`;
}
function renderAdmin(){
  const d = adminData;
  let body='';
  if(adminTab==='students') body = adminStudents();
  if(adminTab==='papers') body = adminPapers();
  if(adminTab==='results') body = adminResults();
  if(adminTab==='analysis') body = adminQuestionAnalysis();
  const live = d.attempts.filter(a=>a.status==='in_progress').length;
  const submitted = d.attempts.filter(a=>a.status==='submitted').length;
  const navBtn=(tab,icon,label,count)=>`<button class="admin-nav-btn ${adminTab===tab?'active':''}"
      onclick="adminTab='${tab}';renderAdmin()"><span>${icon} ${label}</span>${count!==''?`<span class="nav-count">${count}</span>`:''}</button>`;
  app.innerHTML = `
  <div class="admin-shell">
    <aside class="admin-side no-print">
      <div class="admin-side-head">
        <img class="crest" src="/static/logo.svg" alt="School logo">
        <div><div class="admin-side-title">Admin Panel</div>
        <div class="admin-side-sub">${esc(settings.school_name)}</div></div>
      </div>
      <nav class="admin-nav">
        ${navBtn('students','👨‍🎓','Students &amp; ID/Password',d.students.length)}
        ${navBtn('papers','📝','Question Papers',d.papers.length)}
        ${navBtn('results','🏆','Live Attempts &amp; Results',live?live+' LIVE':submitted)}
        ${navBtn('analysis','📊','Question-wise Analysis','')}
      </nav>
      <div class="admin-side-foot">
        <div class="admin-live-line"><span class="live-dot ${live?'on':''}"></span>
          ${live?live+' student(s) in exam now':'No live attempt right now'}</div>
        <button class="small admin-side-btn" onclick="loadAdmin()">↻ Refresh Data</button>
        <button class="small admin-side-btn danger" onclick="deleteSample()">🗑 Delete Sample Data</button>
      </div>
    </aside>
    <section class="admin-main">
    <div class="card admin-hero"><h1>Admin Dashboard</h1>
      <p class="exam-title" style="text-align:left">${esc(settings.school_name)}<br>
      ${esc(settings.exam_name)} &nbsp;|&nbsp; ${esc(examDateLabel())}</p>
      <details class="no-print"><summary style="cursor:pointer;font-weight:700">Exam Settings (school / exam name / date)</summary>
        <div class="grid2" style="margin-top:10px">
          <div><label>School / College Name</label><input id="set_school" value="${esc(settings.school_name)}"></div>
          <div><label>Exam Date</label><input id="set_date" type="date" value="${esc(settings.exam_date)}"></div>
        </div>
        <label>Exam Name</label><input id="set_exam" value="${esc(settings.exam_name)}">
        <button class="small green" onclick="saveSettings()">Save Settings</button>
      </details>
      ${adminStats()}
    </div>${body}
    </section>
  </div>`;
  if(adminTab!==lastAdminTabShown){ lastAdminTabShown=adminTab; animateView(); }
  else settleCharts(); // silent auto-refresh: final values, no flicker
}
async function deleteSample(){
  if(!confirm('Delete the demo students and sample paper?')) return;
  await api('/api/admin/delete-sample','POST',{}); toast('🗑 Sample data deleted'); loadAdmin();
}


/* ----- Attempt status helpers ----- */
function studentAttemptStatus(sid){
  const atts = adminData.attempts.filter(a=>a.student_id===sid);
  if(atts.some(a=>a.status==='submitted')) return 'submitted';
  if(atts.some(a=>a.status==='in_progress')) return 'in_progress';
  return 'not_attempted';
}
const STATUS_META = {
  submitted:{label:'✅ Attempted (Submitted)', cls:'ok', color:'#178a4c'},
  in_progress:{label:'🟠 In Progress (exam in progress)', cls:'live', color:'#e67e22'},
  not_attempted:{label:'⚪ Not Attempted (not started)', cls:'grey', color:'#8a99ad'}};
function studentRowHtml(s){
  const st = studentAttemptStatus(s.id), m = STATUS_META[st];
  return `<tr>
    <td>${s.roll_no??'—'}</td>
    <td><b>${esc(s.name)}</b>${s.sample?' <span class="badge warn">SAMPLE</span>':''}</td>
    <td><span class="badge ${s.stream==='Science'?'sci':'com'}">${s.stream==='Science'?'🔬':'📊'} ${esc(s.stream)}</span></td>
    <td><span class="badge ${m.cls}">${m.label}</span></td>
    <td class="mono">${esc(s.login_id)}</td><td class="mono">${esc(s.password)}</td>
    <td class="no-print" style="white-space:nowrap">
      <button class="small secondary" onclick="copyText('${esc(s.login_id)} / ${esc(s.password)}')">📋 Copy</button>
      <button class="small orange" onclick="resetPw('${s.id}')">New Password</button>
      <button class="small red" onclick="delStudent('${s.id}')">Delete</button>
    </td></tr>`;
}
function partitionedStudentsHtml(list){
  const groups = ['submitted','in_progress','not_attempted']
    .filter(g=>stuFilter.status==='All' || stuFilter.status===g)
    .map(g=>{
      const rows = list.filter(s=>studentAttemptStatus(s.id)===g);
      const sci = rows.filter(s=>s.stream==='Science').length, com = rows.length-sci;
      const m = STATUS_META[g];
      return `<div class="partition" style="border-left:6px solid ${m.color}">
        <div class="partition-head"><b>${m.label}</b>
          <span class="badge ${m.cls}">${rows.length} students</span>
          <span class="small-note">🔬 Science: ${sci} &nbsp;|&nbsp; 📊 Commerce: ${com}</span></div>
        ${studentTableHtml(rows.map(studentRowHtml).join(''))}
      </div>`;
    }).join('');
  return groups;
}
function answerAttempted(v){
  if(v===undefined||v===null) return false;
  if(Array.isArray(v)) return v.length>0;
  if(typeof v==='object') return Object.values(v).some(x=>String(x??'').trim()!=='');
  return String(v).trim()!=='';
}
/* ----- Admin: Question-wise attempt analysis ----- */
function adminQuestionAnalysis(){
  const papers = adminData.papers.filter(p=>p.published && (qaStream==='All' || p.stream===qaStream || p.stream==='Both'));
  const cards = papers.map(p=>{
    const assigned = adminData.students.filter(s=>!s.sample && (p.stream==='Both' || s.stream===p.stream));
    const atts = adminData.attempts.filter(a=>a.paper_id===p.id);
    const total = assigned.length;
    const rows = (p.questions||[]).map((q,i)=>{
      const attempted = atts.filter(a=>answerAttempted((a.answers||{})[String(i)])).length;
      const notAtt = Math.max(0, total-attempted);
      const pct = total? Math.round(attempted/total*100):0;
      const qtext = String(q.text||'').replace(/\s+/g,' ').slice(0,90);
      return `<tr><td><b>Q.${i+1}</b></td>
        <td>${esc(q.section||'')}<br><span class="small-note">${esc(qtext)}${qtext.length>=90?'…':''}</span></td>
        <td style="text-align:center"><b style="color:#178a4c;font-size:19px">${attempted}</b></td>
        <td style="text-align:center"><b style="color:#c0392b;font-size:19px">${notAtt}</b></td>
        <td style="min-width:170px"><div class="qa-bar"><div class="qa-fill" data-w="${pct}" style="width:0"></div></div>
          <span class="small-note">${pct}% attempted</span></td></tr>`;
    }).join('');
    const submitted = atts.filter(a=>a.status==='submitted').length;
    const live = atts.filter(a=>a.status==='in_progress').length;
    return `<div class="card"><h2>${p.stream==='Science'?'🔬':p.stream==='Commerce'?'📊':'🔬📊'} ${esc(p.title)}</h2>
      <p class="small-note">Total students: <b>${total}</b> &nbsp;|&nbsp; ✅ Submitted: <b>${submitted}</b>
      &nbsp;|&nbsp; 🟠 In progress: <b>${live}</b> &nbsp;|&nbsp; ⚪ Not started: <b>${Math.max(0,total-atts.length)}</b>
      &nbsp;|&nbsp; Attempted / not-attempted student count for every question. Auto-refreshes every 10 seconds.</p>
      <div class="tablewrap"><table>
      <tr><th>Question</th><th>Section / Question</th><th>✅ Attempted</th><th>⚪ Not Attempted</th><th>Attempted %</th></tr>
      ${rows || '<tr><td colspan="5">This paper has no questions.</td></tr>'}</table></div></div>`;
  }).join('');
  return `<div class="card"><h2>📊 Question-wise Attempted / Not Attempted</h2>
    <p class="small-note">How many students attempted each question and how many did not — Science and Commerce papers are shown separately. This updates automatically during the exam.</p>
    <div class="toolbar no-print">
      ${['All','Science','Commerce'].map(x=>`<button class="small ${qaStream===x?'green':'secondary'}" onclick="qaStream='${x}';renderAdmin()">${x==='All'?'Both Streams':x}</button>`).join('')}
      <button class="small" onclick="loadAdmin()">↻ Refresh</button>
    </div></div>${cards || '<div class="card">'+emptyState('📊','No published paper','Publish a paper to see question-wise attempt analysis.')+'</div>'}`;
}

/* ----- Admin: Students ----- */
function filteredStudents(){
  return adminData.students.slice().sort((a,b)=>
    (a.stream===b.stream ? ((a.roll_no??999)-(b.roll_no??999)) : (a.stream==='Science'?-1:1))
  ).filter(s =>
    (stuFilter.stream==='All' || s.stream===stuFilter.stream) &&
    (s.name+' '+s.login_id+' '+s.subject_class+' '+(s.roll_no??'')).toLowerCase().includes(stuFilter.q.toLowerCase()));
}
function adminStudents(){
  const list = filteredStudents();
  return `<div class="grid2 no-print">
    <div class="card"><h2>➕ Add a Student</h2>
      <label>Student Name</label><input id="ns_name" placeholder="Full name">
      <label>Stream</label><select id="ns_stream"><option>Science</option><option>Commerce</option></select>
      <label>Class / Subject</label><input id="ns_class" placeholder="12th Science - IT">
      <label>Roll No (optional)</label><input id="ns_roll" type="number" placeholder="Roll number">
      <button class="green" onclick="addStudent()">Add Student (ID/Password auto-generated)</button>
    </div>
    <div class="card"><h2>📋 Add Many Students (Bulk)</h2>
      <p class="small-note">One student per line: <b>Name | Science or Commerce | Class</b><br>
      Example:<br>Rahul Verma | Science | 12th Science - IT<br>Priya Shah | Commerce | 12th Commerce - IT</p>
      <textarea id="bulk" rows="5" placeholder="Name | Science | 12th Science - IT"
        oninput="document.getElementById('bulkCount').textContent =
          this.value.split('\\n').filter(l=>l.trim()).length + ' students will be added'"></textarea>
      <button class="green" onclick="addBulk()">Add All Students</button>
      <span class="small-note" id="bulkCount"></span>
    </div></div>
    <div class="card"><h2>👨‍🎓 Student ID / Password List (${list.length})</h2>
      <div class="toolbar no-print">
        <input placeholder="🔍 Search by name or ID..." value="${esc(stuFilter.q)}"
          oninput="stuFilter.q=this.value;refreshStudentTable()">
        <select onchange="stuFilter.stream=this.value;refreshStudentTable()">
          ${['All','Science','Commerce'].map(s=>`<option ${stuFilter.stream===s?'selected':''}>${s}</option>`).join('')}
        </select>
        <button class="small" onclick="window.print()">🖨 Print List</button>
        <button class="small purple" onclick="printSlips()">✂️ ID/Password Slips Print</button>
        <button class="small secondary" onclick="copyAllCreds()">📋 Copy All</button>
      </div>
      <div class="toolbar no-print" id="statusChips">${statusChipsHtml()}</div>
      <div id="studentTable">${partitionedStudentsHtml(list)}</div>
    </div><div id="slipArea"></div>`;
}
function statusChipsHtml(){
  const all=filteredStudents();
  const cnt=g=>all.filter(s=>studentAttemptStatus(s.id)===g).length;
  const chip=(v,label,n)=>`<button class="small ${stuFilter.status===v?'green':'secondary'}" onclick="stuFilter.status='${v}';refreshStudentTable()">${label} (${n})</button>`;
  return chip('All','All Students',all.length)+chip('submitted','✅ Attempted',cnt('submitted'))
    +chip('in_progress','🟠 In Progress',cnt('in_progress'))+chip('not_attempted','⚪ Not Attempted',cnt('not_attempted'));
}
function studentTableHtml(rows){
  return `<div class="tablewrap"><table>
    <tr><th>Roll No</th><th>Name</th><th>Stream</th><th>Attempt Status</th><th>Student ID</th><th>Password</th><th class="no-print">Action</th></tr>
    ${rows || '<tr><td colspan="7">'+emptyState('👨‍🎓','No students here','No student matches this section or search.')+'</td></tr>'}</table></div>`;
}
function refreshStudentTable(){
  const el=document.getElementById('studentTable');
  if(el) el.innerHTML=partitionedStudentsHtml(filteredStudents());
  const chips=document.getElementById('statusChips');
  if(chips) chips.innerHTML=statusChipsHtml();
}
function printSlips(){
  const list = filteredStudents();
  if(!list.length){ toast('⚠️ Please add students first'); return; }
  document.getElementById('slipArea').innerHTML = `<div class="card">
    <h2 class="no-print">✂️ ID / Password Slips
      <button class="small" onclick="window.print()">🖨 Print</button>
      <button class="small secondary" onclick="document.getElementById('slipArea').innerHTML=''">Close</button></h2>
    <p class="small-note no-print">Print, cut along the lines and give each student their slip.</p>
    <div class="slips">${list.map(s=>`<div class="slip">
      <div class="slip-head"><img class="slip-logo" src="/static/logo.svg" alt="School logo">
      <div><h3>${esc(settings.school_name)}</h3><div><b>${esc(settings.exam_name)}</b></div><div>${esc(examDateLabel())}</div></div></div>
      <div>Name: <b>${esc(s.name)}</b>${s.roll_no?` &nbsp;|&nbsp; Roll No: <b>${s.roll_no}</b>`:''}</div>
      <div>Stream: <b>${esc(s.stream)}</b> &nbsp;|&nbsp; ${esc(s.subject_class)}</div>
      <div style="font-size:20px;margin-top:6px">Student ID: <span class="mono">${esc(s.login_id)}</span></div>
      <div style="font-size:20px">Password: <span class="mono">${esc(s.password)}</span></div>
    </div>`).join('')}</div></div>`;
  document.getElementById('slipArea').scrollIntoView({behavior:'smooth'});
}
function copyAllCreds(){
  const text = filteredStudents().map(s=>`${s.roll_no?'Roll '+s.roll_no+' — ':''}${s.name} (${s.stream}) — ID: ${s.login_id}  Password: ${s.password}`).join('\n');
  copyText(text, '📋 Full ID/Password list copied');
}
function copyText(t, msg){
  if(navigator.clipboard) navigator.clipboard.writeText(t);
  toast(msg || ('📋 Copied: '+t));
}
async function addStudent(){
  try{ const d=await api('/api/admin/add-student','POST',{name:ns_name.value,stream:ns_stream.value,subject_class:ns_class.value,roll_no:ns_roll.value?parseInt(ns_roll.value):null});
    toast(`✅ Student added! ID: ${d.student.login_id}  Password: ${d.student.password}`); loadAdmin();
  }catch(e){ toast('⚠️ '+e.message); }
}
async function addBulk(){
  try{ const d=await api('/api/admin/add-students-bulk','POST',{text:document.getElementById('bulk').value});
    toast(`✅ ${d.added.length} students added!`); loadAdmin();
  }catch(e){ toast('⚠️ '+e.message); }
}
async function delStudent(id){ if(confirm('Delete this student and their results?')){
  await api('/api/admin/delete-student','POST',{student_id:id}); toast('🗑 Student deleted'); loadAdmin(); } }
async function resetPw(id){ const d=await api('/api/admin/reset-password','POST',{student_id:id});
  toast(`🔑 New password: ${d.student.password}`); loadAdmin(); }

/* ----- Admin: Papers ----- */
let editingPaper = null, showPreview = false;
function blankPaper(){ return {id:'',title:'',stream:'Both',subject:'Information Technology (IT)',
  duration_min:60,published:false,
  instructions:'All questions are compulsory. Choose the correct option. No negative marking.',
  questions:[{section:'Section A - MCQ',text:'',options:['','','',''],correct:0,marks:1}]}; }
function adminPapers(){
  const rows = adminData.papers.map(p=>`<tr>
    <td><b>${esc(p.title)}</b>${p.sample?' <span class="badge warn">SAMPLE</span>':''}<br>
        <span class="small-note">${esc(p.subject)}</span></td>
    <td>${p.stream==='Both'?'🔬📊 Both':(p.stream==='Science'?'🔬 Science':'📊 Commerce')}</td>
    <td>${p.question_count} Q</td><td>${p.total_marks} marks</td>
    <td>${p.duration_min} min</td>
    <td>${p.published?'<span class="badge ok">● PUBLISHED</span>':'<span class="badge grey">DRAFT</span>'}</td>
    <td style="white-space:nowrap">
      <button class="small" onclick="editPaper('${p.id}')">✏️ Edit</button>
      <button class="small ${p.published?'orange':'green'}" onclick="togglePub('${p.id}')">${p.published?'Unpublish':'▶ Publish'}</button>
      <button class="small red" onclick="delPaper('${p.id}')">Delete</button>
    </td></tr>`).join('');
  return `<div class="card"><h2>📝 Question Papers (12th HSC Pattern)</h2>
    <p class="small-note">Pattern: Sections, marks per question, total marks and duration —
    set the paper as per the Maharashtra HSC pattern. Students can see the paper only after it is <b>Published</b>.</p>
    <button class="green" onclick="editPaper('')">➕ Create New Paper</button>
    <div class="tablewrap"><table style="margin-top:14px">
    <tr><th>Title</th><th>Stream</th><th>Questions</th><th>Total</th><th>Time</th><th>Status</th><th>Action</th></tr>
    ${rows || '<tr><td colspan="7">'+emptyState('📝','No papers yet','Create your first question paper to get started.')+'</td></tr>'}</table></div></div>
    <div id="paperEditor"></div>`;
}
async function togglePub(id){ await api('/api/admin/toggle-publish','POST',{paper_id:id});
  toast('📝 Paper status updated'); loadAdmin(); }
async function delPaper(id){ if(confirm('Delete this paper and its results?')){
  await api('/api/admin/delete-paper','POST',{paper_id:id}); toast('🗑 Paper deleted'); loadAdmin(); } }
function editPaper(id){
  editingPaper = id ? JSON.parse(JSON.stringify(adminData.papers.find(p=>p.id===id))) : blankPaper();
  showPreview = false;
  renderPaperEditor();
  document.getElementById('paperEditor').scrollIntoView({behavior:'smooth'});
}
function paperTotals(){
  const qs = editingPaper.questions, groups={}; let marks=0;
  qs.forEach(q=>{ if(q.choice_group){ (groups[q.choice_group]=groups[q.choice_group]||[]).push(q); }
    else marks+=parseFloat(q.marks)||0; });
  Object.values(groups).forEach(g=>{ const limit=g[0].choice_limit||g.length;
    marks+=g.map(q=>parseFloat(q.marks)||0).sort((a,b)=>b-a).slice(0,limit).reduce((a,b)=>a+b,0); });
  return {count: qs.length, marks, filled: qs.filter(q=>q.text.trim()).length};
}
function updatePaperCounter(){
  const t = paperTotals(), el = document.getElementById('paperCounter');
  if(el) el.innerHTML = `📊 <b>${t.count}</b> questions &nbsp;|&nbsp; Total <b>${t.marks}</b> marks
    &nbsp;|&nbsp; Filled: <b>${t.filled}/${t.count}</b>`;
  if(showPreview) renderPreview();
}
function renderPreview(){
  const el = document.getElementById('paperPreview'); if(!el) return;
  const p = editingPaper;
  el.innerHTML = `<div class="qbox" style="background:#fffef5">
    <h3 style="text-align:center;margin:4px 0">👁 Student Preview</h3>
    <p style="text-align:center" class="small-note"><b>${esc(p.title||'(Paper Title)')}</b> |
      ${esc(p.subject)} | ${paperTotals().marks} Marks | ${p.duration_min} Minutes</p>
    ${p.questions.map((q,i)=>{ const t=q.type||'mcq'; let b='';
      if(t==='fill') b=`<p>Answer: <span class="badge ok">${esc((q.answer_text||'').split('|')[0])}</span></p>`;
      else if(t==='brief'||t==='program') b=`<p style="white-space:pre-wrap" class="small-note">Model answer: ${esc(q.model_answer||'—')}</p>`;
      else if(t==='match') b=(q.pairs_left||[]).map((l,r)=>
        `<div class="option selected" style="cursor:default;padding:10px 14px;font-size:17px">${esc(l)} → <b>${esc(q.options[(q.correct||[])[r]]||'?')}</b></div>`).join('');
      else b=q.options.map((o,j)=>{ const ok=t==='multi'?(q.correct||[]).includes(j):q.correct===j;
        return `<div class="option ${ok?'selected':''}" style="cursor:default;padding:10px 14px;font-size:17px">
        <span class="opt-letter" style="width:32px;height:32px">${'ABCDEF'[j]}</span> ${esc(o)||'<i>(option)</i>'}
        ${ok?'<span class="badge ok" style="margin-left:auto">✔ CORRECT</span>':''}</div>`;}).join('');
      return `<div style="margin:16px 0">
      <p class="small-note" style="margin:0">${esc(q.section||'')} | ${TYPE_LABEL[t]||t}</p>
      <b>Q${i+1}. ${esc(q.text)||'<i>(write the question)</i>'}</b> <span class="small-note">(${q.marks} marks)</span>
      ${b}</div>`;}).join('') || '<p class="small-note">No questions.</p>'}
  </div>`;
}
function renderPaperEditor(){
  const p = editingPaper;
  const qs = p.questions.map((q,i)=>{
    const t=q.type||'mcq';
    let body='';
    if(t==='fill'){
      body=`<label>Correct answer (separate alternative answers with | , e.g. &lt;p&gt;|p)</label>
        <input value="${esc(q.answer_text||'')}" oninput="editingPaper.questions[${i}].answer_text=this.value;updatePaperCounter()">`;
    } else if(t==='brief'||t==='program'){
      body=`<label>Model answer (shown to the teacher while checking)</label>
        <textarea rows="3" oninput="editingPaper.questions[${i}].model_answer=this.value;updatePaperCounter()">${esc(q.model_answer||'')}</textarea>`;
    } else if(t==='match'){
      body=`<p class="small-note">For each item in Column A, select the correct match from Column B. You may keep extra incorrect options in Column B.</p>
        ${(q.pairs_left||[]).map((left,r)=>`<div class="grid2">
          <div><label>Column A ${r+1}</label><input value="${esc(left)}"
            oninput="editingPaper.questions[${i}].pairs_left[${r}]=this.value;updatePaperCounter()"></div>
          <div><label>Correct match (Column B)</label>
            <select onchange="editingPaper.questions[${i}].correct[${r}]=parseInt(this.value);updatePaperCounter()">
            ${q.options.map((o,j)=>`<option value="${j}" ${(q.correct||[])[r]===j?'selected':''}>${'ABCDEF'[j]}. ${esc(o)}</option>`).join('')}
            </select></div></div>`).join('')}
        ${q.options.map((o,j)=>`<label>Column B option ${'ABCDEF'[j]}</label>
          <input value="${esc(o)}" oninput="editingPaper.questions[${i}].options[${j}]=this.value;updatePaperCounter()">`).join('')}`;
    } else if(t==='multi'){
      body=q.options.map((o,j)=>`<label>Option ${'ABCDEF'[j]}
          <input type="checkbox" style="width:20px;height:20px;vertical-align:-3px" ${(q.correct||[]).includes(j)?'checked':''}
            onchange="toggleCorrectMulti(${i},${j},this.checked)"> is a correct answer</label>
        <input value="${esc(o)}" oninput="editingPaper.questions[${i}].options[${j}]=this.value;updatePaperCounter()">`).join('')
        +`<p class="small-note">Students must select exactly as many options as you tick as correct. Each correct choice = 1 mark.</p>`;
    } else {
      body=q.options.map((o,j)=>`<label>Option ${'ABCD'[j]} ${q.correct===j?'<span class="badge ok">✔ correct</span>':''}</label>
        <input value="${esc(o)}" oninput="editingPaper.questions[${i}].options[${j}]=this.value;updatePaperCounter()">`).join('')
        +`<label>Correct answer</label>
        <select onchange="editingPaper.questions[${i}].correct=parseInt(this.value);renderPaperEditor()">
          ${q.options.map((o,j)=>`<option value="${j}" ${q.correct===j?'selected':''}>${'ABCD'[j]}</option>`).join('')}
        </select>`;
    }
    return `<div class="qbox">
    <div class="qhead"><b style="font-size:20px">Q${i+1}</b>
      <span>
        <button class="small secondary" ${i===0?'disabled':''} onclick="moveQ(${i},-1)" title="Move up">⬆</button>
        <button class="small secondary" ${i===p.questions.length-1?'disabled':''} onclick="moveQ(${i},1)" title="Move down">⬇</button>
        <button class="small purple" onclick="dupQ(${i})">📄 Duplicate</button>
        <button class="small red" onclick="editingPaper.questions.splice(${i},1);renderPaperEditor()">🗑 Delete</button>
      </span></div>
    <div class="grid2">
      <div><label>Section</label><input value="${esc(q.section)}"
        oninput="editingPaper.questions[${i}].section=this.value;updatePaperCounter()"></div>
      <div><label>Question Type</label>
        <select onchange="setQType(${i},this.value)">
          ${Object.keys(TYPE_LABEL).map(k=>`<option value="${k}" ${t===k?'selected':''}>${TYPE_LABEL[k]}</option>`).join('')}
        </select></div>
      <div><label>Marks</label><input type="number" step="0.5" min="0" value="${q.marks}"
        oninput="editingPaper.questions[${i}].marks=this.value;updatePaperCounter()"></div>
      <div><label>Choice group (blank = all compulsory)</label>
        <input value="${esc(q.choice_group||'')}" placeholder="e.g. Q7"
          oninput="editingPaper.questions[${i}].choice_group=this.value||undefined;updatePaperCounter()"></div>
    </div>
    <label>Question</label><textarea rows="2"
      oninput="editingPaper.questions[${i}].text=this.value;updatePaperCounter()">${esc(q.text)}</textarea>
    ${body}
  </div>`;}).join('');
  document.getElementById('paperEditor').innerHTML = `<div class="card">
    <h2>${p.id?'✏️ Edit Paper':'➕ New Paper'}</h2>
    <div class="msg ok" id="paperCounter"></div>
    <label>Paper Title</label><input id="pp_title" value="${esc(p.title)}" placeholder="IT Examination Prelims 1"
      oninput="editingPaper.title=this.value;updatePaperCounter()">
    <div class="grid2">
      <div><label>Stream</label>
        <select id="pp_stream">${['Both','Science','Commerce'].map(s=>
          `<option ${p.stream===s?'selected':''}>${s}</option>`).join('')}</select></div>
      <div><label>Subject</label><input id="pp_subject" value="${esc(p.subject)}"
        oninput="editingPaper.subject=this.value;updatePaperCounter()"></div>
      <div><label>Duration (minutes)</label><input id="pp_dur" type="number" value="${p.duration_min}"
        oninput="editingPaper.duration_min=parseInt(this.value)||60;updatePaperCounter()"></div>
      <div><label>Publish?</label>
        <select id="pp_pub"><option value="0" ${!p.published?'selected':''}>Draft (not visible to students)</option>
        <option value="1" ${p.published?'selected':''}>Published (students can take the exam)</option></select></div>
    </div>
    <label>Instructions (shown to students before the exam)</label>
    <textarea id="pp_inst" rows="2">${esc(p.instructions)}</textarea>
    <h3>⚡ Paste Bulk Questions (fast method)</h3>
    <p class="small-note">One question per line:<br>
    <span class="mono">Section A - MCQ | Question text? | Option A | Option B | Option C | Option D | Correct (A/B/C/D) | Marks</span></p>
    <textarea id="bulkQ" rows="4" placeholder="Section A - MCQ | 2+2 = ? | 3 | 4 | 5 | 6 | B | 1"></textarea>
    <button class="secondary" onclick="importBulkQ()">⚡ Add Bulk Questions</button>
    <h3 style="margin-top:22px">Questions
      <button class="small purple" onclick="showPreview=!showPreview;renderPaperEditor()">
        ${showPreview?'👁 Hide Preview':'👁 Show Preview'}</button></h3>
    <div id="paperPreview"></div>
    ${qs}
    <div class="navrow">
      <button class="secondary" onclick="editingPaper.questions.push({section:'Section A - MCQ',text:'',options:['','','',''],correct:0,marks:1});renderPaperEditor()">➕ Add Question</button>
      <button class="green" style="font-size:20px" onclick="savePaper()">💾 Save Paper</button>
    </div></div>`;
  updatePaperCounter();
}
function toggleCorrectMulti(i,j,on){
  const q=editingPaper.questions[i];
  q.correct=Array.isArray(q.correct)?q.correct:[];
  if(on&&!q.correct.includes(j))q.correct.push(j);
  if(!on)q.correct=q.correct.filter(x=>x!==j);
  q.correct.sort(); updatePaperCounter();
}
function setQType(i,t){
  const q=editingPaper.questions[i]; q.type=t;
  if(t==='truefalse'){ q.options=['True','False']; q.correct=0; }
  else if(t==='mcq'){ if(!q.options||q.options.length<4)q.options=['','','','']; q.correct=0; }
  else if(t==='multi'){ if(!q.options||q.options.length<5)q.options=['','','','','','']; q.correct=[]; }
  else if(t==='match'){ q.pairs_left=q.pairs_left&&q.pairs_left.length?q.pairs_left:['','','',''];
    if(!q.options||q.options.length<4)q.options=['','','','','','']; q.correct=[0,1,2,3]; q.marks=4; }
  else { q.options=[]; q.correct=0; }
  renderPaperEditor();
}
function moveQ(i,dir){
  const qs=editingPaper.questions, j=i+dir;
  [qs[i],qs[j]]=[qs[j],qs[i]]; renderPaperEditor();
}
function dupQ(i){
  editingPaper.questions.splice(i+1,0,JSON.parse(JSON.stringify(editingPaper.questions[i])));
  renderPaperEditor(); toast('📄 Question duplicated');
}
function importBulkQ(){
  const lines = document.getElementById('bulkQ').value.split('\n').filter(l=>l.trim());
  let n=0;
  for(const line of lines){
    const parts = line.split('|').map(x=>x.trim());
    if(parts.length < 7) continue;
    const correct = Math.max(0, 'ABCD'.indexOf((parts[6]||'A').toUpperCase()));
    editingPaper.questions.push({section:parts[0], text:parts[1],
      options:[parts[2],parts[3],parts[4],parts[5]], correct,
      marks: parseFloat(parts[7]||1)||1});
    n++;
  }
  toast(n ? `⚡ ${n} questions added!` : '⚠️ Please check the format — no question was added');
  renderPaperEditor();
}
async function savePaper(){
  const p = editingPaper;
  p.title = pp_title.value; p.stream = pp_stream.value; p.subject = pp_subject.value;
  p.duration_min = parseInt(pp_dur.value)||60; p.published = pp_pub.value==='1';
  p.instructions = pp_inst.value;
  try{ await api('/api/admin/save-paper','POST',{paper:p});
    toast('💾 Paper saved!'); editingPaper=null; loadAdmin();
  }catch(e){ toast('⚠️ '+e.message); }
}

/* ----- Admin: Results ----- */
function sortedAttempts(){
  const arr = adminData.attempts.slice();
  const val = a => {
    if(resSort.key==='name') return a.student_name.toLowerCase();
    if(resSort.key==='score') return a.score===null||a.score===undefined ? -1 : (a.total? a.score/a.total : a.score);
    if(resSort.key==='time') return a.submitted_at||0;
    return 0;
  };
  arr.sort((a,b)=>{ const x=val(a),y=val(b); return (x<y?-1:x>y?1:0)*resSort.dir; });
  return arr;
}
function sortResults(key){
  if(resSort.key===key) resSort.dir*=-1; else resSort={key,dir:key==='name'?1:-1};
  renderAdmin();
}
function adminResults(){
  const attempts = sortedAttempts();
  // rank: submitted attempts, by score %
  const ranked = adminData.attempts.filter(a=>a.status==='submitted')
    .slice().sort((a,b)=>(b.total?b.score/b.total:0)-(a.total?a.score/a.total:0));
  const rankOf = id => ranked.findIndex(a=>a.id===id)+1;
  const medal = r => r===1?'🥇':r===2?'🥈':r===3?'🥉':'#'+r;
  const arrow = k => resSort.key===k ? (resSort.dir===1?' ⬆':' ⬇') : '';
  const rows = attempts.map(a=>{
    const pct = a.score!==null&&a.score!==undefined&&a.total ? Math.round(a.score/a.total*100) : null;
    return `<tr>
    <td>${a.status==='submitted'?`<b style="font-size:19px">${medal(rankOf(a.id))}</b>`:'—'}</td>
    <td><b>${esc(a.student_name)}</b>${a.roll_no?` <span class="small-note">(Roll ${a.roll_no})</span>`:''}<br><span class="mono small-note">${esc(a.login_id)}</span></td>
    <td><span class="badge ${a.stream==='Science'?'sci':'com'}">${esc(a.stream)}</span></td>
    <td>${esc(a.paper_title)}</td>
    <td>${a.status==='submitted'?'<span class="badge ok">✅ SUBMITTED</span>':'<span class="badge live">LIVE</span>'}
      ${a.pending_manual?'<br><span class="badge warn">Review pending</span>':''}</td>
    <td>${a.auto_score===undefined||a.auto_score===null?'—':`<b>${a.auto_score} / ${a.total}</b>`}</td>
    <td>${pct===null?'—':`<b>${a.score} / ${a.total}</b> (${pct}%)${a.teacher_changed?` <span class="badge warn">teacher changed ${a.teacher_changed}</span>`:''}
      <div class="progress" style="margin:4px 0;min-width:90px"><div data-w="${pct}" style="width:0;
        background:${pct>=60?'linear-gradient(90deg,#1da65c,#178a4c)':pct>=35?'linear-gradient(90deg,#f5b25e,#e67e22)':'linear-gradient(90deg,#e05244,#c0392b)'}"></div></div>`}</td>
    <td>${a.submitted_at?new Date(a.submitted_at*1000).toLocaleString():'—'}</td>
    <td class="no-print" style="white-space:nowrap">
      ${a.status==='submitted'?`<button class="small purple" onclick="checkAttempt('${a.id}')">✍️ Check Answers</button>`:''}
      <button class="small orange" onclick="resetAttempt('${a.id}')">↺ Reset</button></td></tr>`;}).join('');
  return `<div class="card"><h2>🏆 Live Attempts &amp; Results</h2>
    <div class="toolbar no-print">
      <button class="small" onclick="loadAdmin()">↻ Refresh</button>
      <label><input type="checkbox" ${autoRefresh?'checked':''}
        onchange="autoRefresh=this.checked;toast(autoRefresh?'🔄 Auto-refresh ON (every 10 seconds)':'⏸ Auto-refresh OFF')">
        Auto-refresh (10 sec)</label>
      <button class="small green" onclick="exportCsv()">⬇ CSV Download (Excel)</button>
      <button class="small secondary" onclick="window.print()">🖨 Print Results</button>
    </div>
    <div class="tablewrap"><table>
    <tr><th>Rank</th>
      <th class="sortable" onclick="sortResults('name')">Student${arrow('name')}</th>
      <th>Stream</th><th>Paper</th><th>Status</th>
      <th>Auto Marks<br><span class="small-note" style="color:#cfe0f5">(computer)</span></th>
      <th class="sortable" onclick="sortResults('score')">Final Marks${arrow('score')}</th>
      <th class="sortable" onclick="sortResults('time')">Submitted${arrow('time')}</th>
      <th class="no-print">Action</th></tr>
    ${rows || '<tr><td colspan="9">'+emptyState('🏆','No attempts yet','Results will appear here as soon as students start the exam.')+'</td></tr>'}</table></div>
<p class="small-note">The computer awards auto marks for every question. In "Check Answers" the teacher can change the final marks of any question. Marks are never shown to students.</p></div>
    <div id="checkArea"></div>`;
}
let checkingAttempt=null;
function answerText(q,a){
  const t=q.type||'mcq';
  if(a===undefined||a===null||a==='') return '(not answered)';
  if(t==='match') return (q.pairs_left||[]).map((l,r)=>
    `${l} -> ${(Array.isArray(a)&&a[r]>=0)?(q.options[a[r]]||'?'):'(not selected)'}`).join('\n');
  if(t==='multi') return (Array.isArray(a)?a:[]).map(j=>`${'ABCDEF'[j]}. ${q.options[j]||''}`).join('\n')||'(not selected)';
  if(t==='mcq'||t==='truefalse') return `${'ABCD'[a]||''}. ${q.options[a]??a}`;
  return String(a);
}
function correctText(q){
  const t=q.type||'mcq';
  if(t==='fill') return q.answer_text||q.model_answer||'—';
  if(t==='brief'||t==='program') return q.model_answer||'—';
  if(t==='match') return (q.pairs_left||[]).map((l,r)=>`${l} -> ${q.options[(q.correct||[])[r]]||'?'}`).join('\n');
  if(t==='multi') return (q.correct||[]).map(j=>`${'ABCDEF'[j]}. ${q.options[j]||''}`).join('\n');
  return `${'ABCD'[q.correct]||''}. ${q.options[q.correct]??''}`;
}
async function checkAttempt(id){
  const area=document.getElementById('checkArea');
  if(area && !area.innerHTML.trim()) area.innerHTML=skeletonHtml('Loading answer sheet...');
  try{
    const d = await api('/api/admin/attempt?id='+encodeURIComponent(id));
    checkingAttempt=d;
    const att=d.attempt, p=d.paper;
    const auto=att.auto_marks||{}, teacher=att.teacher_marks||{}, final=att.final_marks||{};
    document.getElementById('checkArea').innerHTML = `<div class="card">
      <h2>Check Answers: ${esc(d.student_name)}${d.roll_no?` (Roll ${d.roll_no})`:''} (${esc(d.login_id)})</h2>
      <p>${esc(p.title)}<br>
         Auto Marks (computer): <b>${att.auto_score ?? '—'} / ${att.total}</b>
         &nbsp;|&nbsp; Final Marks (teacher): <b>${att.score} / ${att.total}</b>
         ${att.teacher_changed?`<span class="badge warn">Teacher changed marks of ${att.teacher_changed} question(s)</span>`:''}
         ${att.pending_manual?'<span class="badge warn">Review pending</span>':'<span class="badge ok">Review complete</span>'}</p>
      <p class="small-note">Auto marks are awarded by the computer for every question. The teacher may change the final marks — if left unchanged, the auto marks remain final. Marks are never shown to students.</p>
      ${p.questions.map((q,i)=>`<div class="qbox">
        <p class="small-note" style="margin:0">${esc(q.section||'')} | ${TYPE_LABEL[q.type||'mcq']||q.type} | ${q.marks} marks
          ${q.choice_group?`| choice: best ${q.choice_limit} will be counted`:''}</p>
        <b>Q${i+1}. ${esc(q.text)}</b>
        <p style="background:#f0f7ff;border-radius:10px;padding:12px;white-space:pre-wrap"><b>Student's answer:</b><br>${esc(answerText(q,att.answers[i]))}</p>
        <p style="background:#eaf7ee;border-radius:10px;padding:12px;white-space:pre-wrap"><b>Correct / Model answer:</b><br>${esc(correctText(q))}</p>
        <div class="grid2">
          <div><label>Auto Marks (computer)</label>
            <input value="${auto[i]??0} / ${q.marks}" disabled style="max-width:180px"></div>
          <div><label>Final Marks (teacher can change)</label>
            <input type="number" step="0.5" min="0" max="${q.marks}" id="mm_${i}"
              value="${teacher[i]!==undefined?teacher[i]:(final[i]??auto[i]??0)}" style="max-width:180px">
            ${teacher[i]!==undefined&&teacher[i]!==(auto[i]??0)?'<span class="badge warn">changed by teacher</span>':''}</div>
        </div>
      </div>`).join('')}
      ${(att.marks_audit&&att.marks_audit.length)?`<p class="small-note">Marks change history: ${
        att.marks_audit.map(x=>`Q${x.question}: ${x.old} -> ${x.new} (auto ${x.auto})`).join(' | ')}</p>`:''}
      <div class="navrow">
        <button class="secondary" onclick="document.getElementById('checkArea').innerHTML=''">Close</button>
        <button class="green" style="font-size:19px" onclick="saveManualMarks()">Save Final Marks</button>
      </div></div>`;
    document.getElementById('checkArea').scrollIntoView({behavior:'smooth'});
  }catch(e){ toast(e.message); }
}
async function saveManualMarks(){
  const d=checkingAttempt, marks={};
  const auto=d.attempt.auto_marks||{};
  d.paper.questions.forEach((q,i)=>{
    const el=document.getElementById('mm_'+i);
    if(!el) return;
    const v=parseFloat(el.value);
    // if equal to auto marks, remove the override; otherwise save teacher marks
    marks[i] = (isNaN(v)||v===(auto[i]??0)) ? null : v;
  });
  try{
    const r=await api('/api/admin/marks','POST',{attempt_id:d.attempt.id,marks,reviewed:true});
    toast(`Final marks saved! Auto: ${r.auto_score} | Final: ${r.score} / ${r.total}`);
    const y=window.scrollY;
    await loadAdmin(); checkAttempt(d.attempt.id);
  }catch(e){ toast(e.message); }
}
function exportCsv(){
  const head = 'Rank,Roll No,Student,Student ID,Stream,Paper,Status,Auto Marks (Computer),Final Marks,Total,Percent,Submitted At';
  const ranked = adminData.attempts.filter(a=>a.status==='submitted')
    .slice().sort((a,b)=>(b.total?b.score/b.total:0)-(a.total?a.score/a.total:0));
  const q = v => '"'+String(v??'').replace(/"/g,'""')+'"';
  const lines = sortedAttempts().map(a=>{
    const pct = a.score!==null&&a.score!==undefined&&a.total ? Math.round(a.score/a.total*100) : '';
    const rank = a.status==='submitted' ? ranked.findIndex(x=>x.id===a.id)+1 : '';
    return [rank,a.roll_no??'',a.student_name,a.login_id,a.stream,a.paper_title,a.status,
      a.auto_score??'',a.score??'',a.total??'',pct,
      a.submitted_at?new Date(a.submitted_at*1000).toLocaleString():''].map(q).join(',');
  });
  const blob = new Blob(['\ufeff'+head+'\n'+lines.join('\n')],{type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'cbt-results.csv'; a.click();
  URL.revokeObjectURL(a.href); toast('⬇ CSV downloaded');
}
async function resetAttempt(id){ if(confirm('Reset this attempt? The student will be able to take the exam again.')){
  await api('/api/admin/reset-attempt','POST',{attempt_id:id}); toast('↺ Attempt reset'); loadAdmin(); } }

/* ---------------- STUDENT ---------------- */
async function loadStudent(){
  if(!window._papers) app.innerHTML = skeletonHtml('Loading your paper...');
  try{
    const d = await api('/api/student/papers');
    if(d.settings){ settings={...settings,...d.settings}; applyBrand(); }
    const s = d.student, sci = s.stream==='Science';
    setWho(`${esc(s.name)} (${esc(s.login_id)}) &nbsp;
      <button class="small secondary" onclick="logout()">Logout</button>`);
    const cards = d.papers.map(p=>`<div class="card paper-card ${p.attempt_status==='submitted'?'done':''}">
      <h2>${esc(p.title)}</h2>
      <div class="meta-chips">
        <span class="chip">${esc(settings.exam_name)}</span>
        <span class="chip">${esc(examDateLabel())}</span>
        <span class="chip">${esc(p.subject)}</span>
        <span class="chip">${p.question_count} Questions</span>
        <span class="chip">${p.total_marks} Marks</span>
        <span class="chip">Time: ${fmtDur(p.duration_min)}</span>
      </div>
      ${p.attempt_status==='submitted'
        ? `<p style="font-size:20px"><span class="badge ok">SUBMITTED</span>
             &nbsp; Your exam has been submitted successfully.</p>`
        : `<button class="green" style="font-size:19px" onclick="showInstructions('${p.id}')">
             ${p.attempt_status==='in_progress'?'Continue Exam':'Start Exam'}</button>`}
    </div>`).join('');
    app.innerHTML = `<div class="card"><div class="profile">
        <div class="avatar ${sci?'sci':'com'}">${esc(initials(s.name))}</div>
        <div><h1 style="margin:0">Welcome, ${esc(s.name)} 👋</h1>
          <p style="margin:6px 0"><span class="badge ${sci?'sci':'com'}">${sci?'🔬':'📊'} ${esc(s.stream)}</span>
            &nbsp; ${esc(s.subject_class)} &nbsp;|&nbsp; ID: <span class="mono">${esc(s.login_id)}</span></p>
          <p class="small-note" style="margin:0">Your paper is available below. You can take the exam only once — please attempt carefully. All the best! 🍀</p>
        </div></div></div>
      ${cards || '<div class="card">'+emptyState('⏳','No paper has been published yet','The paper will appear here once your teacher publishes it. Please refresh after some time.')+'<p style="text-align:center"><button onclick="loadStudent()">↻ Refresh</button></p></div>'}`;
    window._papers = d.papers; animateView();
  }catch(e){ logout(); }
}
function showInstructions(paperId){
  const p = window._papers.find(x=>x.id===paperId);
  app.innerHTML = `<div class="card"><h1>📝 ${esc(p.title)}</h1>
    <div class="meta-chips">
      <span class="chip">📚 ${esc(p.subject)}</span>
      <span class="chip">❓ ${p.question_count} Questions</span>
      <span class="chip">🏅 ${p.total_marks} Marks</span>
      <span class="chip">Time: ${fmtDur(p.duration_min)}</span>
      <span class="chip">${esc(examDateLabel())}</span>
    </div>
    <h3>Instructions</h3><p>${esc(p.instructions||'All questions are compulsory.')}</p>
    <ul style="line-height:1.9">
      <li>⏱ The timer starts as soon as the exam begins. When time is over, the paper will be <b>auto-submitted</b>.</li>
      <li>Question palette: <b style="color:#178a4c">🟩 green = answered</b>,
          <b style="color:#b81e7a">🟪 pink = marked for review</b>, white = not answered yet.</li>
      <li>Keyboard shortcuts: <kbd>1</kbd>–<kbd>4</kbd> or <kbd>A</kbd>–<kbd>D</kbd> to select an option,
          <kbd>←</kbd> <kbd>→</kbd> previous/next question, <kbd>M</kbd> mark for review.</li>
      <li>You cannot take the exam again after submitting.</li>
    </ul>
    <label class="ready-check"><input type="checkbox" id="readyBox"
      onchange="document.getElementById('startBtn').disabled=!this.checked">
      <span>✅ I have read the instructions and I am ready for the exam.</span></label>
    <div class="navrow"><button class="secondary" onclick="loadStudent()">← Back</button>
    <button class="green" id="startBtn" disabled style="font-size:20px;padding:15px 30px"
      onclick="startExam('${p.id}')">▶ Start Exam</button></div></div>`;
  animateView();
}
async function startExam(paperId){
  btnLoading(document.getElementById('startBtn'),true,'Starting exam...');
  try{
    const d = await api('/api/student/start','POST',{paper_id:paperId});
    exam = {attemptId:d.attempt_id, paper:d.paper, answers:d.answers||{},
            marked:new Set(d.marked||[]), current:0, remaining:d.remaining_sec, dir:1, warned5:false};
    renderExam();
    clearInterval(timerInt);
    timerInt = setInterval(()=>{
      exam.remaining--;
      const t=document.getElementById('timer');
      if(t){ t.textContent = '⏱ '+fmtTime(exam.remaining);
        t.className = 'timer' + (exam.remaining<=60?' danger':exam.remaining<=300?' warn':''); }
      if(exam.remaining===300 && !exam.warned5){ exam.warned5=true; toast('⏰ Only 5 minutes remaining!'); }
      if(exam.remaining===60) toast('🚨 Only 1 minute remaining!');
      if(exam.remaining<=0){ clearInterval(timerInt); submitExam(true); }
    }, 1000);
  }catch(e){ toast('⚠️ '+e.message); loadStudent(); }
}
function fmtTime(s){ s=Math.max(0,s); const h=Math.floor(s/3600), m=Math.floor(s%3600/60), ss=s%60;
  return h+':'+String(m).padStart(2,'0')+':'+String(ss).padStart(2,'0'); }

/* Question palette partitioned section-wise (Q.1, Q.2, ... Q.8) */
function sectionLabel(sec){
  return String(sec||'Questions').replace(/\s*\[\d+\]\s*$/,'').trim();
}
function paletteHtml(){
  const p = exam.paper, groups = [], seen = {};
  p.questions.forEach((q,j)=>{
    const key = q.section || 'Questions';
    if(!(key in seen)){ seen[key]=groups.length; groups.push({section:key, idx:[]}); }
    groups[seen[key]].idx.push(j);
  });
  return groups.map(g=>{
    const done = g.idx.filter(j=>isAnsweredVal(exam.answers[j])).length;
    const circles = g.idx.map(j=>{
      const cls = [isAnsweredVal(exam.answers[j])?'answered':'',
                   exam.marked.has(j)?'marked':'', j===exam.current?'current':''].join(' ');
      return `<button class="${cls}" onclick="gotoQ(${j})" title="Question ${j+1}">${j+1}</button>`;
    }).join('');
    return `<div class="palette-section">
      <div class="palette-head"><span>${esc(sectionLabel(g.section))}</span>
        <span class="palette-count">${done}/${g.idx.length}</span></div>
      <div class="palette">${circles}</div></div>`;
  }).join('');
}
function renderExam(){
  const p = exam.paper, i = exam.current, q = p.questions[i];
  const total = p.questions.length;
  const answered = p.questions.filter((_,j)=>isAnsweredVal(exam.answers[j])).length;
  const pct = Math.round(answered/total*100);
  const palette = paletteHtml();
  app.innerHTML = `<div class="exam-layout">
    <div class="card q-anim ${exam.dir<0?'back':''}" id="qCard">
      <p class="small-note" style="margin:0">${esc(p.title)} &nbsp;|&nbsp; ${esc(q.section||'')}</p>
      <h2>Question ${i+1} / ${total} <span class="badge grey">${q.marks} mark</span>
        ${exam.marked.has(i)?'<span class="badge" style="background:#ecd9f7;color:#743a8f">🚩 Marked</span>':''}</h2>
      <p style="font-size:23px;line-height:1.5">${esc(q.text)}</p>
      <p><span class="badge sci">${TYPE_LABEL[q.type||'mcq']||q.type}</span>
      ${q.choice_group?`<span class="badge com">Choice: marks will be counted for only ${q.choice_limit} questions from this section</span>`:''}</p>
      <div id="qBody">${questionBody(q,i)}</div>
      <div class="navrow">
        <button class="secondary" ${i===0?'disabled':''} onclick="gotoQ(${i-1})">← Previous</button>
        <span>
          <button class="secondary small" ${!isAnsweredVal(exam.answers[i])?'disabled':''} onclick="clearAnswer()">✖ Clear</button>
          <button class="purple" onclick="toggleMark()">${exam.marked.has(i)?'Unmark':'Mark for Review'}</button>
        </span>
        ${i===total-1
          ? '<button class="green" onclick="confirmSubmit()">✅ Submit</button>'
          : `<button onclick="gotoQ(${i+1})">Next →</button>`}
      </div>
      <p class="small-note" style="text-align:center;margin-top:14px">
        Keyboard: <kbd>1</kbd>–<kbd>6</kbd> option &nbsp; <kbd>←</kbd><kbd>→</kbd> question &nbsp; <kbd>M</kbd> mark</p>
    </div>
    <div class="card exam-side">
      <div class="timer ${exam.remaining<=60?'danger':exam.remaining<=300?'warn':''}" id="timer">⏱ ${fmtTime(exam.remaining)}</div>
      <div class="progress"><div id="examProgress" style="width:${pct}%"></div></div>
      <div class="counts" id="examCounts">
        <span class="chip">Answered <b>${answered}</b></span>
        <span class="chip">Remaining <b>${total-answered}</b></span>
        <span class="chip">Marked <b>${exam.marked.size}</b></span>
      </div>
      <p class="small-note" id="examPct" style="text-align:center;margin:4px 0">${pct}% complete</p>
      <div id="palette">${palette}</div>
      <p class="small-note" style="text-align:center">
        <span class="legend-dot" style="background:#178a4c"></span>Answered
        <span class="legend-dot" style="background:#b81e7a;margin-left:10px"></span>Marked
        <span class="legend-dot" style="background:#e8eef6;border:1px solid #b9c6d8;margin-left:10px"></span>Remaining</p>
      <button class="green" style="width:100%;font-size:20px;padding:15px" onclick="confirmSubmit()">✅ Submit Exam</button>
      <button class="secondary small" style="width:100%;margin-top:10px" onclick="shortcutsHelp()">⌨ Keyboard Shortcuts ( ? )</button>
    </div></div>`;
  updateCodePreview(); pulseCurrent();
}
function pulseCurrent(){
  const c=document.querySelector('#palette button.current');
  if(c){ c.classList.remove('pal-pulse'); void c.offsetWidth; c.classList.add('pal-pulse'); }
}
function shortcutsHelp(){
  const back=document.createElement('div'); back.className='modal-back';
  back.innerHTML=`<div class="modal modal-card"><h2 style="text-align:center">⌨ Keyboard Shortcuts</h2>
    <table><tr><td><kbd>1</kbd> – <kbd>6</kbd> / <kbd>A</kbd> – <kbd>F</kbd></td><td>Select an option</td></tr>
    <tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>Previous / Next question</td></tr>
    <tr><td><kbd>M</kbd></td><td>Mark / unmark for review</td></tr>
    <tr><td><kbd>?</kbd></td><td>Show this help</td></tr>
    <tr><td><kbd>Esc</kbd></td><td>Close this window</td></tr></table>
    <div class="navrow"><span></span><button class="green" onclick="closeModal()">Got it</button></div></div>`;
  back.addEventListener('click',e=>{ if(e.target===back) closeModal(); });
  document.body.appendChild(back);
}

/* ----- Live output preview for program questions (sandboxed iframe) ----- */
let previewDebounce = null;
function codeKind(q, code){
  const sec = (q.section||'') + ' ' + (q.text||'');
  if(/<\/?[a-zA-Z][^>]*>/.test(code||'')) return 'html';
  if(/html/i.test(sec)) return 'html';
  if(/javascript|\bjs\b/i.test(sec)) return 'js';
  if(/php/i.test(sec)) return 'php';
  return 'code';
}
function previewDoc(kind, code){
  if(kind==='html'){
    return /<html[\s>]/i.test(code) ? code
      : '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>'+code+'</body></html>';
  }
  // JavaScript: capture console.log / document.write into the preview
  const safe = String(code).replace(/<\/script/gi, '<\\/script');
  return '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>'
    + '<pre id="out" style="font-family:Consolas,monospace;font-size:16px;white-space:pre-wrap"></pre>'
    + '<script>var __out=document.getElementById("out");'
    + 'function __print(){__out.textContent+=Array.prototype.map.call(arguments,function(x){'
    + 'return typeof x==="object"?JSON.stringify(x):String(x)}).join(" ")+"\\n";}'
    + 'console.log=__print;console.error=__print;'
    + 'document.write=function(x){__out.innerHTML+=x};'
    + 'window.onerror=function(m){__print("Error: "+m)};'
    + 'try{\n'+safe+'\n}catch(e){__print("Error: "+e.message)}'
    + '<\/script></body></html>';
}
function updateCodePreview(){
  const frame = document.getElementById('codePreview');
  if(!frame || !exam) return;
  const q = exam.paper.questions[exam.current];
  const code = String(exam.answers[exam.current] || '');
  const kind = codeKind(q, code);
  const note = document.getElementById('previewNote');
  if(kind==='php' || kind==='code'){
    frame.style.display='none';
    if(note) note.textContent = kind==='php'
      ? 'Live output is available for HTML and JavaScript questions. Write your PHP code above.'
      : '';
    return;
  }
  frame.style.display='block';
  if(note) note.textContent = code.trim()
    ? 'Live output of your code (updates as you type):'
    : 'Start typing your code above — the output will appear here automatically.';
  frame.srcdoc = previewDoc(kind, code);
}
function schedulePreview(){
  clearTimeout(previewDebounce);
  previewDebounce = setTimeout(updateCodePreview, 400);
}
function questionBody(q,i){
  const a = exam.answers[i], t = q.type||'mcq';
  if(t==='fill') return `<input style="font-size:22px;padding:16px" placeholder="Type your answer here..."
      value="${esc(a||'')}" oninput="setTextAnswer(this.value)" autocomplete="off">
    <p class="small-note">Please check your spelling. Capital / small letters do not matter.</p>`;
  if(t==='brief') return `<textarea rows="5" style="font-size:19px"
      placeholder="Type your answer here..."
      oninput="setTextAnswer(this.value)">${esc(a||'')}</textarea>
    <p class="small-note">Write your answer clearly, in points.</p>`;
  if(t==='program') return `<textarea rows="10" id="codeBox"
      style="font-size:17px;font-family:Consolas,monospace"
      placeholder="Type your program / code here..."
      oninput="setTextAnswer(this.value);schedulePreview()">${esc(a||'')}</textarea>
    <div class="preview-box">
      <div class="preview-head"><b>▶ Output Preview</b>
        <button type="button" class="small green" onclick="updateCodePreview()">Run / Refresh Output</button></div>
      <p class="small-note" id="previewNote" style="margin:6px 0"></p>
      <iframe id="codePreview" class="code-preview" sandbox="allow-scripts"
        title="Code output preview"></iframe>
    </div>
    <p class="small-note">Your code above is your answer. The preview below only shows its output.</p>`;
  if(t==='match'){
    const sel = Array.isArray(a)?a:[];
    return `<div class="tablewrap"><table><tr><th>Column A</th><th>Column B (select the correct match)</th></tr>
      ${(q.pairs_left||[]).map((left,r)=>`<tr><td style="font-size:19px"><b>${r+1}. ${esc(left)}</b></td>
        <td><select style="margin:0" onchange="setMatch(${r},this.value)">
          <option value="-1">-- Select --</option>
          ${q.options.map((o,j)=>`<option value="${j}" ${sel[r]===j?'selected':''}>${'ABCDEF'[j]}. ${esc(o)}</option>`).join('')}
        </select></td></tr>`).join('')}</table></div>
      <p class="small-note">Each correct pair carries 1 mark.</p>`;
  }
  if(t==='multi'){
    const sel = Array.isArray(a)?a:[];
    return q.options.map((o,j)=>`<div class="option ${sel.includes(j)?'selected':''}" onclick="toggleMulti(${j})">
      <span class="opt-letter">${sel.includes(j)?'✔':'ABCDEF'[j]}</span><span>${esc(o)}</span>
      <span class="opt-key">key ${j+1}</span></div>`).join('')
      + `<p class="small-note">Select the correct options — each correct choice carries 1 mark. Selected: <b>${sel.length}</b></p>`;
  }
  return q.options.map((o,j)=>`<div class="option ${a===j?'selected':''}" onclick="choose(${j})">
    <span class="opt-letter">${'ABCD'[j]}</span><span>${esc(o)}</span>
    <span class="opt-key">key ${j+1}</span></div>`).join('');
}
function updateExamSide(){
  // Update only palette/counts/progress — no full page refresh,
  // scroll, timer and typed answers stay as they are.
  if(!exam) return;
  const p=exam.paper, total=p.questions.length;
  const answered=p.questions.filter((_,j)=>isAnsweredVal(exam.answers[j])).length;
  const pct=Math.round(answered/total*100);
  const pal=document.getElementById('palette');
  if(pal) pal.innerHTML=paletteHtml();
  const c=document.getElementById('examCounts');
  if(c) c.innerHTML=`<span class="chip">Answered <b>${answered}</b></span>
    <span class="chip">Remaining <b>${total-answered}</b></span>
    <span class="chip">Marked <b>${exam.marked.size}</b></span>`;
  const bar=document.getElementById('examProgress'); if(bar) bar.style.width=pct+'%';
  const pc=document.getElementById('examPct'); if(pc) pc.textContent=pct+'% complete';
  pulseCurrent();
}
function refreshQBody(){
  const q=exam.paper.questions[exam.current];
  const el=document.getElementById('qBody');
  if(el){ el.innerHTML=questionBody(q,exam.current);
    el.querySelectorAll('.option.selected').forEach(o=>o.classList.add('just-selected')); }
  updateExamSide(); updateCodePreview();
}
let saveDebounce=null;
function setTextAnswer(v){
  exam.answers[exam.current]=v;
  updateExamSide();
  clearTimeout(saveDebounce); saveDebounce=setTimeout(saveProgress,600);
}
function toggleMulti(j){
  const cur = Array.isArray(exam.answers[exam.current])?exam.answers[exam.current].slice():[];
  const k = cur.indexOf(j);
  if(k>=0) cur.splice(k,1); else cur.push(j);
  exam.answers[exam.current]=cur; saveProgress(); refreshQBody();
}
function setMatch(r,v){
  const cur = Array.isArray(exam.answers[exam.current])?exam.answers[exam.current].slice():[];
  cur[r]=parseInt(v); exam.answers[exam.current]=cur; saveProgress(); updateExamSide();
}
async function saveProgress(){
  try{ await api('/api/student/save','POST',{attempt_id:exam.attemptId,
    answers:exam.answers, marked:[...exam.marked]}); }catch(e){}
}
function choose(j){ exam.answers[exam.current]=j; saveProgress(); refreshQBody(); }
function clearAnswer(){ delete exam.answers[exam.current]; saveProgress(); refreshQBody(); }
function gotoQ(j){
  if(!exam || j<0 || j>=exam.paper.questions.length) return;
  exam.dir = j>=exam.current ? 1 : -1; exam.current=j; renderExam();
}
function toggleMark(){
  exam.marked.has(exam.current) ? exam.marked.delete(exam.current) : exam.marked.add(exam.current);
  saveProgress(); updateExamSide();
  const b=document.querySelector('[onclick="toggleMark()"]');
  if(b) b.textContent = exam.marked.has(exam.current)?'Unmark':'Mark for Review';
}
document.addEventListener('keydown', e=>{
  if(!exam || e.target.matches('input,textarea,select')) return;
  if(document.querySelector('.modal-back')){ if(e.key==='Escape') closeModal(); return; }
  if(e.key==='?'){ shortcutsHelp(); return; }
  const k = e.key.toLowerCase();
  const q = exam.paper.questions[exam.current], t = q.type||'mcq';
  if(['fill','brief','program','match'].includes(t)){
    if(e.key==='ArrowRight') gotoQ(exam.current+1);
    else if(e.key==='ArrowLeft') gotoQ(exam.current-1);
    return;
  }
  if(['1','2','3','4','5','6'].includes(k) && parseInt(k)<=q.options.length)
    t==='multi' ? toggleMulti(parseInt(k)-1) : choose(parseInt(k)-1);
  else if(['a','b','c','d','e','f'].includes(k) && 'abcdef'.indexOf(k)<q.options.length)
    t==='multi' ? toggleMulti('abcdef'.indexOf(k)) : choose('abcdef'.indexOf(k));
  else if(e.key==='ArrowRight') gotoQ(exam.current+1);
  else if(e.key==='ArrowLeft') gotoQ(exam.current-1);
  else if(k==='m') toggleMark();
});
function closeModal(){ const m=document.querySelector('.modal-back'); if(m) m.remove(); }
function confirmSubmit(){
  const total = exam.paper.questions.length;
  const answered = exam.paper.questions.filter((_,j)=>isAnsweredVal(exam.answers[j])).length;
  const left = total - answered;
  const back = document.createElement('div');
  back.className='modal-back';
  back.innerHTML = `<div class="modal modal-card">
    <h2 style="text-align:center">✅ Are you sure you want to submit?</h2>
    <div class="sum-grid">
      <div class="box" style="background:#d3f2df"><div class="n" style="color:#116e3b">${answered}</div>🟩 Answered</div>
      <div class="box" style="background:${left?'#ffe1e1':'#eef2f7'}"><div class="n" style="color:${left?'#9c2b1f':'#4a5a70'}">${left}</div>⬜ Not Answered</div>
      <div class="box" style="background:#ecd9f7"><div class="n" style="color:#743a8f">${exam.marked.size}</div>🟪 Marked</div>
    </div>
    ${left?`<p class="msg err" style="text-align:center">⚠️ ${left} question(s) are not answered. It is better to attempt them first!</p>`:''}
    <p class="small-note" style="text-align:center">⏱ Time remaining: <b>${fmtTime(exam.remaining)}</b><br>
      Answers cannot be changed after submitting.</p>
    <div class="navrow">
      <button class="secondary" onclick="closeModal()">← Back to Exam</button>
      <button class="green" style="font-size:19px" onclick="closeModal();submitExam(false)">✅ Yes, Submit</button>
    </div></div>`;
  back.addEventListener('click', e=>{ if(e.target===back) closeModal(); });
  document.body.appendChild(back);
}
function confetti(){
  const c = document.createElement('canvas'); c.id='confetti';
  c.width=innerWidth; c.height=innerHeight; document.body.appendChild(c);
  const x = c.getContext('2d');
  const colors=['#5a1e52','#178a4c','#e8760f','#d32f2f','#1e88c7','#fff3d9'];
  const parts = Array.from({length:130},()=>({x:Math.random()*c.width,y:-20-Math.random()*c.height*0.4,
    w:6+Math.random()*7,h:8+Math.random()*8,vy:2.2+Math.random()*3,vx:-1.6+Math.random()*3.2,
    rot:Math.random()*Math.PI,vr:-0.12+Math.random()*0.24,col:colors[Math.floor(Math.random()*colors.length)]}));
  const t0 = performance.now();
  (function frame(t){
    x.clearRect(0,0,c.width,c.height);
    parts.forEach(p=>{ p.y+=p.vy; p.x+=p.vx; p.rot+=p.vr;
      x.save(); x.translate(p.x,p.y); x.rotate(p.rot); x.fillStyle=p.col;
      x.fillRect(-p.w/2,-p.h/2,p.w,p.h); x.restore(); });
    if(t-t0<3200) requestAnimationFrame(frame); else c.remove();
  })(t0);
}
async function submitExam(auto){
  clearInterval(timerInt);
  try{
    await api('/api/student/submit','POST',{attempt_id:exam.attemptId,
      answers:exam.answers, marked:[...exam.marked]});
    app.innerHTML = `<div class="card" style="text-align:center;padding:48px 24px">
      <h1>${esc(settings.school_name)}</h1>
      <p class="exam-title">${esc(settings.exam_name)}</p>
      <p class="small-note">${esc(examDateLabel())}</p>
      <div class="success-check">✔</div>
      <h2 style="color:#116e3b;margin-top:14px">${auto?'Time Over — Exam Submitted Successfully':'Exam Submitted Successfully'}</h2>
      <p style="font-size:20px">Thank you. Your answers have been recorded.</p>
      <p class="small-note">Please inform your teacher and log out.</p>
      <button class="green" onclick="loadStudent()">My Papers</button>
      <button class="secondary" onclick="logout()">Logout</button></div>`;
    exam=null; animateView(); confetti();
  }catch(e){ toast(e.message); }
}

/* boot */
loadSettings().then(()=>{
  if(token && role==='admin') loadAdmin();
  else if(token && role==='student') loadStudent();
  else renderLogin('student');
});
