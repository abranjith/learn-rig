/** Validate the SVG path grammar, including command arity and arc flags. */
export function validPath(d){
 if(typeof d!=='string'||!d.trim()||/,\s*,|[a-z]\s*,|,\s*[a-z]|,\s*$/i.test(d))return false;
 const tokens=d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)??[];
 if(d.replace(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g,'').replace(/[\s,]/g,'')||!/^m$/i.test(tokens[0]??''))return false;
 const arity={m:2,l:2,h:1,v:1,c:6,s:4,q:4,t:2,a:7,z:0};let i=0;
 while(i<tokens.length){const command=tokens[i++].toLowerCase(),n=arity[command];if(n===undefined)return false;if(!n)continue;
  let groups=0;while(i<tokens.length&&!/^[a-z]$/i.test(tokens[i])){if(i+n>tokens.length)return false;const values=tokens.slice(i,i+n).map(Number);if(!values.every(Number.isFinite))return false;
   if(command==='a'&&(values[0]<0||values[1]<0||!['0','1'].includes(tokens[i+3])||!['0','1'].includes(tokens[i+4])))return false;i+=n;groups++;
  }if(!groups)return false;
 }return true;
}
