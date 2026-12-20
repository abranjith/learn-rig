import {stateEntries} from './explore.mjs';
/** One formatter implementation is serialized into the offline runtime. */
export function createTextFormat(){
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function tokenize(value){
    const text=String(value??''),out=[];let i=0,plain='';
    const flush=()=>{if(plain){out.push({kind:'text',text:plain});plain='';}};
    while(i<text.length){
      if(text[i]==='`'){const end=text.indexOf('`',i+1);if(end>i){flush();out.push({kind:'code',text:text.slice(i+1,end)});i=end+1;continue;}}
      if(text.startsWith('**',i)){
        let end=-1;
        for(let j=i+2;j<text.length;j++){
          if(text[j]==='`'){const codeEnd=text.indexOf('`',j+1);if(codeEnd>=0){j=codeEnd;continue;}}
          if(text.startsWith('**',j)){end=j;break;}
        }
        if(end>i+2){flush();out.push({kind:'bold',children:tokenize(text.slice(i+2,end))});i=end+2;continue;}
      }
      if(text.startsWith('[[',i)){const end=text.indexOf(']]',i+2);if(end>i+2){const [id,...label]=text.slice(i+2,end).split('|');flush();out.push({kind:'term',id,label:label.length?label.join('|'):null});i=end+2;continue;}}
      plain+=text[i++];
    }
    flush();return out;
  }
  function render(value,terms=[],interactive=false){
    const emit=t=>t.kind==='text'?escape(t.text):t.kind==='code'?`<code>${escape(t.text)}</code>`:t.kind==='bold'?`<strong>${t.children.map(emit).join('')}</strong>`:
      interactive?`<button type="button" class="sg-term" data-term="${escape(t.id)}">${escape(t.label??terms.find(x=>x.id===t.id)?.name??t.id)}</button>`:`<a href="#term-${escape(t.id)}">${escape(t.label??terms.find(x=>x.id===t.id)?.name??t.id)}</a>`;
    return tokenize(value).map(emit).join('');
  }
  function references(value){const out=[];const walk=t=>{if(t.kind==='term')out.push(t.id);if(t.children)t.children.forEach(walk);};tokenize(value).forEach(walk);return out;}
  return {escape,tokenize,render,references};
}
export const textFormat=createTextFormat();
export const escape=textFormat.escape;
export function safeSource(url){try{return typeof url==='string'&&/^https?:\/\//i.test(url)&&!/[\u0000-\u0020]/.test(url)&&['http:','https:'].includes(new URL(url).protocol);}catch{return false;}}

export function validateText(ck,data){
  const ids=new Set();
  if(data.meta.terms!==undefined&&!ck.array('meta.terms',data.meta.terms))return;
  data.terms.forEach((t,i)=>{const p=`meta.terms[${i}]`;for(const k of ['id','name','def'])ck.text(`${p}.${k}`,t?.[k]);if(ids.has(t?.id))ck.error(`${p}.id`,'duplicate term ID');ids.add(t?.id);});
  const about=data.meta.about;
  if(about){
    for(const k of ['audience','misconception'])ck.text(`meta.about.${k}`,about[k],true);
    if(about.assumptions!==undefined&&ck.array('meta.about.assumptions',about.assumptions))about.assumptions.forEach((a,i)=>ck.text(`meta.about.assumptions[${i}]`,a));
    if(about.sources!==undefined&&ck.array('meta.about.sources',about.sources))about.sources.forEach((s,i)=>{ck.text(`meta.about.sources[${i}].title`,s?.title);if(!safeSource(s?.url))ck.error(`meta.about.sources[${i}].url`,'http(s) source URL required');});
  }
  const walk=(v,p)=>{if(typeof v==='string'){for(const id of textFormat.references(v))if(!ids.has(id))ck.error(p,`unknown term [[${id}]]`);}else if(v&&typeof v==='object')for(const [k,x]of Object.entries(v))walk(x,Array.isArray(v)?`${p}[${k}]`:`${p}.${k}`);};
  walk(data.meta,'meta');
  // Control values, labels and unavailable reasons are literal text, not markup.
  data.scenarios.forEach((s,i)=>{const {explore,...rest}=s;walk(rest,`scenarios[${i}]`);if(explore)walk(explore.states,`scenarios[${i}].explore.states`);});
  // Technical values are opaque; only prose supports inline markup.
  for(const [id,c]of Object.entries(data.cards)){
    const p='cards.'+id;walk(c.sub,p+'.sub');for(const [i,r]of (c.rows??[]).entries())walk(r[1],p+'.rows['+i+'][1]');
    for(const [i,b]of (c.blocks??[]).entries()){
      const q=p+'.blocks['+i+']';if(b.type==='p')walk(b.text,q+'.text');
      if(b.type==='bytes'){
        const visit=(rows,path)=>rows.forEach((f,j)=>{walk(f.desc,path+'['+j+'].desc');visit(f.children,path+'['+j+'].children');});
        visit(b.view.root.children,q+'.view.root.children');walk(b.view.note,q+'.view.note');
      }
      if(b.type==='msg')b.fields.forEach((f,j)=>walk(f.desc,q+'.fields['+j+'].desc'));
      if(b.type==='hex')walk(b.note,q+'.note');
      if(b.type==='list')walk(b.items,q+'.items');
      if(b.type==='fields')for(const [j,r]of b.rows.entries())walk(r[2],q+'.rows['+j+'][2]');
    }
  }
}

/** Baked text remains readable when decoding or JavaScript is unavailable. */
export function aboutHtml(data){
  const e=escape,f=v=>textFormat.render(v,data.terms),a=data.meta.about??{};
  const reference = `<details class="sg-reference sg-about sg-panel"><summary>About this explainer</summary><div class="sg-ab"><h2>Audience</h2><p>${f(a.audience)}</p><h2>Common misconception</h2><p>${f(a.misconception)}</p><h2>Assumptions</h2><ul>${(a.assumptions??[]).map(x=>`<li>${f(x)}</li>`).join('')}</ul><h2>Glossary</h2><dl>${data.terms.map(t=>`<dt id="term-${e(t.id)}">${e(t.name)}</dt><dd>${f(t.def)}</dd>`).join('')}</dl><h2>Sources</h2><ul>${(a.sources??[]).map(s=>`<li><a href="${e(s.url)}" target="_blank" rel="noopener noreferrer">${e(s.title)}</a></li>`).join('')}</ul></div></details>`;
  const guided = `<details class="sg-reference sg-guided sg-panel"><summary>Guided steps</summary><div class="sg-ab">${data.scenarios.map(s=>`<section><h3>${e(s.label)}</h3><p>${f(s.question)}</p><ol>${stateEntries(s).map(([,st])=>`<li>${f(st.caption)}${st.why?`<p>${f(st.why)}</p>`:''}</li>`).join('')}</ol></section>`).join('')}</div></details>`;
  return guided + reference;
}
