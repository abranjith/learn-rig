# Native pictures

lib.pictures helpers return `{frame:{wide,narrow},views:{wide,narrow},positions:{wide,narrow}}`. Merge shape arrays into snapshots and views into scenario results. Use a common bounding view for differently sized snapshots. Positions are anchors for additional shapes. Every helper requires prefix; IDs derive injectively from prefix, role and authored identity. Preserve IDs when objects move, and prefix separate pictures.

| Helper | Inputs | Picture |
|---|---|---|
| pockets | holders `{id,text}`, items `{id,holder,text,value?}`, optional previous/next snapshots | Credentials/objects moving between holders, wide columns and narrow rows |
| ring | space, nodes `{id,token}`, keys `{id,token,lane?}`, arcs/walks `{id,from,to}`; [exact options](../lib/pictures/ring.mjs) | Ownership/remapping in circular space |
| bars | items `{id,value,text?}`, fixed maxValue, pointers `{id,item,text}`, ranges `{id,first,last,text?}` | Persistent item identities through sorting |
| pipe | extent, lanes `{id,text}`, segments `{id,lane,start,end,text?}`; [exact options](../lib/pictures/pipe.mjs) | Multiplexed frames in lanes |
| timeline | senders `{id,text}`, receiver `{id,text}`, domain, deadline, datagrams `{id,sender,sent,arrived?}`; [exact options](../lib/pictures/timeline.mjs) | Events/intervals against time |

Per-layout layouts overrides accept only each helper's declared dimensions. Item presentation includes tone,style,on,link,tab,label,legend,title,reveal,enter,exit,draw. Card-bearing helper objects receive keyboard labels and tab stops. Helpers compute geometry, not protocol outcomes; compute state separately and attach matching values/cards.

Layout dimensions: pockets uses width,pad,gap,itemHeight,fontSize; bars uses width,pad,gap,barWidth,chartHeight,rowGap,fontSize; pipe uses width,pad,labelWidth,laneGap,segmentHeight,fontSize; timeline uses width,pad,labelWidth,rowGap,fontSize,markerRadius. Ring uses cx,cy,trackRadius,keyRadius,walkRadius,laneGap,nodeSize,keySize,labelOffset,fontSize,pad. Dimensions are positive; ring cx/cy may be signed. Ring tokens are integers in 0..space-1; ownership intervals/walks are authored, not inferred by the helper. Pipe start/end use 0..extent, and timeline sent/arrived/deadline share an increasing domain. Missing arrived represents a send without an arrival; the scene decides whether that means loss or a future arrival.

Use [primitives](authoring.md) for machines, cache recency queues or other structures. Draw the actual structure, reserve label room and author independent phone geometry. For quantitative pictures follow [charts](charts.md): appropriate chart choice, direct labels, linear numeric scales, units, data alternatives, sources and labels/patterns reinforcing color.
