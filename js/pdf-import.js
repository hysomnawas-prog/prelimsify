/* PDF question-paper import: extraction, review screen, drag and drop. */
(function(root){
const NUM=/^(\d{1,3})\.\s*(.*)$/, OPT=/^\(([a-dA-D])\)\s*(.*)$|^([A-D])[.)]\s+(.*)$/;

function toLines(items){
  const rows=[];
  items.slice().sort((a,b)=>b.y-a.y||a.x-b.x).forEach(it=>{
    let r=rows.find(r=>Math.abs(r.y-it.y)<3);
    if(!r){r={y:it.y,p:[]};rows.push(r);}
    r.p.push(it);
  });
  return rows.map(r=>{
    r.p.sort((a,b)=>a.x-b.x);
    let t='',end=null;
    r.p.forEach(i=>{if(end!==null&&i.x-end>1)t+=' ';t+=i.s;end=i.x+i.w;});
    return {x:r.p[0].x,y:r.y,t:t.replace(/\s+/g,' ').trim()};
  }).filter(l=>l.t);
}

function pageLines(items,width){
  const mid=width/2, cross=i=>i.x<mid-6&&i.x+i.w>mid+6;
  const right=items.filter(i=>i.x>=mid-6);
  const two=toLines(right).filter(l=>l.x<mid+40).length>=5 && items.filter(cross).length<items.length*0.04;
  if(!two) return toLines(items);
  const L=toLines(items.filter(i=>i.x<mid-6));
  let R=toLines(right);
  const first=L.find(l=>NUM.test(l.t));
  const other=R.find(l=>NUM.test(l.t));
  if(first){const top=Math.max(first.y,other?other.y:0);R=R.filter(l=>l.y<=top+4);}   // drop the right half of a centred page title
  return L.concat(R);
}

function join(lines,breakRe){
  return lines.reduce((s,l)=>{
    if(!s) return l;
    if(breakRe.test(l)) return s+'\n'+l;
    return s+(/[a-z]-$/.test(s)?'':' ')+l;
  },'');
}

function parsePages(pages,total){
  const q=[],k=[]; let key=false, expected=total||null;
  pages.forEach(lines=>lines.forEach(l=>{
    if(/^answer\s*key\b/i.test(l.t)){key=true;return;}
    const m=l.t.match(/Questions\s*:?\s*(\d+)/i); if(m&&!expected&&!key) expected=+m[1];
    (key?k:q).push(l);
  }));

  const list=[]; let cur=null, opt=null;
  q.forEach(l=>{
    const n=l.t.match(NUM);
    if(n){
      const num=+n[1];
      if(!cur ? true : num>cur.n && (cur.o.D!==undefined || (num===cur.n+1 && l.x%300<=cur.x%300+6))){
        cur={n:num,x:l.x,body:[n[2]],o:{}}; list.push(cur); opt=null; return;
      }
    }
    if(!cur) return;
    const o=l.t.match(OPT);
    if(o){opt=(o[1]||o[3]).toUpperCase();cur.o[opt]=[o[2]??o[4]];}
    else if(opt) cur.o[opt].push(l.t);
    else cur.body.push(l.t);
  });

  const ans={}; let a=null;
  k.forEach(l=>{
    const m=l.t.match(/^(\d{1,3})\.\s*(?:Answer\s*:?\s*)?\(?([A-Da-d])\)?\s*$/i)||l.t.match(/^(\d{1,3})\.\s*Answer\s*:\s*\(?([A-Da-d])\b/i);
    if(m){a=ans[+m[1]]={a:m[2].toUpperCase(),e:[]};return;}
    if(a) a.e.push(l.t.replace(/^Explanation\s*:\s*/i,''));
  });

  const questions=list.map(c=>({
    n:c.n,
    q:join(c.body,/^(\d\.\s|Which |Select |How many )/),
    o:Object.fromEntries(['A','B','C','D'].map(x=>[x,join(c.o[x]||[],/(?!)/)])),
    a:ans[c.n]?ans[c.n].a:'',
    e:ans[c.n]?join(ans[c.n].e,/^Statement \d/):''
  }));
  const have=new Set(list.map(c=>c.n)), max=Math.max(expected||0,...have);
  const missing=[]; for(let i=1;i<=max;i++) if(!have.has(i)) missing.push(i);
  return {questions,missing,expected};
}

async function extract(pdf){
  const pages=[]; let chars=0,total=0;
  for(let n=1;n<=pdf.numPages;n++){
    const page=await pdf.getPage(n), c=await page.getTextContent();
    const items=c.items.filter(i=>i.str&&i.str.trim()).map(i=>({s:i.str,x:i.transform[4],y:i.transform[5],w:i.width}));
    chars+=items.reduce((t,i)=>t+i.s.length,0);
    if(n===1){const m=items.map(i=>i.s).join(' ').match(/Questions\s*:?\s*(\d+)/i);if(m)total=+m[1];}
    pages.push(pageLines(items,page.getViewport({scale:1}).width));
  }
  if(chars<50) throw new Error('This PDF has no selectable text (it looks scanned). OCR is not available yet, so it cannot be imported.');
  const r=parsePages(pages,total);
  if(!r.questions.length) throw new Error('No numbered questions were found in this PDF.');
  return r;
}

const api={extract,parsePages,pageLines};
if(typeof module!=='undefined'){module.exports=api;return;}
root.PdfImport=api;

const $=id=>document.getElementById(id);
function el(tag,props,...kids){const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e;}
function progress(v){const p=$('importProgress');p.hidden=v===null;if(v!==null)p.value=v;}

function review(result,title){
  const dlg=el('dialog',{className:'import-review'});
  const note=el('p',{className:'review-note'}), start=el('button',{className:'btn',type:'button',textContent:'Start test'});
  const rows=result.questions.map(item=>{
    const field=(label,value,rowsN)=>{const t=el('textarea',{value,rows:rowsN});return {t,wrap:el('label',{},label,t)};};
    const q=field('Question',item.q,5), o={};
    ['A','B','C','D'].forEach(x=>o[x]=field('Option '+x,item.o[x],1));
    const a=el('select',{},...['','A','B','C','D'].map(x=>el('option',{value:x,textContent:x||'Missing: choose'})));
    a.value=item.a;
    const e=field('Explanation',item.e,3), skip=el('input',{type:'checkbox'});
    const head=el('summary');
    const box=el('details',{},head,q.wrap,...Object.values(o).map(f=>f.wrap),el('label',{},'Correct answer',a),e.wrap,el('label',{className:'skip'},skip,' Leave this question out'));
    return {item,q,o,a,e,skip,head,box};
  });
  function check(){
    let bad=0,used=0;
    rows.forEach(r=>{
      const probs=[];
      if(!r.q.t.value.trim()) probs.push('question text');
      Object.entries(r.o).forEach(([x,f])=>{if(!f.t.value.trim())probs.push('option '+x);});
      if(!r.a.value) probs.push('answer');
      if(!r.skip.checked){used++;if(probs.length)bad++;}
      r.box.classList.toggle('bad',!r.skip.checked&&probs.length>0);
      r.head.textContent=`Question ${r.item.n}`+(r.skip.checked?' (left out)':probs.length?' — missing '+probs.join(', '):'');
    });
    const noExp=rows.filter(r=>!r.e.t.value.trim()).length;
    note.textContent=`${rows.length} questions found. ${bad?bad+' need attention.':'All have four options and an answer.'}`
      +(result.missing.length?` Not found: ${result.missing.join(', ')}.`:'')+(noExp?` ${noExp} have no explanation.`:'');
    start.disabled=load.disabled=bad>0||used===0;
  }
  const cancel=el('button',{className:'btn secondary',type:'button',textContent:'Cancel',onclick:()=>dlg.close()});
  const go=begin=>{
    const data=rows.filter(r=>!r.skip.checked).map(r=>{
      const d={q:r.q.t.value.trim(),o:Object.fromEntries(Object.entries(r.o).map(([x,f])=>[x,f.t.value.trim()])),a:r.a.value};
      if(r.e.t.value.trim()) d.e=r.e.t.value.trim();
      return d;
    });
    validateData(data); dlg.close();
    loadQuestionSet(data,`PDF imported: ${data.length} questions`);
    currentTestTitle=title; $('titleText').textContent=title;
    if(begin) showTest();
  };
  start.onclick=()=>go(true);
  const load=el('button',{className:'btn secondary',type:'button',textContent:'Load to save',onclick:()=>go(false)});
  dlg.addEventListener('input',check);
  dlg.addEventListener('close',()=>dlg.remove());
  dlg.append(el('h2',{textContent:'Check before you start'}),note,el('div',{className:'review-list'},...rows.map(r=>r.box)),el('div',{className:'review-actions'},cancel,load,start));
  document.body.append(dlg); check(); dlg.showModal();
}

root.importPdfFile=async function(file){
  try{
    if(!root.pdfjsLib) throw new Error('The PDF reader did not load. Check your connection and try again.');
    progress(10); setLoaderMsg('Reading PDF…',true);
    const task=pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())});
    task.onProgress=p=>p.total&&progress(Math.min(60,60*p.loaded/p.total));
    const pdf=await task.promise; progress(70);
    const result=await extract(pdf); progress(100);
    setLoaderMsg('Questions extracted. Check them before starting.',true);
    review(result,file.name.replace(/\.pdf$/i,''));
  }catch(err){setLoaderMsg('Could not import PDF: '+err.message,false);}
  finally{progress(null);}
};

const zone=$('pdfDropzone');
['dragenter','dragover'].forEach(t=>zone.addEventListener(t,e=>{e.preventDefault();zone.classList.add('drag');}));
['dragleave','drop'].forEach(t=>zone.addEventListener(t,e=>{e.preventDefault();zone.classList.remove('drag');}));
zone.addEventListener('drop',e=>{
  const f=e.dataTransfer.files[0]; if(!f) return;
  if(!/\.(pdf|json|hysom|md|txt)$/i.test(f.name)) return setLoaderMsg('Unsupported file. Use PDF, HYSOM, JSON, TXT or Markdown.',false);
  const dt=new DataTransfer(); dt.items.add(f);
  $('fileInput').files=dt.files; $('fileInput').dispatchEvent(new Event('change'));
});
})(typeof window!=='undefined'?window:this);
