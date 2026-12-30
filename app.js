const $=id=>document.getElementById(id);
const store={get(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
let cur=0, saved=store.get('code',{}), done=store.get('done',[]), worker, ready, busy=false;

// بايثون بيشتغل في Worker عشان الـ infinite loop متهنجش الصفحة
const WORKER=`
importScripts('https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js');
const PY=\`
import io, json, contextlib
class Out(io.StringIO):
    def write(self, s):
        if self.tell() > 5000: raise RuntimeError('OutputLimit')
        return super().write(s)
def run(code, inputs):
    out, err, it = Out(), None, iter(json.loads(inputs))
    def read(prompt=''):
        try: return next(it)
        except StopIteration: raise EOFError('no more input')
    try:
        with contextlib.redirect_stdout(out):
            exec(compile(code, 'student', 'exec'), {'input': read})
    except BaseException as e:
        line, tb = getattr(e, 'lineno', None), e.__traceback__
        while tb:
            if tb.tb_frame.f_code.co_filename == 'student': line = tb.tb_lineno
            tb = tb.tb_next
        err = {'type': type(e).__name__, 'msg': str(e), 'line': line}
    return json.dumps({'out': out.getvalue(), 'err': err})
\`;
const py=loadPyodide().then(p=>{p.runPython(PY);postMessage('ready');return p});
py.catch(()=>postMessage('fail'));
onmessage=async e=>{const p=await py;postMessage(p.globals.get('run')(e.data.code,JSON.stringify(e.data.inputs)))};
`;
function boot(){
  lock(true);$('status').textContent='Loading Python…';
  worker=new Worker(URL.createObjectURL(new Blob([WORKER],{type:'text/javascript'})));
  ready=new Promise(res=>{worker.onmessage=e=>{
    const ok=e.data==='ready';$('status').textContent=ok?'Python is ready':'Python failed to load. Check your internet and refresh.';
    if(ok){if(!busy)lock(false);res()}
  }});
}
const lock=v=>['check','run'].forEach(id=>$(id).disabled=v);

async function exec(code,inputs){
  await ready;
  return new Promise(res=>{
    const t=setTimeout(()=>{worker.terminate();boot();res({out:'',err:{type:'Timeout'}})},4000);
    worker.onmessage=e=>{clearTimeout(t);res(JSON.parse(e.data))};
    worker.postMessage({code,inputs});
  });
}
function add(tag,text,cls){const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;if(cls&&cls.includes('ar'))el.dir='rtl';$('out').append(el);return el}

const ERR={
 SyntaxError:'فيه غلط في كتابة الكود: راجع النقطتين : والأقواس وعلامات التنصيص.',
 IndentationError:'المسافات في أول السطر غلط. السطور اللي جوه for أو if أو def لازم تبعد 4 مسافات.',
 TabError:'خلطت بين Tab ومسافات. استخدم 4 مسافات بس.',
 NameError:'استخدمت اسم مش متعرف. راجع الإملاء والحروف الكابيتال، واتأكد إن اسم الـ function زي المطلوب.',
 TypeError:'خلطت أنواع (مثلًا نص مع رقم) أو عدد الـ arguments غلط. input() بترجع نص.',
 ValueError:'القيمة مش مناسبة للتحويل، مثلًا int() لنص مش رقم.',
 IndexError:'طلبت index مش موجود. آخر index هو len - 1.',
 EOFError:'الكود طلب input() مرات أكتر من المطلوب.',
 Timeout:'الكود مخلصش. غالبًا infinite loop: غيّر متغير الشرط جوه الـ while.',
 RuntimeError:'الكود طبع كتير جدًا أو دخل في تكرار مش بيخلص.'
};
function showError(e){
  add('div',e.type+(e.line?' on line '+e.line:'')+(e.msg?': '+e.msg:''),'bad');
  add('p',ERR[e.type]||'حصل error وقت التشغيل. اقرا رسالة الخطأ وراجع السطر ده.','ar');
}
const clean=s=>s.split('\n').map(l=>l.trimEnd()).join('\n').trimEnd();
// مقارنة متساهلة: من غير فرق الكابيتال وعلامات الترقيم والمسافات الزيادة (الأرقام العشرية زي 33.33 بتفضل)
const loose=s=>s.toLowerCase().split('\n').map(l=>l.replace(/[!?'"،؛;]|(?<!\d)[.,:]|[.,:](?!\d)/g,' ').replace(/\s+/g,' ').trim()).join('\n').trim();
function explain(got,want){
  if(!got)return 'الكود مطبعش حاجة. اتأكد إنك استخدمت print، ولو function متنساش المطلوب منها.';
  if(got.replace(/\s/g,'')===want.replace(/\s/g,''))return 'القيم صح بس المسافات أو ترتيب السطور مختلف.';
  if(got.includes('None'))return 'طلع None: غالبًا الـ function بتطبع بدل ما ترجع بـ return.';
  const g=got.split('\n'),w=want.split('\n');
  if(g.length!==w.length)return `المفروض ${w.length} سطر وإنت طلعت ${g.length}. راجع بداية ونهاية الـ loop.`;
  return `أول اختلاف في السطر رقم ${w.findIndex((l,i)=>l!==g[i])+1} من الـ output.`;
}
const build=(q,code,c)=>(c.set?c.set+'\n':'')+code+(c.call?'\n'+c.call:'');
const lineFix=(r,c)=>{if(c.set&&r.err&&r.err.line)r.err.line--;return r};

async function go(grade){
  const q=Q[cur],code=$('code').value,cases=q.cases||[{}];
  $('out').textContent='';
  busy=true;lock(true);
  try{
    if(!grade){
      const c=cases[0];
      if(c.in)add('div','Test input: '+c.in.join(', '));
      const r=lineFix(await exec(build(q,code,c),c.in||[]),c);
      if(r.err)showError(r.err);else add('pre',r.out||'(no output)');
      return;
    }
    const bare=code.replace(/#.*$/gm,'');
    for(const [rule,must] of [[q.need,true],[q.ban,false]])
      if(rule&&new RegExp(rule[0],'i').test(bare)!==must){add('div','Not yet','bad');add('p',rule[1],'ar');return}
    let note;
    for(const c of cases){
      const r=lineFix(await exec(build(q,code,c),c.in||[]),c);
      const want=clean((await exec(build(q,q.sol,c),c.in||[])).out);
      const got=clean(r.out);
      if(r.err||loose(got)!==loose(want)){
        add('div','Wrong answer','bad');
        const info=[c.set,c.call,c.in&&'input: '+c.in.join(', ')].filter(Boolean).join(' | ');
        if(info)add('div','Test: '+info);
        if(r.err)showError(r.err);
        else{add('div','Your output:');add('pre',got||'(nothing)');add('div','Expected:');add('pre',want);add('p',explain(got,want),'ar')}
        add('p','تلميح: '+q.tip,'ar');
        return;
      }
      if(got!==want)note=want;
    }
    add('div','Correct answer','ok');add('p','إجابتك صح ونجحت في كل الاختبارات.','ar');
    if(note){add('p','ملحوظة صغيرة (مش محسوبة غلط): الشكل المطلوب بالظبط كان كده:','ar');add('pre',note)}
    if(!done.includes(q.file)){done.push(q.file);store.set('done',done);menu()}
  }finally{busy=false;lock(false)}
}

function menu(){
  const nav=$('files');nav.textContent='';let ch;
  Q.forEach((q,i)=>{
    if(q.ch!==ch){ch=q.ch;const h=document.createElement('h2');h.textContent=ch;nav.append(h)}
    const b=document.createElement('button');b.className=i===cur?'active':'';
    b.innerHTML=`<span>${q.file}</span><i>${done.includes(q.file)?'✓':''}</i>`;
    b.onclick=()=>{if(!busy)open(i);nav.classList.remove('open')};nav.append(b);
  });
  $('score').textContent=`Solved ${done.length} of ${Q.length}`;
}
function numbers(){$('lines').textContent=$('code').value.split('\n').map((_,i)=>i+1).join('\n')}
function open(i){
  cur=i;const q=Q[i];
  $('tab').textContent=q.file;$('title').textContent=q.title;
  $('question').textContent=q.q+(q.pre?'\n(The list is already defined. Do not create it.)':'');
  $('code').value=saved[q.file]||'';$('out').textContent='';numbers();menu();
}
const ta=$('code');
ta.oninput=()=>{saved[Q[cur].file]=ta.value;store.set('code',saved);numbers()};
ta.onscroll=()=>$('lines').scrollTop=ta.scrollTop;
ta.onkeydown=e=>{
  let ins;
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();if(!$('check').disabled)go(true);return}
  if(e.key==='Tab'&&!e.shiftKey)ins='    ';
  if(e.key==='Enter'){const l=ta.value.slice(0,ta.selectionStart).split('\n').pop();ins='\n'+l.match(/^ */)[0]+(l.trimEnd().endsWith(':')?'    ':'')}
  if(ins){e.preventDefault();ta.setRangeText(ins,ta.selectionStart,ta.selectionEnd,'end');ta.oninput()}
};
$('check').onclick=()=>go(true);
$('run').onclick=()=>go(false);
$('show').onclick=()=>{if(busy)return;$('out').textContent='';add('div','Solution');add('pre',Q[cur].sol);add('p','تلميح: '+Q[cur].tip,'ar')};
$('next').onclick=()=>{if(!busy)open((cur+1)%Q.length)};
$('menu').onclick=()=>$('files').classList.toggle('open');
function theme(light){document.documentElement.classList.toggle('light',light);$('theme').textContent=light?'Dark mode':'Light mode';store.set('light',light)}
$('theme').onclick=()=>theme(!document.documentElement.classList.contains('light'));
theme(store.get('light',false));open(0);boot();
