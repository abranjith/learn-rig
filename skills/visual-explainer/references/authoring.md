# Author a scene

A scene is an ESM module exporting `meta`, optional synchronous `base({layout,lib,stage})`, and default synchronous `build({scenario,lib,stage})`. Return deterministic finite plain JSON: no promises, buffers, functions, clocks, random values or mutable global registries. Scene code executes only in Node.

`meta.format:'anime-gen/3'`, `id`, `title`, scenarios (`id,label,question`) and `layouts.wide.view` are required. Optional `subtitle,stageLabel,hint`, `aside:'right'|'under'`, `terms` and `about` provide context. Views are `[x,y,width,height]`. Narrow layout has its own view and optional `below` breakpoint, normally 880. Guided steps provide every declared frame; Explore can reuse wide geometry, but author a real phone layout.

Guided build returns `{steps,views?}`. Steps contain `caption`, optional `why,id,short,link,aside`, and `frame:{wide:[shapes],narrow:[shapes]}`. `nav:'list'` requires `short`; default navigation uses dots. Scenario `views` override meta views. Use common bounding views across snapshots to avoid rescaling jumps. `base` returns static shapes per layout; IDs cannot collide with active frame IDs.

## Complete executable module

Save this marked module as `scene.mjs`. Documentation tests extract it and execute the public CLIs.

<!-- scene-module: capacity -->
```js
export const meta={
 format:'anime-gen/3',id:'capacity',title:'Fill a buffer',
 about:{audience:'Readers learning bounded buffers',misconception:'A write always fits.',
  assumptions:['Capacity is four items; writes are atomic.'],
  sources:[{title:'Bounded buffer',url:'https://en.wikipedia.org/wiki/Producer%E2%80%93consumer_problem'}]},
 terms:[{id:'free',name:'free capacity',def:'Slots available before the next write.'}],
 layouts:{wide:{view:[0,0,640,220]},narrow:{view:[0,0,360,300],below:880}},
 scenarios:[{id:'guided',label:'Guided',question:'When does the write fit?'},
  {id:'explore',label:'Explore',question:'Change the occupied slots.',explore:true}]
};
export function base({layout}){
 return [{id:'buffer',type:'rect',x:16,y:16,w:layout==='wide'?608:328,h:180,
  style:'outline',tone:'grey',legend:'Buffer capacity: 4'}];
}
export default function build({scenario,stage}){
 function state(used){
  const free=4-used;
  const on=stage.card({title:'Buffer occupancy',rows:[['Used',String(used)],['Free',String(free)]],
   blocks:[{type:'p',text:'The next write needs one slot of [[free]].'}]});
  const frame=Object.fromEntries(['wide','narrow'].map(layout=>[layout,[{
   id:'occupied',type:'chip',x:32,y:layout==='wide'?60:80,w:layout==='wide'?220:280,h:64,
   text:'Occupied',value:`${used} / 4`,on,tab:true,label:'Inspect buffer occupancy',tone:'blue',
   aliases:['occupancy'],enter:{y:120}
  }]]));
  return {caption:`${used} slots used; **${free}** slots remain.`,
   why:free?'One more item fits.':'Another write must wait.',frame};
 }
 if(scenario==='guided')return {steps:[state(1),state(4)]};
 return {explore:{controls:[{id:'used',label:'Occupied slots',kind:'steps',
  options:[1,2,3,4].map(n=>({value:String(n),label:String(n)}))}],initial:{used:'1'},
  states:Object.fromEntries([1,2,3,4].map(n=>[String(n),state(n)]))}};
}
```
<!-- /scene-module -->

## Complete byte-inspection module

This second module builds actual bytes and fields, rather than typing a display-only hex string. Writer records spans automatically. Supply descriptions/display strings and a view note so no optional undefined values enter finite JSON.

<!-- scene-module: bytes -->
```js
export const meta={format:'anime-gen/3',id:'length-prefix',title:'A byte length prefixes a payload',
 layouts:{wide:{view:[0,0,640,220]},narrow:{view:[0,0,360,300],below:880}},
 terms:[{id:'length',name:'payload length',def:'The number of encoded payload bytes, excluding the prefix.'}],
 scenarios:[{id:'guided',label:'Guided',question:'What does the prefix count?'}]};
export default function build({lib,stage}){
 return {steps:['hi','hello'].map(text=>{
  const payload=lib.bytes.ascii(text);
  const view=lib.bytes.view('Length-prefixed message',w=>{
   w.u16('Length',payload.length,String(payload.length),'Payload byte count in network byte order.');
   w.raw('Payload',payload,text,'UTF-8 payload bytes.');
  },'The two-byte prefix is not included in its own count.');
  const on=stage.card({title:'Encoded message',rows:[['Payload bytes',String(payload.length)],['Total bytes',String(view.bytes.length)]],
   blocks:[{type:'p',text:'The prefix stores the [[length]].'},
    {type:'bytes',id:'message',view,fieldAliases:{payload:'1'}}]});
  return {caption:`${payload.length} payload bytes plus 2 prefix bytes = ${view.bytes.length} bytes.`,
   frame:Object.fromEntries(['wide','narrow'].map(layout=>[layout,[{
    id:'message',type:'chip',x:24,y:60,w:layout==='wide'?580:312,h:80,text:'Length + payload',value:text,
    on,tab:true,label:'Inspect message bytes',tone:'teal',aliases:['payload']
   }]]))};
 })};
}
```
<!-- /scene-module -->

The same CLI commands below apply to either module. For network messages, import the example network pack (`import {http1} from '../net/index.mjs'` from an example model) and use the actual [TCP](../examples/net/tcp.mjs), [TLS 1.3](../examples/net/tls13.mjs), [HPACK](../examples/net/hpack.mjs), [HTTP/2](../examples/net/http2.mjs) or [HTTP/1](../examples/net/http1.mjs) builder outputs. Other domains can add a pack the same way: plain Node modules that build exact data with `lib.bytes`. Preserve actual lengths, sequence numbers and published vectors. For algorithms, `new lib.algo.Tracer(values,{counters:['comparisons','swaps']})` supplies get/set/swap/count/push/pop/step. Its steps snapshot stable item IDs, values, counters and stack; map these snapshots to bars and code/facts/stack widgets, as in the [quicksort source](../examples/quicksort/scene.mjs). `lib.algo.MARKS` lists the supported semantic marks; it is build-time data, not a runtime kit.

From the `visual-explainer` directory (after saving to `output/scene.mjs`):

```sh
node scripts/validate.mjs output/scene.mjs --strict
node scripts/render.mjs output/scene.mjs --out output/scene.html
node scripts/smoke.mjs output/scene.html
```

From an independent scene directory, replace `<absolute-skill>` with the installed skill path; quote paths containing spaces:

```sh
node <absolute-skill>/scripts/validate.mjs scene.mjs --strict
node <absolute-skill>/scripts/render.mjs scene.mjs --out scene.html
node <absolute-skill>/scripts/smoke.mjs scene.html
```

## Geometry, motion and text

Primitives: rect/chip `x,y,w,h`; text `x,y,text,size`; circle `cx,cy,r`; arc `cx,cy,r,a0,a1,w`; line `x1,y1,x2,y2,w`; path `d,x,y,rotate`. Arc angles/rotation use degrees. Helpers generate these shapes and views: see [pictures](pictures.md).

Persistent IDs keep the same primitive type. Matching IDs interpolate guided geometry; new/removed objects use partial literal `enter`/`exit` geometry. `draw:true` strokes line/arc. `reveal:[shapes]` adds supporting geometry during inspection. `link` associates shapes for selection emphasis; `on` references a card, `tab:true` enables keyboard activation, `label` names it, `legend` explains color, `title` provides a tooltip. Selection has strong and soft dimming. Tones: blue, violet, green, amber, red, teal, grey, ink, muted. Styles: solid, soft, outline, dashed, ghost, hollow, track, plain, hit.

`channels` hold numeric/string/boolean state; numeric `rates` change per second. `duration` is integer 0..20000 ms. Nonzero rates/spin require visible `motionNote`. First guided step declares every channel; later snapshots inherit values. Geometry/live numeric rows bind `{channel:'rpm',scale:1,offset:0}` or piecewise `samples:[[input,value],...]` with optional positive `period`. Path `spin` is degrees per second and supports affine numeric bindings. Explore is static, with no playing rates/spin. Scenario/layout switches snap; pause/disposal stop motion; reduced motion presents endpoints. SVG font size follows the shape's `size` attribute.

Step `aside` supports chips (`items:[{sid,label,on?,link?,tone?}]`, sid names an active object), bar (`items:[{label,value,tone?}]` with nonnegative values), note (`text`), facts (`items:[{id,label,value,unit?,decimals?}]`), code (`lines`, 1-based `current` or null, optional `language`), stack (`frames:[{id,label,location?}]`) and plot. Facts/code/stack/plot require a widget `id`; all widgets accept optional title. These are literal trace snapshots, never executable code. Bar/facts provide current readings; there is no separate gauge kind. [Charts](charts.md) defines plot domains, units, markers and data alternatives. [Cards](cards.md) defines inspector depth.

Text is escaped before `**bold**`, backticks and `[[term-id]]` or `[[term-id|label]]` markup. Scene-local terms are `{id,name,def}`. Source URLs must be HTTP(S). Author HTML is text, JSON escapes `<`, base64 is build-only. One About section holds audience, misconception, assumptions and sources.

Use markup in prose captions/why, About/definitions and card explanatory text. Shape/control labels, code, message bodies and byte values remain literal technical data.

Packing pools strings, deduplicates cards and interns repeated subtrees. Raw data above 150000 bytes uses gzip. Final HTML above 300000 bytes warns; above 1000000 fails. Captions ≤200 and why ≤130 characters. Strict validation rejects warnings, including [Explore](explore.md) budgets. Render independently twice to test determinism.
