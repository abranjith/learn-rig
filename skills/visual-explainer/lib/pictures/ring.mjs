import {context} from './shared.mjs';
/** Pure polar geometry; scenes supply membership, ownership intervals and walks.
 * options: {prefix,space,nodes:[{id,token,text?,...presentation}],
 * keys?:[{id,token,lane?,text?,...presentation}],
 * arcs?:[{id,from,to,full?,...presentation}],walks?:[{id,from,to,...presentation}],
 * layouts?,previous?,next?}. Tokens are integers; lane zero uses keyRadius.
 * layouts: cx,cy,trackRadius,keyRadius,walkRadius,laneGap,nodeSize,keySize,
 * labelOffset,fontSize,pad. cx/cy are signed; all other dimensions are positive.
 * previous/next accept ring inputs without nested snapshots. Previous arc angles
 * align by whole turns, minimizing midpoint displacement without changing span.
 */
export function ring(options) {
  const c=context('ring',options), space=c.number(options.space,'space',1);
  if(!Number.isSafeInteger(space))c.fail('space','positive safe integer required');
  const nodes=c.collection(options.nodes,'nodes'), keys=c.collection(options.keys??[],'keys');
  const arcs=c.collection(options.arcs??[],'arcs'), walks=c.collection(options.walks??[],'walks');
  const token=(v,p)=>{c.number(v,p,0,space-1);if(!Number.isInteger(v))c.fail(p,'integer token required');};
  const seen=new Set();nodes.forEach((n,i)=>{token(n.token,`nodes[${i}].token`);if(seen.has(n.token))c.fail(`nodes[${i}].token`,'duplicate node token');seen.add(n.token);});
  keys.forEach((k,i)=>{token(k.token,`keys[${i}].token`);if(k.lane!==undefined&&(!Number.isSafeInteger(k.lane)||k.lane<0))c.fail(`keys[${i}].lane`,'nonnegative integer required');});
  for(const [list,name]of [[arcs,'arcs'],[walks,'walks']])list.forEach((a,i)=>{token(a.from,`${name}[${i}].from`);token(a.to,`${name}[${i}].to`);if(a.full!==undefined&&typeof a.full!=='boolean')c.fail(`${name}[${i}].full`,'boolean required');});
  for(const key of ['previous','next'])if(options[key]&&(options[key].previous||options[key].next))c.fail(key,'nested transition snapshots unsupported');
  const previous=options.previous?ring({...options.previous,prefix:options.prefix,layouts:options.previous.layouts??options.layouts}):null;
  if(options.next)ring({...options.next,prefix:options.prefix,layouts:options.next.layouts??options.layouts});
  return c.result(name=>{
    const narrow=name==='narrow';
    const l=c.layout(name,{cx:narrow?180:320,cy:narrow?180:300,trackRadius:narrow?120:220,keyRadius:narrow?95:180,walkRadius:narrow?108:200,laneGap:12,nodeSize:10,keySize:6,labelOffset:25,fontSize:16,pad:20},['cx','cy']);
    const shapes=[],positions={nodes:c.dictionary(),keys:c.dictionary(),arcs:c.dictionary(),walks:c.dictionary()};
    const polar=(r,a)=>({x:l.cx+r*Math.sin(a*Math.PI/180),y:l.cy-r*Math.cos(a*Math.PI/180)});
    shapes.push(c.shape('arc','track','track',{cx:l.cx,cy:l.cy,r:l.trackRadius,a0:0,a1:360,w:12},{style:'track'}));
    for(const [list,role,radius]of [[nodes,'nodes',l.trackRadius],[keys,'keys',l.keyRadius]])list.forEach((item,i)=>{
      const r=radius-(item.lane??0)*l.laneGap;if(r<=0)c.fail(`${role}[${i}].lane`,'lane radius must remain positive');
      const angle=360*item.token/space,point=polar(r,angle);positions[role][item.id]=point;
      shapes.push(c.shape('circle',role,item.id,{cx:point.x,cy:point.y,r:role==='nodes'?l.nodeSize:l.keySize},item));
      if(item.text!==undefined){c.text(item.text,`${role}[${i}].text`);const p=polar(r+l.labelOffset,angle);shapes.push(c.shape('text',`${role}-label`,item.id,{...p,text:item.text,size:l.fontSize,anchor:'middle'},{tone:item.tone}));}
    });
    for(const [list,role,radius]of [[arcs,'arcs',l.trackRadius],[walks,'walks',l.walkRadius]])for(const item of list){
      let a0=360*item.from/space,a1=360*item.to/space;if(a1<a0)a1+=360;if(item.full&&item.from===item.to)a1=a0+360;
      const old=previous?.positions[name][role][item.id];if(old){const turns=Math.round(((old.a0+old.a1)-(a0+a1))/720);a0+=360*turns;a1+=360*turns;}
      const geometry={cx:l.cx,cy:l.cy,r:radius,a0,a1};positions[role][item.id]=geometry;
      shapes.push(c.shape('arc',role,item.id,{...geometry,w:role==='arcs'?14:3},{enter:{a1:a0},exit:{a1:a0},...(role==='walks'?{draw:true}:{}),...item}));
    }
    const extent=Math.max(l.trackRadius+l.labelOffset+l.fontSize,l.keyRadius+l.labelOffset+l.fontSize,l.walkRadius)+l.pad;
    shapes.sort((a,b)=>(a.type==='arc'?0:1)-(b.type==='arc'?0:1));
    return {shapes,positions,view:[l.cx-extent,l.cy-extent,extent*2,extent*2]};
  });
}
